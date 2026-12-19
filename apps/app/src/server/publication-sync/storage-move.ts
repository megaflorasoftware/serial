import { and, eq, isNotNull } from "drizzle-orm";
import { createSubscriptionStore } from "./location-store";
import { ensurePrivateSpace } from "./private-record-store";
import { SubscriptionRequestError } from "./record-store";
import { FULL_RECONCILE } from "./requests";
import type {
  SubscriptionRecord,
  SubscriptionRecordStore,
} from "./record-store";
import type { db as Database } from "~/server/db";
import type { DatabaseAtprotoConnection } from "~/server/db/schema";
import type { AtprotoStorageMove } from "~/lib/auth/atproto-storage";
import {
  atprotoConnections,
  atprotoSubscriptionMirror as mirror,
} from "~/server/db/schema";

/** A pass starts no record after this. The next pass continues. */
const PASS_DEADLINE_MS = 60_000;

/** The connection stopped waiting for this move: it finished, or the user unlinked. */
export class StorageMoveChangedError extends Error {}

type MovingConnection = Pick<
  DatabaseAtprotoConnection,
  "id" | "did" | "storageLocation"
> & { storageMove: AtprotoStorageMove };

type MoveDependencies = {
  createStore?: typeof createSubscriptionStore;
  ensureSpace?: typeof ensurePrivateSpace;
  now?: () => number;
};

/** A private space nobody created yet holds nothing to move. */
async function listExisting(store: SubscriptionRecordStore) {
  try {
    return (await store.list()).records;
  } catch (error) {
    const neverCreated =
      error instanceof SubscriptionRequestError &&
      error.code === "SpaceNotFound";
    if (!neverCreated) throw error;
    return [];
  }
}

/**
 * Carries the data saved before a change of location to the new one. Every
 * subscription record in the old location lands in the new one under Serial's
 * own key, whichever app wrote it, and leaves the old location unless the user
 * kept a copy. A mirror row follows its record, so the next sync sees the
 * subscription it already knew and neither imports nor removes anything.
 *
 * Both locations are listed afresh on each pass and a record already in the
 * new one is never written again, so a pass that stops early loses nothing.
 * Resolves to whether the move finished.
 */
export async function moveSubscriptionStorage(
  database: typeof Database,
  connection: MovingConnection,
  dependencies: MoveDependencies = {},
): Promise<boolean> {
  const { storageMove: move, storageLocation: to, did } = connection;
  const now = dependencies.now ?? Date.now;
  const deadline = now() + PASS_DEADLINE_MS;
  const stillMoving = and(
    eq(atprotoConnections.id, connection.id),
    eq(atprotoConnections.storageLocation, to),
    isNotNull(atprotoConnections.storageMove),
  );
  const authorizeWrite = async () => {
    const current = await database
      .select({ id: atprotoConnections.id })
      .from(atprotoConnections)
      .where(and(stillMoving, isNotNull(atprotoConnections.session)))
      .get();
    if (!current)
      throw new StorageMoveChangedError("The storage location changed");
  };
  const createStore = dependencies.createStore ?? createSubscriptionStore;
  const source = createStore(move.from, { did, authorizeWrite });
  const destination = createStore(to, { did, authorizeWrite });
  if (to === "private")
    await (dependencies.ensureSpace ?? ensurePrivateSpace)({ did });
  const [waiting, landed] = await Promise.all([
    listExisting(source),
    listExisting(destination),
  ]);
  const landedByPublication = new Map(
    landed.map((record) => [record.publicationUri, record]),
  );
  /**
   * The mirror stops tracking the old record and tracks the new one in its
   * place. Only that record's row: another record for the same publication
   * keeps its own row until its turn.
   */
  const followRecord = (old: SubscriptionRecord, current: SubscriptionRecord) =>
    database.transaction(async (tx) => {
      const tracked = and(
        eq(mirror.connectionId, connection.id),
        eq(mirror.publicationUri, old.publicationUri),
        eq(mirror.recordUri, old.uri),
        eq(mirror.visibility, move.from),
      );
      const [row] = await tx.select().from(mirror).where(tracked);
      if (row)
        await tx
          .insert(mirror)
          .values({
            ...row,
            recordUri: current.uri,
            recordCid: current.cid,
            visibility: to,
            remotePresent: true,
            updatedAt: new Date(),
          })
          // The new record is already tracked: by a sync that ran between
          // passes, or by another record for the same publication.
          .onConflictDoNothing();
      await tx.delete(mirror).where(tracked);
    });
  for (const record of waiting) {
    if (now() > deadline) return false;
    // One record at a time: each write is rate limited by the PDS, and a
    // record leaves the old location only once it is safe in the new one.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const current =
      landedByPublication.get(record.publicationUri) ??
      (await destination.create(record.publicationUri));
    landedByPublication.set(record.publicationUri, current);
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    await followRecord(record, current);
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    if (!move.keepCopy) await source.remove(record);
  }
  // What the mirror still holds of the old location is tombstones and records
  // that no longer parse. Neither is tracked once the location has changed.
  await database.transaction(async (tx) => {
    const finished = await tx
      .update(atprotoConnections)
      .set({ storageMove: null, ...FULL_RECONCILE, updatedAt: new Date() })
      .where(stillMoving);
    if (!finished.rowsAffected)
      throw new StorageMoveChangedError("The storage location changed");
    await tx
      .delete(mirror)
      .where(
        and(
          eq(mirror.connectionId, connection.id),
          eq(mirror.visibility, move.from),
        ),
      );
  });
  return true;
}
