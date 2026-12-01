import { beforeEach, describe, expect, it } from "vitest";
import type { ApplicationFeedItem } from "~/server/db/schema";
import {
  applyOptimisticWatchedValue,
  applyOptimisticWatchedValues,
  applyOptimisticWatchLaterValue,
  resolveOptimisticWatchedValue,
  rollbackOptimisticWatchedValue,
  rollbackOptimisticWatchedValues,
  settleOptimisticWatchedValues,
} from "~/lib/data/feed-items/mutations";
import { feedItemsStore, retainLoadedFeedItemBody } from "~/lib/data/store";
import {
  getMixedScopeKey,
  mixedContentStore,
} from "~/lib/data/mixed-content/store";
import { viewsStore } from "~/lib/data/views/store";
import { feedCategoriesStore } from "~/lib/data/feed-categories/store";
import { bookmarksStore } from "~/lib/data/bookmarks/store";
import { getMixedContentMembershipRevision } from "~/lib/data/mixed-content/membershipRevision";

function makeItem(
  overrides: Partial<ApplicationFeedItem> = {},
): ApplicationFeedItem {
  return {
    sourceKind: "rss",
    atprotoUri: null,
    bodySource: "rss",
    tags: [],
    id: "item-1",
    feedId: 1,
    contentId: "content-1",
    title: "Original title",
    author: "Original author",
    url: "https://example.com/original",
    thumbnail: "https://example.com/original.jpg",
    sourceCid: null,
    body: {
      form: "source",
      source: {
        uri: "at://did:plc:alice/site.standard.document/post",
        cid: "bafy",
        record: "{}",
        blobs: [],
      },
      references: [],
      revision: "bafy",
    },
    contentSnippet: "Original snippet",
    contentType: "text",
    isWatched: false,
    isWatchLater: false,
    progress: 0,
    duration: 0,
    orientation: null,
    postedAt: new Date("2026-01-01T00:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    isWatchedUpdatedAt: null,
    isWatchLaterUpdatedAt: null,
    contentHash: "hash-1",
    platform: "website",
    ...overrides,
  };
}

describe("optimistic feed item mutations", () => {
  beforeEach(() => {
    feedItemsStore.getState().reset();
    mixedContentStore.getState().reset();
    viewsStore.getState().reset();
    feedCategoriesStore.getState().reset();
    bookmarksStore.getState().reset();
  });

  it("removes an optimistically saved item from a loaded unread View", () => {
    const item = makeItem();
    const now = new Date("2026-01-01T00:00:00Z");
    const view = {
      id: 10,
      userId: "user-1",
      name: "Sectioned View",
      daysWindow: 0,
      readStatus: 0,
      contentFilter: 7 as const,
      layout: "list" as const,
      placement: 0,
      createdAt: now,
      updatedAt: now,
      feedIds: [item.feedId],
      categoryIds: [],
      isDefault: false,
      viewSections: [
        {
          id: 1,
          viewId: 10,
          placement: 0,
          itemType: "feed" as const,
          itemId: item.feedId,
          layout: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
    viewsStore.getState().set([view]);
    feedItemsStore.getState().setFeedItem(item.id, item);
    const scope = { type: "view" as const, viewId: view.id };
    mixedContentStore.getState().applyPage({
      scope,
      contentStatus: { saveStatus: "inbox", archiveStatus: "unread" },
      page: {
        references: [
          {
            entityKind: "feed-item",
            entityId: item.id,
            sectionPlacement: 0,
            normalizedAt: item.postedAt,
          },
        ],
        bookmarks: [],
        feedItems: [item],
        cursor: null,
        hasMore: false,
      },
      replacesScope: true,
    });

    applyOptimisticWatchLaterValue(item.id, true);

    expect(
      mixedContentStore.getState().scopes[
        getMixedScopeKey(scope, {
          saveStatus: "inbox",
          archiveStatus: "unread",
        })
      ]?.references,
    ).toEqual([]);
  });

  it("rolls back a failed optimistic update without changing updatedAt", () => {
    const previousFeedItem = makeItem();
    feedItemsStore
      .getState()
      .setFeedItem(previousFeedItem.id, previousFeedItem);
    const initialMembershipRevision = getMixedContentMembershipRevision();
    const context = applyOptimisticWatchedValue(previousFeedItem.id, true);
    expect(getMixedContentMembershipRevision()).toBe(
      initialMembershipRevision + 1,
    );

    rollbackOptimisticWatchedValue(context);
    expect(getMixedContentMembershipRevision()).toBe(
      initialMembershipRevision + 2,
    );

    const rolledBackItem =
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id];
    expect(rolledBackItem?.isWatched).toBe(false);
    expect(rolledBackItem?.updatedAt).toBe(previousFeedItem.updatedAt);
  });

  it("restores a retained article body after a failed Archive", () => {
    const previousFeedItem = makeItem();
    feedItemsStore
      .getState()
      .setFeedItem(previousFeedItem.id, previousFeedItem);
    expect(retainLoadedFeedItemBody(previousFeedItem.id)).toBe(true);

    const context = applyOptimisticWatchedValue(previousFeedItem.id, true);
    // The live body survives the optimistic Archive; only retention drops.
    expect(
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id]?.body,
    ).toEqual(previousFeedItem.body);
    expect(
      feedItemsStore.getState().retainedFeedItemBodyIds[previousFeedItem.id],
    ).toBeUndefined();

    rollbackOptimisticWatchedValue(context);

    expect(
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id]?.body,
    ).toEqual(previousFeedItem.body);
    expect(
      feedItemsStore.getState().retainedFeedItemBodyIds[previousFeedItem.id],
    ).toBe(true);
  });

  it("keeps the reader body when an archived list row is reconciled", () => {
    const previousFeedItem = makeItem();
    feedItemsStore
      .getState()
      .setFeedItem(previousFeedItem.id, previousFeedItem);
    applyOptimisticWatchedValue(previousFeedItem.id, true);

    // A reconciled page can upsert the archived row before the mutation
    // response lands; list rows never carry a body.
    feedItemsStore
      .getState()
      .setFeedItems([makeItem({ isWatched: true, body: null })]);

    const reconciledItem =
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id];
    expect(reconciledItem?.isWatched).toBe(true);
    expect(reconciledItem?.body).toEqual(previousFeedItem.body);
    expect(
      feedItemsStore.getState().retainedFeedItemBodyIds[previousFeedItem.id],
    ).toBeUndefined();
  });

  it("drops the reader body when a reconciled archived row names a new revision", () => {
    const previousFeedItem = makeItem();
    feedItemsStore
      .getState()
      .setFeedItem(previousFeedItem.id, previousFeedItem);
    applyOptimisticWatchedValue(previousFeedItem.id, true);

    feedItemsStore
      .getState()
      .setFeedItems([
        makeItem({ isWatched: true, body: null, contentHash: "hash-2" }),
      ]);

    expect(
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id]?.body,
    ).toBeNull();
  });

  it("does not roll an older failure over a newer optimistic update", () => {
    const previousFeedItem = makeItem();
    feedItemsStore
      .getState()
      .setFeedItem(previousFeedItem.id, previousFeedItem);
    const failedContext = applyOptimisticWatchedValue(
      previousFeedItem.id,
      true,
    );
    applyOptimisticWatchedValue(previousFeedItem.id, false);

    rollbackOptimisticWatchedValue(failedContext);

    expect(
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id]?.isWatched,
    ).toBe(false);
  });

  it("accepts the successful mutation response as authoritative", () => {
    const previousFeedItem = makeItem();
    const serverUpdatedAt = new Date("2025-12-31T00:00:00Z");
    feedItemsStore
      .getState()
      .setFeedItem(previousFeedItem.id, previousFeedItem);
    const context = applyOptimisticWatchedValue(previousFeedItem.id, true);

    resolveOptimisticWatchedValue(context, {
      isWatched: true,
      isWatchedUpdatedAt: serverUpdatedAt,
      updatedAt: serverUpdatedAt,
    });

    const resolvedItem =
      feedItemsStore.getState().feedItemsDict[previousFeedItem.id];
    expect(resolvedItem?.isWatched).toBe(true);
    expect(resolvedItem?.updatedAt).toBe(serverUpdatedAt);
  });

  it("applies and settles bulk updates with one store notification per phase", () => {
    const items = Array.from({ length: 100 }, (_, index) =>
      makeItem({ id: `item-${index}` }),
    );
    feedItemsStore.getState().setFeedItems(items);
    const normalizedDictionary = feedItemsStore.getState().feedItemsDict;
    let notifications = 0;
    const unsubscribe = feedItemsStore.subscribe(() => notifications++);

    const contexts = applyOptimisticWatchedValues(items, true);
    expect(notifications).toBe(1);
    expect(contexts).toHaveLength(100);
    expect(feedItemsStore.getState().feedItemsDict).toBe(normalizedDictionary);

    settleOptimisticWatchedValues(
      contexts,
      items.map((item) => ({
        id: item.id,
        isWatched: true,
        isWatchedUpdatedAt: new Date("2026-01-02T00:00:00Z"),
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      })),
    );
    expect(notifications).toBe(2);
    expect(
      Object.values(feedItemsStore.getState().feedItemsDict).every(
        (item) => item.isWatched,
      ),
    ).toBe(true);
    unsubscribe();
  });

  it("rolls a failed bulk update back with one store notification", () => {
    const items = Array.from({ length: 100 }, (_, index) =>
      makeItem({ id: `item-${index}` }),
    );
    feedItemsStore.getState().setFeedItems(items);
    const contexts = applyOptimisticWatchedValues(items, true);
    let notifications = 0;
    const unsubscribe = feedItemsStore.subscribe(() => notifications++);

    rollbackOptimisticWatchedValues(contexts);

    expect(notifications).toBe(1);
    expect(
      Object.values(feedItemsStore.getState().feedItemsDict).every(
        (item) => !item.isWatched,
      ),
    ).toBe(true);
    unsubscribe();
  });

  it("keeps missing and empty optimistic batches notification-free", () => {
    let notifications = 0;
    const unsubscribe = feedItemsStore.subscribe(() => notifications++);

    expect(applyOptimisticWatchedValues([], true)).toEqual([]);
    rollbackOptimisticWatchedValue(undefined);
    rollbackOptimisticWatchedValues([]);

    expect(notifications).toBe(0);
    unsubscribe();
  });
});
