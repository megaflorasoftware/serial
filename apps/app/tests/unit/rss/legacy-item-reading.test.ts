import { eq } from "drizzle-orm";
import Parser from "rss-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBookmarkTestDatabase } from "../bookmarks/database";
import type { CachedFeedResult } from "~/server/rss/feedCache";
import {
  feedItemObservations,
  feedItems,
  feedOriginRss,
  feedOrigins,
  user,
} from "~/server/db/schema";
import { insertFeedWithOrigins } from "~/server/feeds/origins";
import { getDueFeedPage } from "~/server/rss/dueFeeds";
import {
  getCachedFeedResult,
  setCachedFeedResult,
} from "~/server/rss/feedCache";
import { fetchAndInsertFeedData } from "~/server/rss/fetchFeeds";
import { readFeedHttp } from "~/server/rss/feedHttp";
import { digestOf, rssItemDigest } from "~/server/rss/itemObservation";
import { parseSyndicationFeed } from "~/server/rss/syndication";
import { computeItemHash } from "~/server/rss/hash";

vi.mock("~/server/rss/feedHttp", () => ({ readFeedHttp: vi.fn() }));
vi.mock("~/server/rss/feedCache", () => ({
  getCachedFeedResult: vi.fn(() => Promise.resolve(null)),
  setCachedFeedResult: vi.fn(() => Promise.resolve()),
}));
vi.mock("~/server/logger", () => ({
  logMessage: vi.fn(),
  logWarning: vi.fn(),
  logError: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock("~/lib/semaphore", () => ({
  dbSemaphore: { run: <T>(fn: () => T) => fn() },
}));

const BLOG_URL = "https://blog.example.com/feed.xml";
const PUBLISHED = "Tue, 15 Sep 2026 12:00:00 GMT";
const BODY = `<p>${"A long article body. ".repeat(100)}</p>`;
const cover = (index: number) => `https://blog.example.com/cover-${index}.png`;

function blog(posts: number[]) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
<channel><title>Blog</title><link>https://blog.example.com</link><description>A blog</description>
${posts
  .map(
    (index) => `<item><title>Post ${index}</title>
<link>https://blog.example.com/posts/${index}</link><guid>guid-${index}</guid>
<dc:creator>Ada</dc:creator><pubDate>${PUBLISHED}</pubDate>
<media:thumbnail url="${cover(index)}"/>
<content:encoded><![CDATA[${BODY}]]></content:encoded></item>`,
  )
  .join("\n")}
</channel></rss>`;
}

let fixture: Awaited<ReturnType<typeof createBookmarkTestDatabase>>;
let feedId: number;
let served: string;
/** The previous website parser's reading, the one `withLegacyInputs` takes. */
let previousParse: ReturnType<typeof vi.spyOn>;

/** A reader with a Feed of the blog. */
async function subscribe(userId: string) {
  const now = new Date();
  await fixture.database.insert(user).values({
    id: userId,
    name: "Reader",
    email: `${userId}@example.com`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  const feed = await insertFeedWithOrigins(fixture.database, {
    userId,
    isActive: true,
    details: {
      name: "Blog",
      platform: "website",
      imageUrl: "",
      origins: [{ kind: "rss", locator: BLOG_URL }],
    },
  });
  return feed.id;
}

beforeEach(async () => {
  fixture = await createBookmarkTestDatabase();
  feedId = await subscribe("reader");
  served = blog([0, 1, 2]);
  // The server ignores validators, as many feeds do, so every fetch is a 200.
  vi.mocked(readFeedHttp).mockImplementation((url) =>
    url === BLOG_URL
      ? Promise.resolve({
          headers: new Headers(),
          ok: true,
          status: 200,
          statusText: "OK",
          text: served,
          url,
        })
      : Promise.reject(new Error(`Unexpected request for ${url}`)),
  );
  // Only the website path runs here, so every call is the legacy reading.
  previousParse = vi.spyOn(Parser.prototype, "parseString");
});

afterEach(() => {
  previousParse.mockRestore();
  vi.mocked(readFeedHttp).mockReset();
  vi.mocked(getCachedFeedResult).mockReset();
  vi.mocked(getCachedFeedResult).mockResolvedValue(null);
  vi.mocked(setCachedFeedResult).mockClear();
  return fixture.cleanup();
});

/** One fetch of a reader's origin, loaded as the refresh pipeline loads it. */
async function fetchDue(userId = "reader") {
  await fixture.database.update(feedOrigins).set({ nextFetchAt: new Date(0) });
  const due = await getDueFeedPage(fixture.database, {
    userId,
    now: new Date(),
  });
  previousParse.mockClear();
  vi.mocked(readFeedHttp).mockClear();
  const results = [];
  for await (const result of fetchAndInsertFeedData(
    { db: fixture.database },
    due,
  ))
    results.push(result);
  return results;
}

const observations = () => fixture.database.select().from(feedItemObservations);

/** A row as the ingest before Feed origins stored it, with that ingest's hash. */
async function storeLegacyItem(index: number) {
  const previous = {
    contentId: `guid-${index}`,
    title: `Post ${index}`,
    author: "Ada",
    content: BODY,
    thumbnail: cover(index),
    postedAt: new Date(PUBLISHED),
  };
  await fixture.database.insert(feedItems).values({
    ...previous,
    feedId,
    url: `https://blog.example.com/posts/${index}`,
    contentType: "text",
    contentHash: computeItemHash(previous),
  });
}

it.each(["#/", "#!/"])(
  "retains distinct posts with hash-based routes starting with %s across refreshes",
  async (route) => {
    served = blog([1, 0]).replaceAll("/posts/", `/${route}posts/`);
    // A previously processed feed must reach ingest even if nothing changed.
    const { items } = parseSyndicationFeed(served, BLOG_URL);
    await fixture.database.update(feedOriginRss).set({
      itemsDigest: digestOf({
        medium: "text",
        items: items.map(rssItemDigest),
      }),
    });
    await fetchDue();
    const rows = await fixture.database.select().from(feedItems);
    expect(rows.map((row) => row.url).sort()).toEqual([
      `https://blog.example.com/${route}posts/0`,
      `https://blog.example.com/${route}posts/1`,
    ]);
    expect(await fetchDue()).toMatchObject([
      { status: "success", feedItems: [] },
    ]);
    expect(await fixture.database.select().from(feedItems)).toEqual(rows);
  },
);

it("does not read the feed with the previous parser when it parses as it did", async () => {
  await fetchDue();
  const results = await fetchDue();
  // The digest skip ran: nothing was read or written for the items.
  expect(results).toMatchObject([{ status: "success", feedItems: [] }]);
  expect(previousParse.mock.calls.length, "previous parser readings").toBe(0);
});

it("does not read the feed with the previous parser when no stated item predates observations", async () => {
  await fetchDue();
  expect(await observations()).toHaveLength(3);
  // A new post changes the digest, but every stored item is observed.
  served = blog([3, 0, 1, 2]);
  const results = await fetchDue();
  expect(results).toMatchObject([{ status: "success" }]);
  expect(results[0]).toHaveProperty("feedItems.length", 1);
  expect(previousParse.mock.calls.length, "previous parser readings").toBe(0);
});

it("still reads it, and leaves a legacy item alone, while one is stated", async () => {
  await storeLegacyItem(0);
  served = blog([0]);
  await fetchDue();
  served = blog([1, 0]);
  const results = await fetchDue();
  expect(previousParse.mock.calls.length, "previous parser readings").toBe(1);
  // Only the new post is written; the item from before observations stays unobserved.
  expect(results[0]).toHaveProperty("feedItems.length", 1);
  expect(await observations()).toHaveLength(1);
});

describe("a Feed served another reader's parsed feed", () => {
  /**
   * The next fetch takes the entry the last one left in the shared cache, as
   * another reader's fetch of the blog would leave it, and ingests it again.
   */
  async function serveFromSharedCache() {
    const [, result] = vi.mocked(setCachedFeedResult).mock.calls.at(-1)!;
    // The cache stores JSON, so the entry carries no document and no reading.
    // react-doctor-disable-next-line react-doctor/no-json-parse-stringify-clone
    const entry = JSON.parse(JSON.stringify(result)) as CachedFeedResult;
    vi.mocked(getCachedFeedResult).mockResolvedValue(entry);
    await fixture.database.update(feedOriginRss).set({ itemsDigest: null });
  }

  it("fetches the document itself to leave a legacy item alone", async () => {
    await storeLegacyItem(0);
    served = blog([1, 0]);
    await fetchDue();
    await serveFromSharedCache();
    const results = await fetchDue();
    expect(results).toMatchObject([
      { status: "success", fromCache: true, feedItems: [] },
    ]);
    expect(readFeedHttp).toHaveBeenCalledExactlyOnceWith(BLOG_URL);
    expect(previousParse.mock.calls.length, "previous parser readings").toBe(1);
    expect(await observations()).toHaveLength(1);
  });

  it("fetches nothing when no stated item predates observations", async () => {
    await fetchDue();
    await serveFromSharedCache();
    const results = await fetchDue();
    expect(results).toMatchObject([
      { status: "success", fromCache: true, feedItems: [] },
    ]);
    expect(readFeedHttp).not.toHaveBeenCalled();
    expect(previousParse.mock.calls.length, "previous parser readings").toBe(0);
  });

  /** The reader's Feed: which of its items an origin observed, and the digest its origin keeps. */
  async function readerState() {
    const observed = await fixture.database
      .select({ url: feedItems.url })
      .from(feedItemObservations)
      .innerJoin(feedItems, eq(feedItems.id, feedItemObservations.itemId))
      .where(eq(feedItems.feedId, feedId));
    const [origin] = await fixture.database
      .select({ itemsDigest: feedOriginRss.itemsDigest })
      .from(feedOriginRss)
      .innerJoin(feedOrigins, eq(feedOrigins.id, feedOriginRss.originId))
      .where(eq(feedOrigins.feedId, feedId));
    return {
      observed: observed.map((item) => item.url),
      digest: origin!.itemsDigest,
    };
  }

  function serveWithValidators() {
    vi.mocked(readFeedHttp).mockImplementation((url, options) => {
      const headers = new Headers(options?.headers);
      const unchanged =
        headers.get("if-none-match") === '"v2"' ||
        headers.get("if-modified-since") === PUBLISHED;
      return Promise.resolve({
        url,
        status: unchanged ? 304 : 200,
        ok: !unchanged,
        statusText: unchanged ? "Not Modified" : "OK",
        headers: new Headers({
          etag: '"v2"',
          "last-modified": PUBLISHED,
          "cache-control": "max-age=900",
        }),
        text: unchanged ? "" : served,
      });
    });
  }

  it.each(["before", "during"] as const)(
    "recovers a missed edit after an incomplete legacy ingest with validators stored %s the fetch",
    async (when) => {
      await storeLegacyItem(0);
      const [rss] = await fixture.database.select().from(feedOriginRss);
      const originId = rss!.originId;
      const storePreviousState = () =>
        fixture.database
          .update(feedOriginRss)
          .set({
            etag: '"v1"',
            lastModifiedHeader: "Mon, 14 Sep 2026 12:00:00 GMT",
            itemsDigest: "previous",
          })
          .where(eq(feedOriginRss.originId, originId));
      if (when === "before") await storePreviousState();

      served = blog([1, 0]).replace("Post 0", "Post edited");
      serveWithValidators();
      await subscribe("other");
      await fetchDue("other");
      const [, entry] = vi.mocked(setCachedFeedResult).mock.calls.at(-1)!;
      vi.mocked(getCachedFeedResult).mockResolvedValueOnce(entry);
      vi.mocked(readFeedHttp).mockImplementationOnce(async () => {
        if (when === "during") await storePreviousState();
        throw new Error("socket hang up");
      });

      // Keep the new post and schedule while the older post waits for its document.
      expect(await fetchDue()).toMatchObject([
        {
          status: "success",
          fromCache: true,
          feedItems: [{ title: "Post 1" }],
        },
      ]);
      const readRss = () =>
        fixture.database
          .select()
          .from(feedOriginRss)
          .where(eq(feedOriginRss.originId, originId))
          .get();
      expect(await readRss()).toMatchObject({
        etag: null,
        lastModifiedHeader: null,
        itemsDigest: null,
      });
      const origin = await fixture.database
        .select()
        .from(feedOrigins)
        .where(eq(feedOrigins.id, originId))
        .get();
      expect(
        origin!.nextFetchAt!.getTime() - origin!.lastFetchedAt!.getTime(),
      ).toBe(900_000);

      // Only the first uncached request needs the full document.
      expect(await fetchDue()).toMatchObject([
        { status: "success", feedItems: [{ title: "Post edited" }] },
      ]);
      expect(readFeedHttp).toHaveBeenCalledExactlyOnceWith(BLOG_URL, {
        headers: {},
      });
      const recovered = await readRss();
      expect(recovered).toMatchObject({
        etag: '"v2"',
        lastModifiedHeader: PUBLISHED,
        itemsDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      expect(await fetchDue()).toMatchObject([{ status: "skipped" }]);
      expect(await readRss()).toEqual(recovered);
      vi.mocked(readFeedHttp).mockRejectedValueOnce(new Error("offline"));
      expect(await fetchDue()).toMatchObject([{ status: "error" }]);
      expect(await readRss()).toEqual(recovered);
    },
  );

  it("leaves a legacy item alone until the document can be fetched again", async () => {
    await storeLegacyItem(0);
    served = blog([1, 0]);
    await subscribe("other");
    await fetchDue("other");
    await serveFromSharedCache();
    vi.mocked(readFeedHttp).mockRejectedValueOnce(new Error("socket hang up"));
    const failed = await fetchDue();
    // The new post is ingested; the item from before observations is not judged.
    expect(failed).toMatchObject([{ status: "success", fromCache: true }]);
    expect(failed[0]).toHaveProperty("feedItems.length", 1);
    expect(await readerState()).toEqual({
      observed: ["https://blog.example.com/posts/1"],
      digest: null,
    });

    const next = await fetchDue();
    expect(next).toMatchObject([
      { status: "success", fromCache: true, feedItems: [] },
    ]);
    expect(previousParse.mock.calls.length, "previous parser readings").toBe(1);
    expect(await readerState()).toEqual({
      observed: ["https://blog.example.com/posts/1"],
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });
});
