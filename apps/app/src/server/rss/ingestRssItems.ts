import { readStoredStates } from "./itemIdentity";
import { itemUrl, rssItemDigest, rssObservation } from "./itemObservation";
import { legacyItemHash } from "./legacyItemHash";
import {
  enrichObservationImages,
  needsPageImage,
  PAGE_IMAGE_BATCH_SIZE,
} from "./observationImages";
import { writeIncomingObservations } from "./writeItems";
import type { readFeedHttp } from "./feedHttp";
import type { StoredItemState } from "./itemIdentity";
import type { LegacyItemInputs, LegacyReading, RSSContent } from "./types";
import type { db } from "../db";
import type { DatabaseFeed } from "../db/schema";

/** A parsed item with what finds and identifies it, before its body is read. */
type StatedItem = { item: RSSContent; url: string; digest: string };

function statedItem(item: RSSContent): StatedItem[] {
  try {
    return [{ item, url: itemUrl(item.url), digest: rssItemDigest(item) }];
  } catch {
    // An item whose URL cannot be normalized is not ingested.
    return [];
  }
}

/** An item whose body cannot be read is not ingested either. */
function observationOf(item: RSSContent) {
  try {
    return rssObservation(item);
  } catch {
    return undefined;
  }
}

/** A feed that repeats a URL means its last entry, as writing them in order would. */
function lastPerUrl(stated: StatedItem[]) {
  return [...new Map(stated.map((entry) => [entry.url, entry])).values()];
}

/** Stored before observations existed, with the hash the previous ingest left. */
function predatesObservations(stored: StoredItemState | undefined) {
  return stored?.observed === false && stored.contentHash !== null;
}

/** The feed states what is already stored: no body is compared, only hashes. */
function isSettled(
  { item, digest }: StatedItem,
  stored: StoredItemState | undefined,
  legacy: Map<string, LegacyItemInputs> | null,
) {
  if (!stored) return false;
  // Where only another origin observed the item, this is the feed's first word on it.
  if (stored.observed) return stored.rssDigest === digest;
  // Stored before observations existed: left alone until its publisher edits it.
  const previous = legacy?.get(item.id);
  return (
    previous !== undefined &&
    stored.contentHash !== null &&
    stored.contentHash === legacyItemHash(item, previous, stored.thumbnail)
  );
}

/**
 * Brings a parsed feed's items into storage. Only the items the feed states
 * differently are sanitized, read in full, looked up and written. An unchanged
 * feed costs the narrow read of what is stored. The document is read the
 * previous way only while the feed states an item from before observations.
 * Without that reading such an item is not judged at all, and the feed is not
 * `ingestedInFull`.
 */
export async function ingestRssItems(
  database: typeof db,
  feed: Pick<DatabaseFeed, "id" | "platform">,
  items: RSSContent[],
  legacyReading: LegacyReading,
  readPage?: typeof readFeedHttp,
) {
  const stated = lastPerUrl(items.flatMap(statedItem));
  if (!stated.length)
    return { items: [], removedItemIds: [] as string[], ingestedInFull: true };
  const stored = await readStoredStates(
    database,
    feed.id,
    stated.map((entry) => entry.url),
  );
  const legacy = stated.some((entry) =>
    predatesObservations(stored.get(entry.url)),
  )
    ? await legacyReading()
    : new Map<string, LegacyItemInputs>();
  const judged = legacy
    ? stated
    : stated.filter((entry) => !predatesObservations(stored.get(entry.url)));
  const changed = judged.flatMap((entry) => {
    if (isSettled(entry, stored.get(entry.url), legacy)) return [];
    const observation = observationOf(entry.item);
    return observation ? [{ digest: entry.digest, observation }] : [];
  });
  // One bounded batch of page lookups per fetch, for changed items alone.
  const lookedUp = new Map(
    (
      await enrichObservationImages(
        changed
          .map((entry) => entry.observation)
          .filter(needsPageImage)
          .slice(0, PAGE_IMAGE_BATCH_SIZE),
        readPage,
      )
    ).map((observation) => [observation.url, observation]),
  );
  const written = await writeIncomingObservations(
    database,
    feed,
    changed.map(({ observation, digest }) => {
      const enriched = lookedUp.get(observation.url);
      return enriched
        ? { observation: enriched, digest }
        : {
            observation,
            digest,
            // Past the batch no lookup ran, so the page image it had stands.
            keepStoredPageImage: needsPageImage(observation),
          };
    }),
  );
  return { ...written, ingestedInFull: legacy !== null };
}
