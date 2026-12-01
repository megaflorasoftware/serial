import { afterEach, describe, expect, it } from "vitest";
import type { ReaderBody } from "@serial/standard-site";
import type { ApplicationFeedItem } from "~/server/db/schema";
import {
  keepLoadedFeedBody,
  mergeFeedItem,
} from "~/lib/data/feed-items/mergeFeedItem";
import {
  clearPendingFeedItemOverrides,
  setPendingWatchedOverride,
} from "~/lib/data/feed-items/pendingMutations";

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
    body: htmlBody("Original content"),
    contentSnippet: "Original snippet",
    contentType: "text",
    isWatched: false,
    isWatchLater: false,
    progress: 0,
    duration: 0,
    orientation: null,
    postedAt: new Date("2026-01-01"),
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    isWatchedUpdatedAt: null,
    isWatchLaterUpdatedAt: null,
    contentHash: "hash-1",
    platform: "website",
    ...overrides,
  };
}

/** An HTML body's revision is its item's content hash, as the server sets it. */
function htmlBody(html: string, revision = "hash-1"): ReaderBody {
  return { form: "html", html, revision };
}

function sourceBody(): ReaderBody {
  return {
    form: "source",
    source: {
      uri: "at://did:plc:alice/site.standard.document/post",
      cid: "bafy",
      record: "{}",
      blobs: [],
    },
    references: [],
    revision: "bafy",
  };
}

describe("mergeFeedItem", () => {
  afterEach(() => {
    clearPendingFeedItemOverrides();
  });

  it("preserves versioned item fields when the content hash matches", () => {
    const existingItem = makeItem();
    const incomingItem = makeItem({
      title: "Incoming title",
      body: htmlBody("Incoming content"),
      contentSnippet: "Incoming snippet",
      thumbnail: "https://example.com/incoming.jpg",
      isWatched: true,
      isWatchLater: true,
      isWatchedUpdatedAt: new Date("2026-01-02"),
      isWatchLaterUpdatedAt: new Date("2026-01-03"),
      progress: 42,
      duration: 100,
      updatedAt: new Date("2026-01-04"),
      contentHash: "hash-1",
    });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.title).toBe("Original title");
    // Same revision, but the server sent a body: the served body is freshest.
    expect(mergedItem.body).toEqual(htmlBody("Incoming content"));
    expect(mergedItem.contentSnippet).toBe("Original snippet");
    expect(mergedItem.thumbnail).toBe("https://example.com/original.jpg");
    expect(mergedItem.isWatched).toBe(true);
    expect(mergedItem.isWatchLater).toBe(true);
    expect(mergedItem.isWatchedUpdatedAt).toEqual(new Date("2026-01-02"));
    expect(mergedItem.isWatchLaterUpdatedAt).toEqual(new Date("2026-01-03"));
    expect(mergedItem.progress).toBe(42);
    expect(mergedItem.duration).toBe(100);
    expect(mergedItem.updatedAt).toEqual(new Date("2026-01-04"));
  });

  it("uses incoming versioned fields when the content hash changes", () => {
    const existingItem = makeItem();
    const incomingItem = makeItem({
      title: "Incoming title",
      body: htmlBody("Incoming content"),
      contentSnippet: "Incoming snippet",
      thumbnail: "https://example.com/incoming.jpg",
      contentHash: "hash-2",
    });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.title).toBe("Incoming title");
    expect(mergedItem.body).toEqual(htmlBody("Incoming content"));
    expect(mergedItem.contentSnippet).toBe("Incoming snippet");
    expect(mergedItem.thumbnail).toBe("https://example.com/incoming.jpg");
  });

  it("accepts incoming server metadata regardless of updatedAt", () => {
    const existingItem = makeItem({
      isWatched: true,
      updatedAt: new Date("2026-01-04T12:00:00Z"),
    });
    const incomingItem = makeItem({
      updatedAt: new Date("2026-01-04T11:59:59Z"),
    });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.isWatched).toBe(false);
    expect(mergedItem.updatedAt).toEqual(new Date("2026-01-04T11:59:59Z"));
  });

  it("preserves explicitly pending fields when server metadata arrives", () => {
    const existingItem = makeItem({
      isWatched: true,
    });
    const pendingWatchedAt = new Date("2026-01-04T12:00:00Z");
    setPendingWatchedOverride(existingItem.id, true, pendingWatchedAt);
    const incomingItem = makeItem({
      updatedAt: new Date("2026-01-04T11:59:59Z"),
    });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.isWatched).toBe(true);
    expect(mergedItem.isWatchedUpdatedAt).toEqual(pendingWatchedAt);
    expect(mergedItem.updatedAt).toEqual(new Date("2026-01-04T11:59:59Z"));
  });

  it("fills a missing cached body when the hash matches", () => {
    const existingItem = makeItem({ body: null, contentSnippet: "" });
    const incomingItem = makeItem({ contentHash: "hash-1" });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.body).toEqual(htmlBody("Original content"));
    expect(mergedItem.contentSnippet).toBe("Original snippet");
  });

  it.each([
    ["an HTML", htmlBody("Original content")],
    ["a Document source", sourceBody()],
  ])(
    "keeps %s body across a hash-matching metadata refresh",
    (_label, body) => {
      const existingItem = makeItem({ body });
      const incomingItem = makeItem({ body: undefined, contentHash: "hash-1" });

      expect(mergeFeedItem(existingItem, incomingItem).body).toEqual(body);
    },
  );

  it("drops a loaded body when the server names its first revision", () => {
    // A row ingested before hashing gains a hash on its next edit; the body
    // loaded under no revision cannot be trusted against the new one.
    const existingItem = makeItem({ contentHash: null });
    const incomingItem = makeItem({ body: undefined, contentHash: "hash-1" });

    expect(mergeFeedItem(existingItem, incomingItem).body).toBeNull();
  });

  it("keeps the loaded snippet with a body kept across an unknown revision", () => {
    const existingItem = makeItem({ contentHash: null });
    const incomingItem = makeItem({
      body: undefined,
      contentHash: null,
      contentSnippet: "Row snippet",
    });

    expect(mergeFeedItem(existingItem, incomingItem).contentSnippet).toBe(
      "Original snippet",
    );
  });

  it("keeps a loaded body but takes the incoming record when no revision is known", () => {
    // Rows ingested before hashing and list payloads both lack a hash; the
    // body loaded by a direct open must survive the next list refresh, while
    // descriptor changes such as orientation still land.
    const existingItem = makeItem({ contentHash: null });
    const incomingItem = makeItem({
      body: undefined,
      contentHash: null,
      title: "Incoming title",
      orientation: "vertical",
    });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.body).toEqual(htmlBody("Original content"));
    expect(mergedItem.title).toBe("Incoming title");
    expect(mergedItem.orientation).toBe("vertical");
  });

  it("takes a freshly served body and its hash over a cached one", () => {
    const existingItem = makeItem({ contentHash: null });
    const incomingItem = makeItem({
      body: htmlBody("Edited content", "hash-2"),
      contentHash: "hash-2",
    });

    const mergedItem = mergeFeedItem(existingItem, incomingItem);

    expect(mergedItem.body).toEqual(htmlBody("Edited content", "hash-2"));
    expect(mergedItem.contentHash).toBe("hash-2");
    // The next list refresh can now tell a further revision apart.
    expect(
      mergeFeedItem(
        mergedItem,
        makeItem({ body: undefined, contentHash: "hash-3" }),
      ).body,
    ).toBeNull();
  });

  it("drops the cached body when the hash changes", () => {
    const existingItem = makeItem({ body: sourceBody() });
    const incomingItem = makeItem({ body: undefined, contentHash: "hash-2" });

    expect(mergeFeedItem(existingItem, incomingItem).body).toBeNull();
  });
});

describe("keepLoadedFeedBody", () => {
  it("keeps a loaded body when an archived list row arrives without one", () => {
    const loadedItem = makeItem({ isWatched: true });
    const listRow = makeItem({
      isWatched: true,
      body: null,
      contentSnippet: "Row snippet",
    });

    const kept = keepLoadedFeedBody(loadedItem, listRow);

    expect(kept.body).toEqual(loadedItem.body);
    // The snippet stays paired with the body it was loaded with.
    expect(kept.contentSnippet).toBe("Original snippet");
    expect(kept.isWatched).toBe(true);
  });

  it("keeps a known-empty body when a list row arrives without one", () => {
    const loadedItem = makeItem({ body: htmlBody("") });
    const listRow = makeItem({ body: null });

    expect(keepLoadedFeedBody(loadedItem, listRow).body).toEqual(htmlBody(""));
  });

  it("keeps the known revision when a row names none", () => {
    const loadedItem = makeItem();
    const hashlessRow = makeItem({ body: null, contentHash: null });

    const kept = keepLoadedFeedBody(loadedItem, hashlessRow);

    expect(kept.body).toEqual(loadedItem.body);
    expect(kept.contentHash).toBe("hash-1");
    // A later row naming the original revision again keeps the body.
    expect(
      keepLoadedFeedBody(kept, makeItem({ body: null, contentHash: "hash-1" }))
        .body,
    ).toEqual(loadedItem.body);
  });

  it("keeps a loaded body for video items", () => {
    const loadedItem = makeItem({ contentType: "video" });
    const listRow = makeItem({ contentType: "video", body: null });

    expect(keepLoadedFeedBody(loadedItem, listRow).body).toEqual(
      loadedItem.body,
    );
  });

  it("drops the loaded body when the revision moves", () => {
    const loadedItem = makeItem({ isWatched: true });
    const listRow = makeItem({
      isWatched: true,
      body: null,
      contentHash: "hash-2",
    });

    expect(keepLoadedFeedBody(loadedItem, listRow)).toBe(listRow);
  });

  it("takes an incoming body over the loaded one", () => {
    const loadedItem = makeItem();
    const incomingItem = makeItem({ body: htmlBody("Incoming content") });

    expect(keepLoadedFeedBody(loadedItem, incomingItem)).toBe(incomingItem);
  });
});
