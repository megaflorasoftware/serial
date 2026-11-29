import { createRouterClient } from "@orpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBookmarkTestDatabase } from "../bookmarks/database";
import type * as Publications from "~/server/feeds/publications";
import type * as FetchFeeds from "~/server/rss/fetchFeeds";
import type * as Limits from "~/server/bookmarks/limits";
import type * as AtprotoClient from "~/server/rss/atprotoClient";
import type { CaptureLease } from "~/server/bookmarks/limits";
import type { ORPCContext } from "~/server/orpc/base";
import { addExtensionFeed } from "~/app/api.extension.feeds";
import { create } from "~/server/api/routers/feed-router";
import { authenticatedExtensionUser } from "~/server/auth/extensionRequest";
import { captureLimiter } from "~/server/bookmarks/limits";
import { createFeedsForUser } from "~/server/feeds/create";
import { streamDiscoverFeeds } from "~/server/feeds/discovery";
import { insertFeedWithOrigins } from "~/server/feeds/origins";
import {
  publicationRow,
  resolvePublication,
} from "~/server/feeds/publications";
import { feedOrigins, feeds, user } from "~/server/db/schema";
import { readFeedHttp } from "~/server/rss/feedHttp";
import { fetchNewFeedDetails } from "~/server/rss/fetchFeeds";
import { newRssFeedDetails } from "~/server/rss/types";
import { getFeedsActivationBudget } from "~/server/subscriptions/helpers";

// The add modal's procedure and the extension's route use the fixture database.
const state = vi.hoisted((): { database: unknown } => ({
  database: undefined,
}));
vi.mock("~/server/db", () => ({
  get db() {
    return state.database;
  },
}));
vi.mock("~/server/auth", () => ({ auth: {} }));
vi.mock("~/server/auth/extensionRequest", () => ({
  authenticatedExtensionUser: vi.fn(),
}));
vi.mock("~/server/reconciliation/invalidation", () => ({
  organizationInvalidationSummary: vi.fn(),
  publishReconciliationInvalidation: vi.fn(),
}));
// The real wake would start a sync run against the PDS.
vi.mock("~/server/publication-sync/wake", () => ({
  wakeRequestedSync: vi.fn(),
}));
const { listDocuments } = vi.hoisted(() => ({ listDocuments: vi.fn() }));
vi.mock("~/server/rss/atprotoClient", async (original) => ({
  ...(await original<typeof AtprotoClient>()),
  createPublicationClient: () => ({ list: listDocuments }),
}));
vi.mock("~/server/subscriptions/helpers", () => ({
  getFeedsActivationBudget: vi.fn(),
}));
vi.mock("~/server/rss/feedHttp", () => ({ readFeedHttp: vi.fn() }));
vi.mock("~/server/rss/fetchFeeds", async (original) => ({
  ...(await original<typeof FetchFeeds>()),
  fetchNewFeedDetails: vi.fn(),
}));
vi.mock("~/server/feeds/publications", async (original) => ({
  ...(await original<typeof Publications>()),
  resolvePublication: vi.fn(),
}));
// Unit tests skip env parsing, so the limiter would get no server cap. Use the default of 8.
vi.mock("~/server/bookmarks/limits", async (original) => {
  const actual = await original<typeof Limits>();
  return { ...actual, captureLimiter: new actual.CaptureLimiter(8) };
});

const siteUrl = "https://example.com/";
const rssUrl = "https://example.com/feed.xml";
const publication = {
  uri: "at://did:plc:example/site.standard.publication/one",
  did: "did:plc:example",
  rkey: "one",
  siteUrl,
  name: "Example publication",
};
/** The publication's repository lists one document, at `path`. */
function listDocument(path: string) {
  listDocuments.mockResolvedValue({
    records: [
      {
        uri: `at://${publication.did}/site.standard.document/post`,
        cid: "cidpost",
        value: {
          $type: "site.standard.document",
          title: "Post",
          publishedAt: "2026-11-29T12:00:00Z",
          site: publication.uri,
          path,
        },
      },
    ],
    cursor: undefined,
  });
}
const rssDetails = () =>
  newRssFeedDetails({
    url: rssUrl,
    name: "Example",
    platform: "website",
    siteUrl,
  });

/**
 * The publication's website: it advertises its RSS Feed and, unless told
 * otherwise, declares the publication. `pageStatus` is how its page answers.
 */
function serveWebsite({ declares = true, pageStatus = 200 } = {}) {
  vi.mocked(readFeedHttp).mockImplementation(async (url) => {
    const answer = (text: string, status = 200) => ({
      url,
      text,
      ok: status === 200,
      status,
      statusText: "",
      headers: new Headers(),
    });
    if (url === siteUrl)
      return answer(
        `<html><head>
          <link rel="alternate" type="application/rss+xml" href="/feed.xml">
          ${declares ? `<link rel="site.standard.publication" href="${publication.uri}">` : ""}
        </head></html>`,
        pageStatus,
      );
    if (url === rssUrl)
      return answer(
        `<rss version="2.0"><channel><title>Example</title><link>${siteUrl}</link><description>News</description><item><title>Post</title><link>${siteUrl}post</link></item></channel></rss>`,
      );
    return answer("", 404);
  });
}

let fixture: Awaited<ReturnType<typeof createBookmarkTestDatabase>>;
let held: CaptureLease[] = [];

beforeEach(async () => {
  vi.clearAllMocks();
  fixture = await createBookmarkTestDatabase();
  state.database = fixture.database;
  vi.mocked(authenticatedExtensionUser).mockResolvedValue({
    id: "owner",
  } as never);
  await fixture.database.insert(user).values({
    id: "owner",
    name: "Owner",
    email: "owner@example.com",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  vi.mocked(getFeedsActivationBudget).mockResolvedValue({
    remainingSlots: 10,
    maxActiveFeeds: 10,
  });
  vi.mocked(resolvePublication).mockResolvedValue(publication);
  vi.mocked(fetchNewFeedDetails).mockImplementation(async (url) =>
    url === rssUrl ? [rssDetails()] : [],
  );
  serveWebsite();
  // The publication's documents are the RSS Feed's articles.
  listDocument("/post");
  // The reader already follows the site's RSS Feed.
  await insertFeedWithOrigins(fixture.database, {
    userId: "owner",
    details: rssDetails(),
    isActive: true,
  });
});
afterEach(() => {
  for (const lease of held) if (lease.ok) lease.release();
  held = [];
  return fixture.cleanup();
});

/**
 * The modal's row for the publication from a handle search or an `at://` link,
 * whose site the search's own discovery did not finish reading: it carries
 * only the Atmosphere origin.
 */
const addPublication = () =>
  createFeedsForUser({
    database: fixture.database,
    userId: "owner",
    url: siteUrl,
    selection: publicationRow(publication),
    categoryIds: [],
  });

const userFeeds = () => fixture.database.select().from(feeds);

/** Each of the reader's Feeds with the kinds of its origins. */
async function feedsWithOriginKinds() {
  const origins = await fixture.database.select().from(feedOrigins);
  return (await userFeeds()).map((feed) => ({
    id: feed.id,
    origins: origins
      .filter((origin) => origin.feedId === feed.id)
      .map((origin) => origin.kind),
  }));
}

it("attaches the publication to the reader's RSS Feed when discovery gets a slot", async () => {
  await addPublication();
  expect(await userFeeds()).toHaveLength(1);
  expect(
    (await fixture.database.select().from(feedOrigins)).map(
      (origin) => origin.kind,
    ),
  ).toEqual(["rss", "atproto"]);
});

/** Ways discovery's limits are all taken when the reader adds the publication. */
const busyDiscovery = [
  [
    "the reader's sync holds its 4 background slots and their extension popup's discovery holds the fifth",
    async () => {
      for (let index = 0; index < 4; index++)
        held.push(
          await captureLimiter.acquireInBackground("owner", "discovery"),
        );
      held.push(captureLimiter.acquire("owner", "discovery"));
    },
  ],
  [
    "other users' syncs and searches fill the server's 8 slots",
    async () => {
      for (let index = 0; index < 4; index++)
        held.push(
          await captureLimiter.acquireInBackground("sync-a", "discovery"),
        );
      for (let index = 0; index < 2; index++)
        held.push(
          await captureLimiter.acquireInBackground("sync-b", "discovery"),
        );
      held.push(captureLimiter.acquire("searcher", "discovery"));
      held.push(captureLimiter.acquire("capturer", "app"));
    },
  ],
] as const;
const busyMessage =
  "Serial is busy checking other feeds. Try again in a moment.";

describe("adding a publication while discovery is busy", () => {
  it.each(busyDiscovery)(
    "never leaves a second Feed for the site when %s",
    async (_, fill) => {
      await fill();
      expect(held.every((lease) => lease.ok)).toBe(true);
      // A busy Add may fail and be retried, but it must not create a duplicate.
      await addPublication().catch(() => undefined);
      expect(await feedsWithOriginKinds()).toHaveLength(1);
    },
  );

  it.each(busyDiscovery)(
    "tells the reader in the add modal to try again when %s",
    async (_, fill) => {
      await fill();
      const modal = createRouterClient(
        { create },
        {
          context: {
            headers: new Headers(),
            session: { id: "session" },
            user: { id: "owner" },
            db: fixture.database,
          } as ORPCContext,
        },
      );
      await expect(
        modal.create({
          url: siteUrl,
          selection: publicationRow(publication),
          categoryIds: [],
        }),
      ).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
        message: busyMessage,
      });
    },
  );

  it.each(busyDiscovery)(
    "tells the reader in the extension popup to try again when %s",
    async (_, fill) => {
      await fill();
      const response = await addExtensionFeed(
        new Request("https://serial.example/api/extension/feeds", {
          method: "POST",
          headers: {
            Authorization: "Bearer serial_ext_test",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            url: siteUrl,
            selection: publicationRow(publication),
          }),
        }),
      );
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({ error: busyMessage });
    },
  );

  it("still finishes the modal's search, finding nothing", async () => {
    await busyDiscovery[0][1]();
    const events = [];
    for await (const event of streamDiscoverFeeds("owner", siteUrl))
      events.push(event);
    expect(events).toEqual([{ feeds: [], complete: true }]);
  });
});

it("never leaves a second Feed for the site when the site's page fails to load", async () => {
  serveWebsite({ pageStatus: 503 });
  await addPublication().catch(() => undefined);
  expect(await feedsWithOriginKinds()).toHaveLength(1);
});

// Discovery completes and finds the RSS Feed, but the site does not declare
// the publication. The modal's search and the sync's import both combine such
// a pair by site; Add checks the Feeds on the site for the same articles.
it("attaches the publication to the reader's RSS Feed when the site does not declare it", async () => {
  serveWebsite({ declares: false });
  await addPublication();
  expect(await feedsWithOriginKinds()).toEqual([
    { id: 1, origins: ["rss", "atproto"] },
  ]);
});

describe("adding a publication discovery could not connect to an RSS Feed", () => {
  beforeEach(() => serveWebsite({ declares: false }));

  it("returns the Feed it joined, as when Add reuses a Feed", async () => {
    expect(await addPublication()).toMatchObject({
      createdCount: 0,
      feeds: [{ id: 1, name: "Example publication" }],
    });
  });

  it("creates the Atmosphere-only Feed when no Feed on the site shares its articles", async () => {
    listDocument("/another-post");
    await addPublication();
    expect(await feedsWithOriginKinds()).toEqual([
      { id: 1, origins: ["rss"] },
      { id: 2, origins: ["atproto"] },
    ]);
  });

  it("creates the Atmosphere-only Feed when its documents cannot be read", async () => {
    listDocuments.mockRejectedValue(new Error("PDS offline"));
    await addPublication();
    expect(await feedsWithOriginKinds()).toEqual([
      { id: 1, origins: ["rss"] },
      { id: 2, origins: ["atproto"] },
    ]);
  });
});
