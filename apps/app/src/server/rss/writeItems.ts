import { articleRouteBase } from "@serial/content";
import { createId } from "@paralleldrive/cuid2";
import { and, eq, inArray, sql } from "drizzle-orm";
import { runDatabaseWrite } from "../db/retry-write";
import { feedItemAliases, feedItemObservations, feedItems } from "../db/schema";
import { buildConflictUpdateColumns } from "../db/utils";
import { toApplicationFeedItem } from "../feeds/reader-bodies";
import {
  composeItem,
  legacyObservation,
  observationDigest,
} from "./itemObservation";
import { computeItemHash } from "./hash";
import {
  itemLocators,
  loadMatchedItems,
  readItemIdentity,
  sameIdentity,
} from "./itemIdentity";
import { resolveItemDate } from "./publishedDate";
import type { FeedDatabase } from "../feeds/origins";
import type { MatchedItems } from "./itemIdentity";
import type { ItemObservation } from "./itemObservation";
import type { db } from "../db";
import type { DatabaseFeed, DatabaseFeedItem } from "../db/schema";
import { dbSemaphore } from "~/lib/semaphore";

/** An observation on its way in. */
export type IncomingObservation = {
  observation: ItemObservation;
  /** Identifies what its source stated; stored so the next fetch can tell without the value. */
  digest: string;
  /** No page lookup ran for it this time. A page image stored for the same URL stands. */
  keepStoredPageImage?: boolean;
};

type StoredObservation = { value: ItemObservation; digest: string | null };
type Sources = Partial<Record<ItemObservation["kind"], StoredObservation>>;

type ItemWrites = {
  /** Items another item absorbed, stored or not; readers drop them. */
  removedItemIds: string[];
  /** The absorbed items that exist in storage. */
  deletedItemIds: string[];
  feedId: number;
  releasedUrls: string[];
  items: Array<typeof feedItems.$inferInsert>;
  observations: Array<typeof feedItemObservations.$inferInsert>;
  aliases: Array<typeof feedItemAliases.$inferInsert>;
};

type CommitGuards = {
  canWrite: (transaction: FeedDatabase) => Promise<boolean>;
  didWrite: (transaction: FeedDatabase) => Promise<void>;
};

const NOTHING_WRITTEN = { items: [], removedItemIds: [] as string[] };

function combineUserState(keep: DatabaseFeedItem, other: DatabaseFeedItem) {
  for (const [field, timestamp] of [
    ["isWatched", "isWatchedUpdatedAt"],
    ["isWatchLater", "isWatchLaterUpdatedAt"],
  ] as const) {
    if (
      (other[timestamp]?.getTime() ?? 0) > (keep[timestamp]?.getTime() ?? 0)
    ) {
      keep[field] = other[field];
      keep[timestamp] = other[timestamp];
    }
  }
  keep.progress = Math.max(keep.progress, other.progress);
  keep.createdAt = new Date(
    Math.min(keep.createdAt.getTime(), other.createdAt.getTime()),
  );
}

/** Each stored item's observations; an item from before observations existed speaks for itself. */
function storedSources({ items, observations }: MatchedItems) {
  const sources = new Map<string, Sources>();
  for (const { itemId, kind, value, digest } of observations)
    sources.set(itemId, { ...sources.get(itemId), [kind]: { value, digest } });
  for (const item of items)
    if (!sources.has(item.id))
      sources.set(item.id, {
        rss: { value: legacyObservation(item), digest: null },
      });
  return sources;
}

/** An undated RSS item keeps its first-seen time across refreshes and edits. */
function datedObservation(
  observation: ItemObservation,
  stored: Sources,
  row: DatabaseFeedItem | undefined,
  now: Date,
  position: number,
): ItemObservation {
  if (
    observation.kind !== "rss" ||
    Number.isFinite(new Date(observation.publishedAt).getTime())
  )
    return observation;
  return {
    ...observation,
    publishedAt: resolveItemDate(
      new Date(observation.publishedAt),
      stored.rss?.value.publishedAt
        ? new Date(stored.rss.value.publishedAt)
        : row?.postedAt,
      now,
      position,
    ).toISOString(),
  };
}

/** With no lookup of its own, an observation keeps the page image stored for the same URL. */
function withStandingPageImage(
  { observation, keepStoredPageImage }: IncomingObservation,
  stored: StoredObservation | undefined,
): ItemObservation {
  return keepStoredPageImage &&
    stored?.value.url === observation.url &&
    stored.value.pageImageUrl !== undefined
    ? { ...observation, pageImageUrl: stored.value.pageImageUrl }
    : observation;
}

function sameStoredObservation(
  previous: MatchedItems["observations"][number] | undefined,
  next: StoredObservation,
) {
  return (
    previous !== undefined &&
    previous.digest === next.digest &&
    JSON.stringify(previous.value) === JSON.stringify(next.value)
  );
}

/**
 * A stripped RSS row may retain its original route as an alias even when a
 * later post supplied its digest. Prefer that original route when present.
 * Resolve the whole batch first so neither a sibling nor the base can reuse it.
 */
function locateIncomingItems(
  incoming: IncomingObservation[],
  matched: MatchedItems,
  rows: Map<string, DatabaseFeedItem>,
  sources: Map<string, Sources>,
) {
  const lookup = itemLocators(matched);
  const recovered = new Map<string, string>();
  const releasedUrls: string[] = [];
  for (const { observation, digest } of incoming) {
    if (observation.kind !== "rss") continue;
    const { url } = observation;
    const base = articleRouteBase(url);
    if (!base) continue;
    const id = lookup.get(base);
    if (!id) continue;
    const row = rows.get(id);
    if (row?.url !== base || row.atprotoUri) continue;
    const owner = lookup.get(url);
    if (owner && owner !== id) continue;
    if (
      !owner &&
      (recovered.has(id) || sources.get(id)?.rss?.digest !== digest)
    )
      continue;
    recovered.set(id, url);
  }
  if (!recovered.size) return { lookup, recovered, releasedUrls };

  for (const [id, url] of recovered) {
    lookup.delete(rows.get(id)!.url);
    lookup.set(url, id);
  }
  // Retire old claims even when the other route returns in a later batch.
  for (const { itemId, locator } of matched.aliases) {
    const route = recovered.get(itemId);
    if (!route || route === locator) continue;
    const base = rows.get(itemId)!.url;
    if (locator !== base && articleRouteBase(locator) !== base) continue;
    if (lookup.get(locator) === itemId) lookup.delete(locator);
    releasedUrls.push(locator);
  }
  return { lookup, recovered, releasedUrls };
}

/**
 * Everything one batch changes, worked out from the matched items alone:
 * identity, the visible composite, each origin's observation, and aliases.
 * Incoming observations arrive in the order their source states them.
 */
function planItemWrites(
  feedId: number,
  matched: MatchedItems,
  incoming: IncomingObservation[],
  now: Date,
): ItemWrites {
  const persisted = new Set(matched.items.map((item) => item.id));
  const rows = new Map(matched.items.map((item) => [item.id, { ...item }]));
  const sources = storedSources(matched);
  const { lookup, recovered, releasedUrls } = locateIncomingItems(
    incoming,
    matched,
    rows,
    sources,
  );
  const changed = new Map<string, typeof feedItems.$inferInsert>();
  const touched = new Set<string>();
  const removedItemIds: string[] = [];
  for (const [position, entry] of incoming.entries()) {
    const { observation } = entry;
    // RSS GUIDs may be reused across distinct URLs. Only documents
    // have a stable identity that can establish a URL change.
    const byKey =
      observation.kind === "atproto"
        ? lookup.get(`atproto:${observation.key}`)
        : undefined;
    const byUrl = lookup.get(observation.url);
    // The stable document identity survives a collision with an RSS-only row.
    const id = byKey ?? byUrl ?? createId();
    const row = rows.get(id);
    const values = sources.get(id) ?? {};
    const otherId =
      byKey && byUrl && byKey !== byUrl
        ? id === byKey
          ? byUrl
          : byKey
        : undefined;
    if (otherId) {
      const other = rows.get(otherId);
      if (row && other) combineUserState(row, other);
      const destinationRss = sources.get(otherId)?.rss;
      if (destinationRss?.value.url === observation.url)
        values.rss = destinationRss;
      // The absorbed item's locators, historical ones included, follow it.
      for (const [locator, target] of lookup)
        if (target === otherId) lookup.set(locator, id);
      removedItemIds.push(otherId);
      changed.delete(otherId);
      touched.delete(otherId);
      rows.delete(otherId);
      sources.delete(otherId);
    }
    values[observation.kind] = {
      value: datedObservation(
        withStandingPageImage(entry, values[observation.kind]),
        values,
        row,
        now,
        position,
      ),
      digest: entry.digest,
    };
    sources.set(id, values);
    touched.add(id);
    const composed = composeItem(values.rss?.value, values.atproto?.value);
    const value = {
      ...row,
      ...composed,
      id,
      feedId,
      normalizedUrl: null,
      contentType: "text" as const,
      orientation: null,
      createdAt: row?.createdAt ?? now,
      updatedAt: now,
      contentHash: computeItemHash({
        ...composed,
        content: JSON.stringify(composed),
      }),
    };
    if (!row || row.contentHash !== value.contentHash || otherId)
      changed.set(id, value);
    lookup.set(observation.url, id);
    if (observation.kind === "atproto")
      lookup.set(`atproto:${observation.key}`, id);
    rows.set(id, {
      isWatched: false,
      isWatchLater: false,
      progress: 0,
      duration: 0,
      isWatchedUpdatedAt: null,
      isWatchLaterUpdatedAt: null,
      ...value,
    });
  }
  const previousObservations = new Map(
    matched.observations.map((entry) => [
      `${entry.itemId}:${entry.kind}`,
      entry,
    ]),
  );
  const previousAliases = new Map(
    matched.aliases.map((alias) => [alias.locator, alias.itemId]),
  );
  // Free each unique base URL before writing any new article there.
  const items = [...changed.values()];
  if (recovered.size)
    items.sort(
      (a, b) => Number(recovered.has(b.id!)) - Number(recovered.has(a.id!)),
    );
  return {
    feedId,
    removedItemIds,
    deletedItemIds: removedItemIds.filter((id) => persisted.has(id)),
    releasedUrls,
    items,
    observations: [...touched].flatMap((itemId) =>
      Object.values(sources.get(itemId)!)
        .filter(
          (stored) =>
            !sameStoredObservation(
              previousObservations.get(`${itemId}:${stored.value.kind}`),
              stored,
            ),
        )
        .map((stored) => ({ itemId, kind: stored.value.kind, ...stored })),
    ),
    aliases: [...lookup]
      .filter(
        ([locator, id]) =>
          touched.has(id) && previousAliases.get(locator) !== id,
      )
      .map(([locator, itemId]) => ({ feedId, locator, itemId })),
  };
}

function writesNothing(writes: ItemWrites) {
  return !(
    writes.deletedItemIds.length ||
    writes.items.length ||
    writes.observations.length ||
    writes.aliases.length
  );
}

function slices<T>(rows: T[], size: number) {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, index) =>
    rows.slice(index * size, (index + 1) * size),
  );
}

/** Statement order matters: absorbed rows free their URL, items precede what references them. */
async function applyItemWrites(tx: FeedDatabase, writes: ItemWrites) {
  if (writes.releasedUrls.length)
    await tx
      .delete(feedItemAliases)
      .where(
        and(
          eq(feedItemAliases.feedId, writes.feedId),
          inArray(feedItemAliases.locator, writes.releasedUrls),
        ),
      );
  // Deleting an absorbed item cascades its observations and aliases, which
  // the survivor's writes below restate.
  if (writes.deletedItemIds.length)
    await tx
      .delete(feedItems)
      .where(inArray(feedItems.id, writes.deletedItemIds));
  const written: DatabaseFeedItem[] = [];
  // Keep each statement below SQLite's host-parameter limit.
  for (const batch of slices(writes.items, 25)) {
    // Keep statement order inside the single writer transaction.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const rows = await tx
      .insert(feedItems)
      .values(batch)
      .onConflictDoUpdate({
        target: feedItems.id,
        set: buildConflictUpdateColumns(feedItems, [
          "contentId",
          "url",
          "normalizedUrl",
          "title",
          "author",
          "content",
          "sourceCid",
          "contentSnippet",
          "thumbnail",
          "postedAt",
          "sourceKind",
          "bodySource",
          "atprotoUri",
          "tags",
          "contentHash",
          "updatedAt",
          "isWatched",
          "isWatchLater",
          "isWatchedUpdatedAt",
          "isWatchLaterUpdatedAt",
          "progress",
          "createdAt",
        ]),
      })
      .returning();
    written.push(...rows);
  }
  for (const batch of slices(writes.observations, 100))
    // Bound each statement and preserve transaction order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    await tx
      .insert(feedItemObservations)
      .values(batch)
      .onConflictDoUpdate({
        target: [feedItemObservations.itemId, feedItemObservations.kind],
        set: {
          value: sql`excluded.value`,
          digest: sql`excluded.digest`,
        },
      });
  for (const batch of slices(writes.aliases, 100))
    // Bound each statement and preserve transaction order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    await tx
      .insert(feedItemAliases)
      .values(batch)
      .onConflictDoUpdate({
        target: [feedItemAliases.feedId, feedItemAliases.locator],
        set: { itemId: sql`excluded.item_id` },
      });
  return written;
}

function inWriteTransaction<T>(
  database: typeof db,
  write: (transaction: FeedDatabase) => Promise<T>,
) {
  return runDatabaseWrite(database, () =>
    dbSemaphore.run(() =>
      database.transaction(write, { behavior: "immediate" }),
    ),
  );
}

/**
 * Reads the matched items outside the transaction, where their bodies do not
 * hold the writer lock, then writes only if a narrow reread inside it finds
 * the same state. `stale` tells the caller another writer got there first.
 */
async function writeIfUnchanged(
  database: typeof db,
  feed: Pick<DatabaseFeed, "id" | "platform">,
  incoming: IncomingObservation[],
) {
  const observations = incoming.map((entry) => entry.observation);
  const matched = await loadMatchedItems(database, feed.id, observations);
  const writes = planItemWrites(feed.id, matched, incoming, new Date());
  if (writesNothing(writes)) return NOTHING_WRITTEN;
  const written = await inWriteTransaction(database, async (tx) =>
    sameIdentity(matched, await readItemIdentity(tx, feed.id, observations))
      ? applyItemWrites(tx, writes)
      : ("stale" as const),
  );
  return written === "stale" ? written : writtenItems(feed, written, writes);
}

/** Reads and writes under one lock: for writers that guard their commit, and when the reread lost to another writer. */
function writeInOneTransaction(
  database: typeof db,
  feed: Pick<DatabaseFeed, "id" | "platform">,
  incoming: IncomingObservation[],
  commit?: CommitGuards,
) {
  return inWriteTransaction(database, async (tx) => {
    if (commit && !(await commit.canWrite(tx))) return NOTHING_WRITTEN;
    const writes = planItemWrites(
      feed.id,
      await loadMatchedItems(
        tx,
        feed.id,
        incoming.map((entry) => entry.observation),
      ),
      incoming,
      new Date(),
    );
    const written = await applyItemWrites(tx, writes);
    await commit?.didWrite(tx);
    return writtenItems(feed, written, writes);
  });
}

function writtenItems(
  feed: Pick<DatabaseFeed, "platform">,
  written: DatabaseFeedItem[],
  writes: ItemWrites,
) {
  return {
    items: written.map((item) => toApplicationFeedItem(item, feed.platform)),
    removedItemIds: writes.removedItemIds,
  };
}

/**
 * Writes identity, observations, aliases and the visible composite for one
 * batch. A writer with commit guards runs wholly inside its transaction. Any
 * other reads first and holds the writer lock only to verify and write.
 */
export async function writeIncomingObservations(
  database: typeof db,
  feed: Pick<DatabaseFeed, "id" | "platform">,
  incoming: IncomingObservation[],
  commit?: CommitGuards,
) {
  if (!incoming.length) return NOTHING_WRITTEN;
  if (commit) return writeInOneTransaction(database, feed, incoming, commit);
  const written = await writeIfUnchanged(database, feed, incoming);
  return written === "stale"
    ? writeInOneTransaction(database, feed, incoming)
    : written;
}

export function writeObservedItems(
  database: typeof db,
  feed: Pick<DatabaseFeed, "id" | "platform">,
  incoming: ItemObservation[],
  commit?: CommitGuards,
) {
  return writeIncomingObservations(
    database,
    feed,
    incoming.map((observation) => ({
      observation,
      digest: observationDigest(observation),
    })),
    commit,
  );
}
