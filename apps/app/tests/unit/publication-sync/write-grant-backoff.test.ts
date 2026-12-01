import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createBookmarkTestDatabase } from "../bookmarks/database";
import type {
  SubscriptionRecord,
  SubscriptionRecordStore,
} from "~/server/publication-sync/record-store";
import { syncPublicationSubscriptions } from "~/server/publication-sync/engine";
import { runPublicationSyncJobs } from "~/server/publication-sync/jobs";
import { requestSyncForFeedChange } from "~/server/publication-sync/requests";
import { atprotoConnections, feedOrigins, user } from "~/server/db/schema";
import { insertFeedWithOrigins } from "~/server/feeds/origins";
import { persistAtprotoSyncSettings } from "~/server/auth/atproto/sync-settings";

// The real wake would start a second run beside the one under test.
vi.mock("~/server/publication-sync/wake", () => ({
  wakeRequestedSync: vi.fn(),
}));

let fixture: Awaited<ReturnType<typeof createBookmarkTestDatabase>>;
const did = "did:plc:abcdefghijklmnopqrstuvwx";
const publication = (name: string) =>
  `at://${did}/site.standard.publication/${name}`;
const record = (name: string): SubscriptionRecord => ({
  uri: `at://${did}/site.standard.graph.subscription/${name}`,
  cid: `cid-${name}`,
  publicationUri: publication(name),
});
let records: SubscriptionRecord[];
let rev: number;
let store: SubscriptionRecordStore;
const dependencies = () => ({
  store,
  resolveFeed: async () => {
    throw new Error("An export-only sync resolves no publication");
  },
  fetchCreatedFeed: async () => {},
  invalidate: async () => {},
  activationBudget: async () => ({ remainingSlots: 10, maxActiveFeeds: 10 }),
});
/** A run before a Feed refresh: no check handed in, as `syncBeforeFeedRefresh` calls it. */
const refresh = () =>
  syncPublicationSubscriptions({
    database: fixture.database,
    userId: "owner",
    skipFetching: true,
    dependencies: dependencies(),
  });
/** The job runner for an account whose refresh runs in the background, so a check recurs every 15 minutes. */
const runJobs = () =>
  runPublicationSyncJobs(
    fixture.database,
    (input) =>
      syncPublicationSubscriptions({ ...input, dependencies: dependencies() }),
    {
      refreshesInBackground: async () => true,
      remote: { latestRev: () => store.latestRev(), list: () => store.list() },
      announce: async () => {},
    },
  );
/** A Feed the user added, which Add fetched at once. */
const addLocal = async (name: string) => {
  const feed = await insertFeedWithOrigins(fixture.database, {
    userId: "owner",
    details: {
      name,
      platform: "website" as const,
      origins: [{ kind: "atproto", locator: publication(name) }],
    },
    isActive: true,
  });
  await fixture.database
    .update(feedOrigins)
    .set({ nextFetchAt: new Date(Date.now() + 60 * 60 * 1000) })
    .where(eq(feedOrigins.feedId, feed.id));
  return feed;
};
/** A token refresh whose response omits `scope`: the session store writes null (stores.ts:128). */
const loseWriteGrant = () =>
  fixture.database.update(atprotoConnections).set({ scopes: null });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-01T00:00:00Z"));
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
    scopes: "atproto include:site.standard.authSocial",
  });
  records = [];
  rev = 1;
  store = {
    visibility: "public",
    latestRev: vi.fn(async () => String(rev)),
    list: vi.fn(async () => ({ records: [...records], invalidRecordUris: [] })),
    create: vi.fn(async (uri) => {
      const value = record(uri.split("/").at(-1));
      records.push(value);
      rev++;
      return value;
    }),
    remove: vi.fn(async (value) => {
      records = records.filter((row) => row.uri !== value.uri);
      rev++;
    }),
  };
});
afterEach(async () => {
  await fixture.cleanup();
  vi.useRealTimers();
});

it("backs a missing write grant off to once a day instead of listing at every 15 minute check", async () => {
  await addLocal("one");
  await persistAtprotoSyncSettings(
    {
      userId: "owner",
      did,
      preferences: { method: "export", importAsInactive: false },
    },
    fixture.database,
  );
  await runJobs();
  expect(records).toEqual([record("one")]);
  // Later a token refresh narrows the stored grant, export stays on, and the
  // user adds a Feed whose export is now owed.
  await loseWriteGrant();
  const two = await addLocal("two");
  await requestSyncForFeedChange(fixture.database, "owner", [two.id]);

  const started = Date.now();
  const quarterHour = 15 * 60 * 1000;
  const listingsByDay = [0, 0];
  for (let tick = 0; tick < 2 * 96; tick++) {
    vi.setSystemTime(started + tick * quarterHour);
    vi.mocked(store.list).mockClear();
    // Each tick is the next recurring check, run as the scheduler would.
    // oxlint-disable-next-line react-doctor/async-await-in-loop
    await runJobs();
    const listings = vi.mocked(store.list).mock.calls.length;
    listingsByDay[Math.floor(tick / 96)]! += listings;
  }
  expect(store.create).toHaveBeenCalledTimes(1);
  // ticket 55 and 60: a failed export backs off to once a day. By the second
  // day the wait is capped at a day, so the collection is listed at most once.
  expect(listingsByDay[1]).toBeLessThanOrEqual(1);

  // Saving the settings again goes through consent, which restores the grant
  // and saves them as the upgrade callback does. The retries start over.
  await fixture.database
    .update(atprotoConnections)
    .set({ scopes: "atproto include:site.standard.authSocial" });
  await persistAtprotoSyncSettings(
    {
      userId: "owner",
      did,
      preferences: { method: "export", importAsInactive: false },
    },
    fixture.database,
  );
  await runJobs();
  expect(records).toEqual([record("one"), record("two")]);
});

it("does not relist the collection at every Feed refresh while the write grant is missing", async () => {
  await addLocal("one");
  await persistAtprotoSyncSettings(
    {
      userId: "owner",
      did,
      preferences: { method: "export", importAsInactive: false },
    },
    fixture.database,
  );
  await loseWriteGrant();
  expect(await refresh()).toMatchObject({ exported: 0 });
  expect(store.create).not.toHaveBeenCalled();
  vi.mocked(store.list).mockClear();
  vi.setSystemTime(Date.now() + 5 * 1000);
  // Nothing changed on either side, so the next refresh's sync has no work.
  await refresh();
  expect(store.list).not.toHaveBeenCalled();
});
