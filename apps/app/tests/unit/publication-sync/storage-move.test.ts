import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createBookmarkTestDatabase } from "../bookmarks/database";
import type {
  SubscriptionRecord,
  SubscriptionRecordStore,
} from "~/server/publication-sync/record-store";
import type { AtprotoStorageLocation } from "~/lib/auth/atproto-storage";
import { persistAtprotoStorageChange } from "~/server/auth/atproto/storage-settings";
import { persistAtprotoSyncSettings } from "~/server/auth/atproto/sync-settings";
import {
  atprotoConnections,
  atprotoSubscriptionMirror,
  user,
} from "~/server/db/schema";
import { syncPublicationSubscriptions } from "~/server/publication-sync/engine";
import { runPublicationSyncJobs } from "~/server/publication-sync/jobs";
import { SubscriptionRequestError } from "~/server/publication-sync/record-store";
import {
  moveSubscriptionStorage,
  StorageMoveChangedError,
} from "~/server/publication-sync/storage-move";

let fixture: Awaited<ReturnType<typeof createBookmarkTestDatabase>>;
const did = "did:plc:abcdefghijklmnopqrstuvwx";
const SPACE_SCOPE =
  "space:computer.serial.library?collection=site.standard.graph.subscription&manage=create";
const FULL_GRANT = `atproto include:site.standard.authSocial ${SPACE_SCOPE}`;
const publication = (name: string) =>
  `at://${did}/site.standard.publication/${name}`;
const PREFIXES: Record<AtprotoStorageLocation, string> = {
  public: `at://${did}/site.standard.graph.subscription/`,
  private: `at:space/${did}/computer.serial.library/self/${did}/site.standard.graph.subscription/`,
};
const record = (
  location: AtprotoStorageLocation,
  name: string,
  rkey = name,
): SubscriptionRecord => ({
  uri: `${PREFIXES[location]}${rkey}`,
  cid: `${location}-${rkey}`,
  publicationUri: publication(name),
});

/** What each location holds, as the PDS would. */
let held: Record<AtprotoStorageLocation, SubscriptionRecord[]>;
let stores: Record<AtprotoStorageLocation, SubscriptionRecordStore>;
let ensureSpace: ReturnType<typeof vi.fn<() => Promise<void>>>;
function fakeStore(
  location: AtprotoStorageLocation,
  authorizeWrite: () => Promise<void>,
): SubscriptionRecordStore {
  return {
    visibility: location,
    latestRev: vi.fn(async () => "rev"),
    list: vi.fn(async () => ({
      records: [...held[location]],
      invalidRecordUris: [],
    })),
    create: vi.fn(async (publicationUri) => {
      await authorizeWrite();
      const created = record(location, publicationUri.split("/").at(-1));
      held[location].push(created);
      return created;
    }),
    remove: vi.fn(async (removed) => {
      await authorizeWrite();
      held[location] = held[location].filter((row) => row.uri !== removed.uri);
    }),
  };
}
const connection = () =>
  fixture.database
    .select()
    .from(atprotoConnections)
    .where(eq(atprotoConnections.id, "connection"))
    .get()
    .then((row) => row!);
const mirrorRows = () =>
  fixture.database
    .select()
    .from(atprotoSubscriptionMirror)
    .orderBy(atprotoSubscriptionMirror.publicationUri);
const track = (
  tracked: SubscriptionRecord,
  values: Partial<typeof atprotoSubscriptionMirror.$inferInsert> = {},
) =>
  fixture.database.insert(atprotoSubscriptionMirror).values({
    connectionId: "connection",
    publicationUri: tracked.publicationUri,
    recordUri: tracked.uri,
    recordCid: tracked.cid,
    provenance: "imported",
    feedId: 7,
    ...values,
  });
const change = (
  location: AtprotoStorageLocation,
  existingData: "move" | "copy" = "move",
  expectedVersion?: number,
) =>
  persistAtprotoStorageChange(
    {
      userId: "owner",
      did,
      change: { location, existingData },
      expectedVersion,
    },
    fixture.database,
  );
const move = async (now?: () => number) => {
  const moving = await connection();
  return moveSubscriptionStorage(
    fixture.database,
    { ...moving, storageMove: moving.storageMove! },
    {
      createStore: (location, input) => {
        stores[location] = fakeStore(location, input.authorizeWrite);
        return stores[location];
      },
      ensureSpace,
      now,
    },
  );
};

beforeEach(async () => {
  fixture = await createBookmarkTestDatabase();
  await fixture.database.insert(user).values({
    id: "owner",
    name: "Owner",
    email: "owner@example.com",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await fixture.database.insert(atprotoConnections).values({
    id: "connection",
    did,
    userId: "owner",
    session: "encrypted",
    scopes: FULL_GRANT,
  });
  held = { public: [], private: [] };
  stores = {} as typeof stores;
  ensureSpace = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
});
afterEach(() => fixture.cleanup());

describe("changing the storage location", () => {
  it("changes at once, records where the data comes from, and starts sync over", async () => {
    await fixture.database.update(atprotoConnections).set({
      subscriptionRepoRev: "rev",
      subscriptionListingDigest: "digest",
      subscriptionSyncCursor: "cursor",
    });
    const before = await connection();
    expect(before.storageLocation).toBe("public");
    expect(await change("private", "copy")).toBe(true);
    expect(await connection()).toMatchObject({
      storageLocation: "private",
      storageMove: { from: "public", keepCopy: true },
      subscriptionRepoRev: null,
      subscriptionListingDigest: null,
      subscriptionSyncCursor: null,
      // A run against the old location loses its claim.
      syncSettingsVersion: before.syncSettingsVersion + 1,
    });
    expect((await connection()).subscriptionNextAttemptAt).not.toBeNull();
  });

  it("holds the location until the data has arrived", async () => {
    await change("private");
    expect(await change("public")).toBe(false);
    expect((await connection()).storageLocation).toBe("private");
  });

  it("schedules the waiting move again when a lost permission is regained", async () => {
    await change("private");
    await fixture.database
      .update(atprotoConnections)
      .set({ subscriptionNextAttemptAt: null });
    const waiting = await connection();
    // Regaining access asks for the location the connection already has.
    expect(await change("private", "copy", waiting.syncSettingsVersion)).toBe(
      true,
    );
    expect(await connection()).toMatchObject({
      storageLocation: "private",
      storageMove: waiting.storageMove,
      syncSettingsVersion: waiting.syncSettingsVersion,
    });
    expect((await connection()).subscriptionNextAttemptAt).not.toBeNull();
  });

  it("only schedules a run when asked for the location it already has", async () => {
    const before = await connection();
    expect(await change("public")).toBe(true);
    expect(await connection()).toMatchObject({
      storageLocation: "public",
      storageMove: null,
      syncSettingsVersion: before.syncSettingsVersion,
    });
    expect((await connection()).subscriptionNextAttemptAt).not.toBeNull();
  });

  it("refuses a change confirmed against settings that have moved on", async () => {
    const { syncSettingsVersion } = await connection();
    await persistAtprotoSyncSettings(
      {
        userId: "owner",
        did,
        preferences: { method: "import", importAsInactive: false },
      },
      fixture.database,
    );
    expect(await change("private", "move", syncSettingsVersion)).toBe(false);
    expect((await connection()).storageLocation).toBe("public");
  });

  it("refuses a second change that read the same settings as the first", async () => {
    const { syncSettingsVersion } = await connection();
    expect(await change("private", "move", syncSettingsVersion)).toBe(true);
    // Another tab chose to keep a copy. It is not told that was saved.
    expect(await change("private", "copy", syncSettingsVersion)).toBe(false);
    expect((await connection()).storageMove).toEqual({
      from: "public",
      keepCopy: false,
    });
  });
});

describe("moving existing data", () => {
  it("carries every record over, keeps what the mirror knew, and empties the old location", async () => {
    held.public = [record("public", "one"), record("public", "two")];
    await track(held.public[0]!);
    await change("private");
    expect(await move()).toBe(true);
    expect(ensureSpace).toHaveBeenCalledTimes(1);
    expect(held.public).toEqual([]);
    expect(held.private).toEqual([
      record("private", "one"),
      record("private", "two"),
    ]);
    // The subscription Serial imported is the same one in its new place, so
    // the next sync neither imports it again nor removes its Feed.
    expect(await mirrorRows()).toMatchObject([
      {
        publicationUri: publication("one"),
        recordUri: record("private", "one").uri,
        recordCid: record("private", "one").cid,
        visibility: "private",
        provenance: "imported",
        feedId: 7,
        remotePresent: true,
      },
    ]);
    expect(await connection()).toMatchObject({
      storageLocation: "private",
      storageMove: null,
      subscriptionRepoRev: null,
    });
  });

  it("takes records another app wrote under its own key", async () => {
    held.public = [record("public", "one", "3kabc")];
    await change("private");
    await move();
    expect(held.private).toEqual([record("private", "one")]);
    expect(held.public).toEqual([]);
  });

  it("keeps what the mirror knew when another app wrote a second record for the publication", async () => {
    // The other app's record is listed first and the mirror never tracked it.
    held.public = [record("public", "one", "3kabc"), record("public", "one")];
    await track(held.public[1]!, { provenance: "serial" });
    await change("private");
    expect(await move()).toBe(true);
    expect(held.public).toEqual([]);
    expect(held.private).toEqual([record("private", "one")]);
    expect(await mirrorRows()).toMatchObject([
      {
        recordUri: record("private", "one").uri,
        visibility: "private",
        provenance: "serial",
        feedId: 7,
      },
    ]);
  });

  it("leaves the originals behind when the user kept a copy, and stops tracking them", async () => {
    held.public = [record("public", "one")];
    await track(held.public[0]!);
    await change("private", "copy");
    await move();
    expect(held.public).toEqual([record("public", "one")]);
    expect(held.private).toEqual([record("private", "one")]);
    expect(await mirrorRows()).toMatchObject([{ visibility: "private" }]);
  });

  it("drops what the mirror remembered of records that are already gone", async () => {
    await track(record("public", "gone"), {
      remotePresent: false,
      recordCid: null,
    });
    await change("private");
    await move();
    expect(await mirrorRows()).toEqual([]);
  });

  it("continues where a pass stopped without writing a record twice", async () => {
    held.public = [record("public", "one"), record("public", "two")];
    await change("private");
    // The clock runs out after the first record.
    const ticks = [0, 0, 120_000];
    expect(await move(() => ticks.shift() ?? 120_000)).toBe(false);
    expect(held.private).toEqual([record("private", "one")]);
    expect((await connection()).storageMove).not.toBeNull();
    expect(await move()).toBe(true);
    expect(held.private).toEqual([
      record("private", "one"),
      record("private", "two"),
    ]);
    expect(stores.private.create).toHaveBeenCalledTimes(1);
    expect(held.public).toEqual([]);
  });

  it("moves back to the public repository the same way", async () => {
    await fixture.database
      .update(atprotoConnections)
      .set({ storageLocation: "private" });
    held.private = [record("private", "one")];
    await track(held.private[0]!, { visibility: "private" });
    await change("public");
    await move();
    // Only a private location needs its space created.
    expect(ensureSpace).not.toHaveBeenCalled();
    expect(held).toEqual({
      public: [record("public", "one")],
      private: [],
    });
    expect(await mirrorRows()).toMatchObject([
      { visibility: "public", recordUri: record("public", "one").uri },
    ]);
  });

  it("treats a private space nobody created as holding nothing", async () => {
    await fixture.database
      .update(atprotoConnections)
      .set({ storageLocation: "private" });
    await change("public");
    const moving = await connection();
    const missing = (location: AtprotoStorageLocation) => ({
      ...fakeStore(location, async () => {}),
      ...(location === "private"
        ? {
            list: async () => {
              throw new SubscriptionRequestError(400, "SpaceNotFound");
            },
          }
        : {}),
    });
    expect(
      await moveSubscriptionStorage(
        fixture.database,
        { ...moving, storageMove: moving.storageMove! },
        { createStore: missing, ensureSpace },
      ),
    ).toBe(true);
  });

  it("stops writing once the connection no longer waits for the move", async () => {
    held.public = [record("public", "one")];
    await change("private");
    const moving = await connection();
    await fixture.database
      .update(atprotoConnections)
      .set({ storageMove: null });
    await expect(
      moveSubscriptionStorage(
        fixture.database,
        { ...moving, storageMove: moving.storageMove! },
        {
          createStore: (location, input) =>
            fakeStore(location, input.authorizeWrite),
          ensureSpace,
        },
      ),
    ).rejects.toBeInstanceOf(StorageMoveChangedError);
    expect(held).toEqual({ public: [record("public", "one")], private: [] });
  });
});

describe("a move in the job queue", () => {
  const runJobs = (
    moveStorage: typeof moveSubscriptionStorage,
    sync = vi.fn<typeof syncPublicationSubscriptions>(),
  ) =>
    runPublicationSyncJobs(fixture.database, sync, {
      refreshesInBackground: async () => false,
      announce: async () => {},
      move: moveStorage,
    }).then((continued) => ({ continued, sync }));

  it("runs with sync off, ahead of sync, and asks for another run", async () => {
    await change("private");
    const moveStorage = vi.fn<typeof moveSubscriptionStorage>(
      async (database) => {
        await database.update(atprotoConnections).set({ storageMove: null });
        return true;
      },
    );
    const { continued, sync } = await runJobs(moveStorage);
    expect(moveStorage).toHaveBeenCalledTimes(1);
    expect(moveStorage.mock.calls[0]?.[1]).toMatchObject({
      did,
      storageLocation: "private",
      storageMove: { from: "public", keepCopy: false },
    });
    expect(sync).not.toHaveBeenCalled();
    expect(continued).toBe(true);
  });

  it("waits and tries again after a pass that failed", async () => {
    await change("private");
    const moveStorage = vi
      .fn<typeof moveSubscriptionStorage>()
      .mockRejectedValue(new Error("rate limited"));
    const { continued } = await runJobs(moveStorage);
    expect(continued).toBe(false);
    const next = (await connection()).subscriptionNextAttemptAt;
    expect(next!.getTime()).toBeGreaterThan(Date.now() + 30_000);
    expect((await connection()).storageMove).toMatchObject({ failures: 1 });
    // The next failure waits longer, on the shared retry rule.
    await fixture.database
      .update(atprotoConnections)
      .set({ subscriptionNextAttemptAt: new Date(0) });
    await runJobs(moveStorage);
    expect((await connection()).storageMove).toMatchObject({ failures: 2 });
    expect(
      (await connection()).subscriptionNextAttemptAt!.getTime(),
    ).toBeGreaterThan(Date.now() + 90_000);
  });

  it("waits as briefly as a first failure once a pass has worked", async () => {
    await change("private");
    await fixture.database
      .update(atprotoConnections)
      .set({ storageMove: { from: "public", keepCopy: false, failures: 3 } });
    // The pass worked and stopped at its deadline with records left.
    await runJobs(vi.fn<typeof moveSubscriptionStorage>(async () => false));
    expect((await connection()).storageMove).toMatchObject({ failures: 0 });
  });

  it("counts nothing against a move the connection stopped waiting for", async () => {
    await change("private");
    const moveStorage = vi.fn<typeof moveSubscriptionStorage>(
      async (database) => {
        // Unlinked while the pass ran.
        await database.update(atprotoConnections).set({ storageMove: null });
        throw new StorageMoveChangedError("The storage location changed");
      },
    );
    await runJobs(moveStorage);
    expect((await connection()).storageMove).toBeNull();
  });

  it("keeps sync out of both locations until the move is done", async () => {
    await persistAtprotoSyncSettings(
      {
        userId: "owner",
        did,
        preferences: { method: "bidirectional", importAsInactive: false },
      },
      fixture.database,
    );
    await change("private");
    expect(
      await syncPublicationSubscriptions({
        database: fixture.database,
        userId: "owner",
      }),
    ).toMatchObject({ status: "skipped" });
  });

  it("pauses a private location the grant no longer reaches", async () => {
    await fixture.database.update(atprotoConnections).set({
      storageLocation: "private",
      importSubscriptions: true,
      scopes: "atproto include:site.standard.authSocial",
    });
    // Never the public repository in its place: the run does nothing at all.
    expect(
      await syncPublicationSubscriptions({
        database: fixture.database,
        userId: "owner",
      }),
    ).toMatchObject({ status: "skipped" });
  });
});
