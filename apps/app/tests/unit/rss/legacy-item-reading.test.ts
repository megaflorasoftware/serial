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

beforeEach(async () => {
  fixture = await createBookmarkTestDatabase();
  const now = new Date();
  await fixture.database.insert(user).values({
    id: "reader",
    name: "Reader",
    email: "reader@example.com",
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  feedId = (
    await insertFeedWithOrigins(fixture.database, {
      userId: "reader",
      isActive: true,
      details: {
        name: "Blog",
        platform: "website",
        imageUrl: "",
        origins: [{ kind: "rss", locator: BLOG_URL }],
      },
    })
  ).id;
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

/** One fetch of the Feed's origin, loaded as the refresh pipeline loads it. */
async function fetchDue() {
  await fixture.database.update(feedOrigins).set({ nextFetchAt: new Date(0) });
  const due = await getDueFeedPage(fixture.database, {
    userId: "reader",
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

  it("converts the legacy item when the document cannot be fetched again", async () => {
    await storeLegacyItem(0);
    served = blog([1, 0]);
    await fetchDue();
    await serveFromSharedCache();
    vi.mocked(readFeedHttp).mockRejectedValue(new Error("socket hang up"));
    const results = await fetchDue();
    expect(results).toMatchObject([{ status: "success", fromCache: true }]);
    expect(results[0]).toHaveProperty("feedItems.length", 1);
    expect(await observations()).toHaveLength(2);
  });
});
