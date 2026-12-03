import { and, eq, isNull, sql } from "drizzle-orm";
import type { AtprotoStorageChange } from "~/lib/auth/atproto-storage";
import type { FeedDatabase } from "~/server/feeds/origins";
import { otherStorageLocation } from "~/lib/auth/atproto-storage";
import {
  FULL_RECONCILE,
  RETRY_REFUSED_WRITES,
} from "~/server/publication-sync/requests";
import { atprotoConnections } from "~/server/db/schema";

/** Whether carrying out a change writes to the public repository. */
export function storageChangeNeedsWriteScope(change: AtprotoStorageChange) {
  // Data arrives in the public repository, or leaves it for good.
  return change.location === "public" || change.existingData === "move";
}

/**
 * Change where a connection keeps its Atmosphere data. The data already saved
 * follows in the background: the connection records where it has to come
 * from, and the job queue carries it over before sync runs again. Sync starts
 * over against the new location with a full reconcile.
 *
 * Asking for the location the connection already has changes nothing and
 * only schedules a run, which is what regaining a lost permission needs. That
 * also holds while a move is pending, since the move is what was waiting.
 *
 * Resolves to whether the connection took the request. A change of location
 * is not taken while an earlier change is still moving its data, and nothing
 * is once the settings moved on from `expectedVersion`.
 */
export async function persistAtprotoStorageChange(
  input: {
    userId: string;
    did: string;
    change: AtprotoStorageChange;
    expectedVersion?: number;
  },
  database: FeedDatabase,
): Promise<boolean> {
  const { change } = input;
  const from = otherStorageLocation(change.location);
  const connection = and(
    eq(atprotoConnections.userId, input.userId),
    eq(atprotoConnections.did, input.did),
    input.expectedVersion === undefined
      ? undefined
      : eq(atprotoConnections.syncSettingsVersion, input.expectedVersion),
  );
  const run = {
    subscriptionNextAttemptAt: new Date(),
    ...FULL_RECONCILE,
    ...RETRY_REFUSED_WRITES,
    updatedAt: new Date(),
  };
  const moved = await database
    .update(atprotoConnections)
    .set({
      ...run,
      storageMove: { from, keepCopy: change.existingData === "copy" },
      storageLocation: change.location,
      // What the last run knew describes the old location.
      subscriptionListingDigest: null,
      subscriptionSyncCursor: null,
      subscriptionRetryAt: null,
      // A run against the old location must not finish its writes.
      syncSettingsVersion: sql`${atprotoConnections.syncSettingsVersion} + 1`,
    })
    .where(
      and(
        connection,
        eq(atprotoConnections.storageLocation, from),
        // The location holds until the data of the last change has arrived.
        isNull(atprotoConnections.storageMove),
      ),
    );
  if (moved.rowsAffected > 0) return true;
  const kept = await database
    .update(atprotoConnections)
    .set(run)
    .where(
      and(connection, eq(atprotoConnections.storageLocation, change.location)),
    );
  return kept.rowsAffected > 0;
}
