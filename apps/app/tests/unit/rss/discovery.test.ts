import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedHttpResponse } from "~/server/rss/feedHttp";
import { discoverFeeds } from "~/server/feeds/discovery";

const { captureException, readFeedHttp } = vi.hoisted(() => ({
  captureException: vi.fn(),
  readFeedHttp: vi.fn(),
}));

vi.mock("~/server/logger", () => ({ captureException }));
vi.mock("~/server/rss/feedHttp", () => ({ readFeedHttp }));

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Example RSS</title><link>https://example.com/</link>
  <description>Posts</description>
  <item><title>Post</title><link>https://example.com/post</link></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example Atom</title><id>https://example.com/</id>
  <updated>2026-01-01T00:00:00Z</updated>
  <entry>
    <title>Post</title><id>https://example.com/post</id>
    <updated>2026-01-01T00:00:00Z</updated>
  </entry>
</feed>`;

type Page = { body: string; headers?: HeadersInit; url?: string };

function response(url: string, status: number, page: Page): FeedHttpResponse {
  return {
    headers: new Headers(page.headers),
    ok: status === 200,
    status,
    statusText: "",
    text: page.body,
    url: page.url ?? url,
  };
}

/** Serves the given pages and answers every other URL with a 404. */
function servePages(pages: Record<string, Page>) {
  readFeedHttp.mockImplementation((url: string) => {
    const page = pages[url];
    return Promise.resolve(
      page
        ? response(url, 200, page)
        : response(url, 404, { body: "Not found" }),
    );
  });
}

function requestedUrls() {
  return readFeedHttp.mock.calls.map(([url]) => url as string);
}

let userCount = 0;
function discover(url: string) {
  userCount += 1;
  return discoverFeeds(`discovery-user-${userCount}`, url);
}

beforeEach(() => {
  captureException.mockReset();
  readFeedHttp.mockReset();
});

describe("Feed discovery", () => {
  it("reports a failed page read without probing for Feeds", async () => {
    const failure = new Error("Feed request exceeded 15000ms total duration");
    readFeedHttp.mockRejectedValue(failure);

    await expect(discover("https://example.com/")).resolves.toEqual([]);

    expect(requestedUrls()).toEqual(["https://example.com/"]);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(failure, {
      context: "feed-discovery-feedscout",
      url: "https://example.com/",
    });
  });

  it("returns a URL that is already a Feed without further requests", async () => {
    servePages({ "https://example.com/rss.xml": { body: RSS } });

    await expect(
      discover("https://example.com/rss.xml"),
    ).resolves.toMatchObject([
      {
        url: "https://example.com/rss.xml",
        title: "Example RSS",
        format: "rss",
      },
    ]);
    expect(requestedUrls()).toEqual(["https://example.com/rss.xml"]);
  });

  it("finds Feeds linked from the page, relative to where it redirected", async () => {
    servePages({
      "https://example.com/": {
        url: "https://www.example.com/blog/",
        body: `<html><head>
          <link rel="alternate" type="application/rss+xml" href="posts.xml">
          <link rel="alternate" type="application/atom+xml" href="/atom.xml">
          <link rel="alternate" type="application/rss+xml" href="/missing.xml">
        </head></html>`,
      },
      "https://www.example.com/blog/posts.xml": { body: RSS },
      "https://www.example.com/atom.xml": { body: ATOM },
    });

    const feeds = await discover("https://example.com/");

    expect(feeds.map(({ url, title, format }) => [url, title, format])).toEqual(
      [
        ["https://www.example.com/blog/posts.xml", "Example RSS", "rss"],
        ["https://www.example.com/atom.xml", "Example Atom", "atom"],
      ],
    );
    expect(captureException).not.toHaveBeenCalled();
  });

  it("finds a Feed announced in the Link header", async () => {
    servePages({
      "https://example.com/": {
        body: "<html></html>",
        headers: {
          Link: '</header.xml>; rel="alternate"; type="application/rss+xml"',
        },
      },
      "https://example.com/header.xml": { body: RSS },
    });

    await expect(discover("https://example.com/")).resolves.toMatchObject([
      { url: "https://example.com/header.xml", title: "Example RSS" },
    ]);
  });

  it("guesses common Feed paths within the request limit", async () => {
    servePages({
      "https://example.com/": { body: "<html></html>" },
      "https://example.com/feed": { body: RSS },
    });

    await expect(discover("https://example.com/")).resolves.toMatchObject([
      { url: "https://example.com/feed", title: "Example RSS" },
    ]);
    expect(requestedUrls()).toHaveLength(9);
  });

  it("finds the Feeds of a known platform", async () => {
    const releases = "https://github.com/example/project/releases.atom";
    servePages({
      "https://github.com/example/project": { body: "<html></html>" },
      [releases]: { body: ATOM },
    });

    await expect(
      discover("https://github.com/example/project"),
    ).resolves.toMatchObject([{ url: releases, format: "atom" }]);
  });

  it("recognizes a self-hosted platform from its page", async () => {
    const latest = "https://forum.example.com/latest.rss";
    servePages({
      "https://forum.example.com/": {
        body: '<html><head><meta name="generator" content="Discourse 3.4.0"></head></html>',
      },
      [latest]: { body: RSS },
    });

    await expect(discover("https://forum.example.com/")).resolves.toMatchObject(
      [{ url: latest, format: "rss" }],
    );
  });

  it("offers a Feed the page links to alongside its platform's Feeds", async () => {
    const blog = "https://example.blogspot.com";
    const feedBurner = "https://feeds.feedburner.com/example";
    const platformFeeds = [
      `${blog}/feeds/posts/default`,
      `${blog}/feeds/posts/default?alt=rss`,
      `${blog}/feeds/posts/summary`,
      `${blog}/feeds/posts/summary?alt=rss`,
      `${blog}/feeds/comments/default`,
      `${blog}/feeds/comments/default?alt=rss`,
    ];
    servePages({
      [`${blog}/`]: {
        body: `<html><head>
          <link rel="alternate" type="application/atom+xml" href="http://example.blogspot.com/feeds/posts/default">
          <link rel="alternate" type="application/rss+xml" href="http://example.blogspot.com/feeds/posts/default?alt=rss">
        </head><body>
          <a href="#">RSS</a>
          <a href="mailto:author@example.com">Feedback</a>
          <a href="${blog}/atom.xml">Atom</a>
          <a href="${feedBurner}" title="Subscribe to my feed">Subscribe</a>
        </body></html>`,
      },
      [feedBurner]: { body: RSS },
      ...Object.fromEntries(platformFeeds.map((url) => [url, { body: ATOM }])),
    });

    const feeds = await discover(`${blog}/`);

    expect(feeds.map(({ url }) => url).sort()).toEqual(
      [feedBurner, ...platformFeeds].sort(),
    );
    expect(requestedUrls()).toHaveLength(9);
  });

  it("tries every Feed a page declares, however many links mention feeds", async () => {
    const declared = ["posts", "links", "photos"].map(
      (name) => `https://feeds.feedburner.com/example-${name}`,
    );
    const links = declared.map(
      (url) =>
        `<link rel="alternate" type="application/rss+xml" href="${url}">`,
    );
    servePages({
      "https://example.blogspot.com/": {
        body: `<html><head>${links.join("")}</head><body>
          <a href="/feedback">Feedback</a><a href="/atomic">Atomic</a>
        </body></html>`,
      },
      ...Object.fromEntries(declared.map((url) => [url, { body: RSS }])),
    });

    const feeds = await discover("https://example.blogspot.com/");

    expect(feeds.map(({ url }) => url)).toEqual(declared);
    expect(requestedUrls()).toHaveLength(9);
  });

  it("keeps a platform's Feeds when the page declares many others", async () => {
    const posts = "https://example.blogspot.com/feeds/posts/default";
    const links = Array.from(
      { length: 9 },
      (_, index) =>
        `<link rel="alternate" type="application/json" href="/api/${index}">`,
    );
    servePages({
      "https://example.blogspot.com/": { body: links.join("") },
      [posts]: { body: ATOM },
    });

    await expect(
      discover("https://example.blogspot.com/"),
    ).resolves.toMatchObject([{ url: posts }]);
    expect(requestedUrls()).toHaveLength(9);
  });

  it("tries a platform Feed's other addresses when the linked one fails", async () => {
    const working = "https://example.wordpress.com/feed/";
    servePages({
      "https://example.wordpress.com/": {
        body: '<a href="https://example.wordpress.com/?feed=rss2">RSS</a>',
      },
      [working]: { body: RSS },
    });

    await expect(
      discover("https://example.wordpress.com/"),
    ).resolves.toMatchObject([{ url: working }]);
  });

  it("tries the platform Feeds a page links to before its other ones", async () => {
    const profile = "https://www.douban.com/people/example/";
    const linked = "https://www.douban.com/feed/review/best";
    servePages({
      [profile]: {
        body: `<link rel="alternate" type="application/rss+xml" href="${linked}">`,
      },
      [linked]: { body: RSS },
    });

    await expect(discover(profile)).resolves.toMatchObject([{ url: linked }]);
    expect(requestedUrls()).toHaveLength(9);
  });

  it("keeps a platform's Feeds when the page has many links that mention feeds", async () => {
    const repository = "https://github.com/example/feed-tools";
    const platformFeeds = ["releases", "commits", "tags"].map(
      (name) => `${repository}/${name}.atom`,
    );
    const links = Array.from(
      { length: 12 },
      (_, index) =>
        `<a href="https://tools.example.com/${index}">RSS tool ${index}</a>`,
    );
    servePages({
      [repository]: { body: `<html><body>${links.join("")}</body></html>` },
      ...Object.fromEntries(platformFeeds.map((url) => [url, { body: ATOM }])),
    });

    const feeds = await discover(repository);

    expect(feeds.map(({ url }) => url)).toEqual(platformFeeds);
    expect(requestedUrls()).toHaveLength(9);
  });

  it("does not search a page for platforms that are recognized by URL", async () => {
    servePages({
      "https://example.com/": {
        body: '<html><head><meta name="generator" content="Discuz! X3.4"></head></html>',
      },
    });

    await discover("https://example.com/");

    expect(requestedUrls().filter((url) => url.includes("forum.php"))).toEqual(
      [],
    );
  });

  it("searches only the start of a page for self-hosted platforms", async () => {
    const generator = '<meta name="generator" content="Discourse 3.4.0">';
    servePages({
      "https://forum.example.com/": {
        body: `<html><head><!--${"x".repeat(128 * 1_024)}-->${generator}</head></html>`,
      },
    });

    await discover("https://forum.example.com/");

    expect(requestedUrls()).not.toContain(
      "https://forum.example.com/latest.rss",
    );
  });

  it("keeps the Feeds it finds when another request fails", async () => {
    readFeedHttp.mockImplementation((url: string) => {
      if (url === "https://example.com/") {
        return Promise.resolve(
          response(url, 200, {
            body: `<link rel="alternate" type="application/rss+xml" href="/down.xml">
              <link rel="alternate" type="application/rss+xml" href="/up.xml">`,
          }),
        );
      }
      return url === "https://example.com/up.xml"
        ? Promise.resolve(response(url, 200, { body: RSS }))
        : Promise.reject(new Error("Connection refused"));
    });

    await expect(discover("https://example.com/")).resolves.toMatchObject([
      { url: "https://example.com/up.xml" },
    ]);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("returns a YouTube channel Feed once, by channel id", async () => {
    const channelId = `UC${"a".repeat(22)}`;
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    servePages({
      "https://www.youtube.com/@example": {
        body: `<html><head><meta property="og:title" content="Example Channel"><link rel="alternate" type="application/rss+xml" title="RSS" href="${feedUrl}"></head></html>`,
      },
      [feedUrl]: { body: ATOM },
    });

    const feeds = await discover("https://www.youtube.com/@example");

    expect(feeds.filter((feed) => feed.url === feedUrl)).toEqual([
      { url: feedUrl, title: "Example Channel", format: "atom" },
    ]);
  });
});
