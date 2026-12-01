import { applyPendingFeedItemOverrides } from "./pendingMutations";
import { hasContentRevisionChanged, hasReaderBodyContent } from "./readerBody";
import type { ApplicationFeedItem } from "~/server/db/schema";

/** List and page payloads never carry bodies; only body endpoints do. */
export type IncomingFeedItem = Omit<ApplicationFeedItem, "body"> &
  Partial<Pick<ApplicationFeedItem, "body">>;

const FEED_ITEM_MERGE_FIELDS = {
  metadata: [
    "isWatched",
    "isWatchedUpdatedAt",
    "isWatchLater",
    "isWatchLaterUpdatedAt",
    "progress",
    "duration",
    "updatedAt",
  ],
} as const satisfies {
  metadata: ReadonlyArray<keyof ApplicationFeedItem>;
};

function normalizeIncomingFeedItem(
  incomingItem: IncomingFeedItem,
): ApplicationFeedItem {
  return {
    ...incomingItem,
    body: incomingItem.body ?? null,
  };
}

function mergeItemMetadata(
  baseItem: ApplicationFeedItem,
  metadataItem: ApplicationFeedItem,
) {
  const mergedItem = { ...baseItem };

  for (const field of FEED_ITEM_MERGE_FIELDS.metadata) {
    mergedItem[field] = metadataItem[field] as never;
  }

  return mergedItem;
}

function hasSameKnownRevision(
  existingItem: ApplicationFeedItem,
  incomingItem: IncomingFeedItem,
) {
  return (
    !!existingItem.contentHash &&
    existingItem.contentHash === incomingItem.contentHash
  );
}

/**
 * A matching known revision keeps the existing record and moves only user
 * state. Otherwise the incoming record wins field by field, except for what
 * `keepLoadedFeedBody` keeps of a loaded body; a revision the client has not
 * seen keeps nothing, so a stale body cannot survive.
 */
export function mergeFeedItem(
  existingItem: ApplicationFeedItem | undefined,
  incomingItem: IncomingFeedItem,
): ApplicationFeedItem {
  const normalizedIncomingItem = normalizeIncomingFeedItem(incomingItem);
  const keptItem = keepLoadedFeedBody(existingItem, normalizedIncomingItem);

  if (!existingItem || !hasSameKnownRevision(existingItem, incomingItem)) {
    return applyPendingFeedItemOverrides(keptItem);
  }

  return applyPendingFeedItemOverrides(
    mergeItemMetadata(
      {
        ...existingItem,
        body: keptItem.body,
        contentHash: keptItem.contentHash,
        contentSnippet: existingItem.contentSnippet || keptItem.contentSnippet,
      },
      normalizedIncomingItem,
    ),
  );
}

/**
 * Which body survives an update. List rows never carry a body, so one already
 * loaded, including a known-empty one, stays with its snippet until the
 * content revision moves, whatever the item's archive state or content type.
 * A body the server just sent is the freshest. The known hash stays when a
 * row names none, so a later row naming it again is not mistaken for a new
 * revision. Offline eligibility decides only what is retained and persisted,
 * never what an open reader can still draw.
 */
export function keepLoadedFeedBody(
  previousItem: ApplicationFeedItem | undefined,
  nextItem: ApplicationFeedItem,
): ApplicationFeedItem {
  if (!previousItem || hasContentRevisionChanged(previousItem, nextItem)) {
    return nextItem;
  }
  const contentHash = nextItem.contentHash ?? previousItem.contentHash;
  if (hasReaderBodyContent(nextItem.body) || !previousItem.body) {
    return contentHash === nextItem.contentHash
      ? nextItem
      : { ...nextItem, contentHash };
  }
  return {
    ...nextItem,
    body: previousItem.body,
    contentHash,
    contentSnippet: previousItem.contentSnippet || nextItem.contentSnippet,
  };
}
