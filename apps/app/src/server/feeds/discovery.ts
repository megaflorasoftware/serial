import { JSDOM } from "jsdom";
import {
  classifyDiscoveryInput,
  collapseSyndicationAlternates,
  combinePublicationRows,
  combinesWithPublication,
  DISCOVERY_LIMIT,
  DISCOVERY_TOTAL_BUDGET_MS,
  httpUrl,
} from "@serial/feed-discovery";
import {
  STANDARD_SITE_LINK_REL,
  STANDARD_SITE_WELL_KNOWN_PATH,
} from "@serial/standard-site";
import { FEED_HTTP_MAX_BODY_BYTES } from "@serial/bookmark-capture";
import { FeedImportDeferredError, PublicationGoneError } from "./importErrors";
import { discoverRssFeeds } from "./discoverRss";
import {
  DISCOVERY_PRIMARY_REQUEST_MS,
  DISCOVERY_PUBLICATION_HINT_MS,
  withDiscoveryReadBudget,
} from "./discoveryBudgets";
import {
  publicationRow,
  resolvePublication,
  searchPublications,
} from "./publications";
import type {
  DiscoveredFeed,
  SyndicationCandidate,
} from "@serial/feed-discovery";
import type { ResolvedPublication } from "./publications";
import type { FeedGuessing } from "./discoverRss";
import { captureLimiter } from "~/server/bookmarks/limits";
import { captureException } from "~/server/logger";
import { readFeedHttp } from "~/server/rss/feedHttp";
import { pauseEnd, pauseLength } from "~/server/http/pacing";
import { createPinnedPool } from "~/server/http/publicHttp";

import { parseSyndicationFeed } from "~/server/rss/syndication";
import { workerPool } from "~/lib/workerPool";

export type { DiscoveredFeed } from "@serial/feed-discovery";

async function discoverYouTubeFeeds(url: string, read: typeof readFeedHttp) {
  if (!url.includes("youtube.com/@") && !url.includes("youtube.com/channel/")) {
    return null;
  }

  try {
    const response = await read(url);
    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `Failed to fetch YouTube channel page: ${response.status} ${response.statusText}`,
      );
    }
    const text = response.text;
    const rssFeedUrlMatches = text.matchAll(
      /<link rel="alternate" type="application\/rss\+xml" title="RSS" href="(https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=[^&]{24})">/gm,
    );
    const channelName = /<meta property="og:title" content="([^"]+)">/.exec(
      text,
    )?.[1];
    const feedUrls = Array.from(rssFeedUrlMatches).flatMap((match) =>
      match[1] ? [match[1]] : [],
    );

    return feedUrls.length > 0
      ? feedUrls.map((feedUrl) => ({
          url: feedUrl,
          title: channelName,
          format: "atom" as const,
        }))
      : null;
  } catch (error) {
    captureException(error, { context: "youtube-feed-discovery", url });
    return null;
  }
}

async function discoverFeedsWithoutLimits(
  url: string,
  read: typeof readFeedHttp,
  strict = false,
  onFeed?: (feed: DiscoveredFeed) => Promise<void>,
  guessing?: FeedGuessing,
): Promise<DiscoveredFeed[]> {
  const [youtubeResult, feedscoutResult] = await Promise.allSettled([
    discoverYouTubeFeeds(url, read),
    discoverRssFeeds(url, read, strict, onFeed, guessing),
  ]);
  const discoveredFeeds: DiscoveredFeed[] = [];

  if (youtubeResult.status === "fulfilled" && youtubeResult.value) {
    discoveredFeeds.push(...youtubeResult.value);
  } else if (youtubeResult.status === "rejected") {
    captureException(youtubeResult.reason, {
      context: "feed-discovery-youtube",
      url,
    });
  }

  if (feedscoutResult.status === "fulfilled") {
    if (strict) {
      const failedAdvertisedSource = feedscoutResult.value.find(
        (feed) =>
          !feed.isValid &&
          ((feed.method === "html" && feed.explicitlyAdvertised !== false) ||
            feed.method === "headers" ||
            (feed.method !== "guess" && feed.error !== undefined)),
      );
      if (failedAdvertisedSource && !failedAdvertisedSource.isValid)
        throw (
          failedAdvertisedSource.error ??
          new Error("Unable to read the advertised Feed")
        );
    }
    discoveredFeeds.push(
      ...feedscoutResult.value.filter((feed) => feed.isValid),
    );
  } else {
    if (strict) throw feedscoutResult.reason;
    captureException(feedscoutResult.reason, {
      context: "feed-discovery-feedscout",
      url,
    });
  }

  const seen = new Set<string>();
  return discoveredFeeds.filter((feed) => {
    if (seen.has(feed.url)) return false;
    seen.add(feed.url);
    return !(
      feed.url.includes("youtube.com") && !feed.url.includes("channel_id=")
    );
  });
}

/**
 * One discovery's reads, each made once, within its request budget. They share
 * one connection per hostname until `close`, which the discovery calls when it
 * ends.
 */
function requestReader(signal?: AbortSignal) {
  const requests = new Map<string, ReturnType<typeof readFeedHttp>>();
  const pool = createPinnedPool();
  const deadline = Date.now() + DISCOVERY_TOTAL_BUDGET_MS;
  const keyOf = (...[url, options]: Parameters<typeof readFeedHttp>) =>
    `${options?.method ?? "GET"}:${url}`;
  const read = ((url, options) => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = keyOf(url, options);
    const existing = requests.get(key);
    if (existing) return existing;
    if (requests.size >= 24 || Date.now() >= deadline)
      return Promise.reject(new Error("Discovery request budget reached"));
    const value = readFeedHttp(url, {
      ...options,
      signal,
      pool,
      // Any Feed the refresh path can ingest must also be discoverable.
      maxBodyBytes: FEED_HTTP_MAX_BODY_BYTES,
      totalDurationMs: Math.min(
        options?.totalDurationMs ?? DISCOVERY_PRIMARY_REQUEST_MS,
        DISCOVERY_PRIMARY_REQUEST_MS,
        deadline - Date.now(),
      ),
    });
    requests.set(key, value);
    return value;
  }) satisfies typeof readFeedHttp;
  /**
   * After discovery: a response discovery already read, or a fresh read
   * outside its budget, on a connection of its own, for anything it did not.
   */
  const reuse: typeof readFeedHttp = (url, options) =>
    requests.get(keyOf(url, options)) ?? readFeedHttp(url, options);
  return { read, reuse, close: pool.close };
}

type PublicationResolver = typeof resolvePublication;

async function websitePublications(
  url: string,
  read: typeof readFeedHttp,
  signal: AbortSignal,
  strict = false,
  onUpdate?: (rows: DiscoveredFeed[]) => void,
  deadline = Date.now() + DISCOVERY_TOTAL_BUDGET_MS,
  resolve: PublicationResolver = resolvePublication,
) {
  let target = new URL(url);
  const readHint =
    strict || onUpdate
      ? read
      : withDiscoveryReadBudget(read, DISCOVERY_PUBLICATION_HINT_MS);
  const responses = await Promise.allSettled([
    read(url),
    readHint(new URL(STANDARD_SITE_WELL_KNOWN_PATH, target.origin).toString()),
  ]);
  const uris = new Set<string>();
  const page = responses[0];
  if (page?.status === "fulfilled" && page.value.ok) {
    const finalTarget = new URL(page.value.url);
    if (finalTarget.origin !== target.origin) {
      const [redirectedWellKnown] = await Promise.allSettled([
        readHint(
          new URL(STANDARD_SITE_WELL_KNOWN_PATH, finalTarget.origin).toString(),
        ),
      ]);
      if (redirectedWellKnown) responses.push(redirectedWellKnown);
    }
    target = finalTarget;
  }
  if (
    page?.status === "fulfilled" &&
    page.value.ok &&
    !page.value.text.trimStart().startsWith("{")
  ) {
    const document = new JSDOM(page.value.text.slice(0, 512 * 1024), {
      url: page.value.url,
    });
    for (const link of document.window.document.querySelectorAll(
      "link[rel][href]",
    )) {
      if (
        link
          .getAttribute("rel")
          ?.split(/\s+/)
          .includes(STANDARD_SITE_LINK_REL.publication)
      ) {
        const href = link.getAttribute("href");
        if (href) uris.add(href);
      }
      if (uris.size >= 4) break;
    }
    document.window.close();
  }
  for (const wellKnown of responses.slice(1)) {
    if (strict && wellKnown.status === "rejected") throw wellKnown.reason;
    if (wellKnown.status === "fulfilled" && wellKnown.value.ok) {
      const uri = wellKnown.value.text.trim();
      if (uri.length <= 1024 && uri.startsWith("at://")) uris.add(uri);
    } else if (
      strict &&
      wellKnown.status === "fulfilled" &&
      wellKnown.value.status !== 404 &&
      wellKnown.value.status !== 410
    ) {
      throw new Error(
        `Publication discovery request failed: ${wellKnown.value.status}`,
      );
    }
  }
  const rows: DiscoveredFeed[] = [];
  for await (const result of workerPool(
    [...uris].slice(0, 4),
    2,
    async (uri) => {
      try {
        return await resolve(uri, signal, deadline);
      } catch (error) {
        if (strict) throw error;
        return null;
      }
    },
  )) {
    if (!result) continue;
    const site = new URL(result.siteUrl);
    if (
      site.origin === target.origin &&
      (target.pathname === "/" ||
        target.pathname === site.pathname ||
        target.pathname.startsWith(`${site.pathname.replace(/\/$/, "")}/`))
    ) {
      rows.push(publicationRow(result));
      onUpdate?.(rows);
    }
  }
  return rows;
}

async function discoverWebsite(
  url: string,
  read: typeof readFeedHttp,
  signal: AbortSignal,
  strict = false,
  onUpdate?: (rows: DiscoveredFeed[]) => void,
  deadline = Date.now() + DISCOVERY_TOTAL_BUDGET_MS,
  resolve: PublicationResolver = resolvePublication,
  guessing?: FeedGuessing,
) {
  const candidates = new Map<string, SyndicationCandidate>();
  let publications: DiscoveredFeed[] = [];
  const snapshot = () =>
    combinePublicationRows(
      collapseSyndicationAlternates([...candidates.values()], url),
      publications,
    );
  const addCandidate = async (row: DiscoveredFeed) => {
    if (signal.aborted) {
      if (strict) signal.throwIfAborted();
      return;
    }
    if (candidates.has(row.url)) return;
    try {
      const response = await read(row.url);
      if (!response.ok) {
        if (strict) throw new Error("Unable to read the RSS Feed");
        return;
      }
      const parsed = parseSyndicationFeed(response.text, row.url);
      candidates.set(row.url, {
        row: {
          ...row,
          title: parsed.title || row.title,
          format: parsed.format,
          siteUrl: parsed.siteUrl,
          imageUrl: parsed.imageUrl,
        },
        hasFullBody: parsed.hasFullBody,
        itemUrls: parsed.items.slice(0, 20).map((item) => item.url),
      });
    } catch (error) {
      if (strict) throw error;
      candidates.set(row.url, { row, hasFullBody: false, itemUrls: [] });
    }
    if (!signal.aborted) onUpdate?.(snapshot());
  };
  const [feeds] = await Promise.all([
    discoverFeedsWithoutLimits(
      url,
      read,
      strict,
      onUpdate ? addCandidate : undefined,
      guessing,
    ),
    websitePublications(
      url,
      read,
      signal,
      strict,
      onUpdate
        ? (rows) => {
            publications = rows;
            onUpdate(snapshot());
          }
        : undefined,
      deadline,
      resolve,
    ).then((rows) => {
      publications = rows;
    }),
  ]);
  for await (const result of workerPool(feeds.slice(0, 8), 2, addCandidate)) {
    void result;
  }
  if (strict) signal.throwIfAborted();
  return snapshot();
}

type DiscoveryUpdate = (rows: DiscoveredFeed[]) => void;

/**
 * A discovery the limits turned away before it read anything: the user's
 * slots or the server's were all taken, or the user had used up their
 * allowance. It is worth another try in a moment.
 */
export class DiscoveryBusyError extends Error {
  constructor() {
    super("Serial is busy checking other feeds. Try again in a moment.");
  }
}

/** A search the limits turned away finds nothing. */
function nothingWhileBusy(error: unknown): DiscoveredFeed[] {
  if (error instanceof DiscoveryBusyError) return [];
  throw error;
}

async function runDiscovery(
  userId: string,
  query: string,
  onUpdate?: DiscoveryUpdate,
  callerSignal?: AbortSignal,
): Promise<DiscoveredFeed[]> {
  const input = classifyDiscoveryInput(query);
  if (!input || callerSignal?.aborted) return [];
  const lease = captureLimiter.acquire(userId, "discovery");
  if (!lease.ok) throw new DiscoveryBusyError();
  const deadline = Date.now() + DISCOVERY_TOTAL_BUDGET_MS;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    DISCOVERY_TOTAL_BUDGET_MS,
  );
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, controller.signal])
    : controller.signal;
  const { read, close } = requestReader(signal);
  let latest: DiscoveredFeed[] = [];
  let wakeOnAbort: () => void = () => {};
  const aborted = new Promise<void>((resolve) => {
    wakeOnAbort = resolve;
  });
  signal.addEventListener("abort", wakeOnAbort, { once: true });
  const websiteRows = new Map<string, DiscoveredFeed[]>();
  const websites = new Map<string, Promise<DiscoveredFeed[]>>();
  let actors: DiscoveredFeed[] = [];
  const publish = () => {
    if (signal.aborted) return;
    const enriched = new Map<string, DiscoveredFeed>();
    for (const site of new Set(actors.map((actor) => actor.siteUrl!))) {
      const rows = combinePublicationRows(
        websiteRows.get(site) ?? [],
        actors.filter((actor) => actor.siteUrl === site),
      );
      for (const row of rows) {
        const uri = row.origins?.find(
          (origin) => origin.kind === "atproto",
        )?.locator;
        if (uri) enriched.set(uri, row);
      }
    }
    latest = combinePublicationRows(
      websiteRows.get(input.websiteUrl ?? "") ?? [],
      actors.map((actor) => enriched.get(actor.origins![0]!.locator) ?? actor),
    )
      .filter((row) => httpUrl(row.url))
      .slice(0, DISCOVERY_LIMIT);
    onUpdate?.(latest);
  };
  const website = (url: string) => {
    const existing = websites.get(url);
    if (existing) return existing;
    if (signal.aborted) return Promise.resolve([]);
    const update = (rows: DiscoveredFeed[]) => {
      if (signal.aborted) return;
      websiteRows.set(url, rows);
      publish();
    };
    const pending = discoverWebsite(
      url,
      read,
      signal,
      false,
      onUpdate ? update : undefined,
      deadline,
    )
      .then((rows) => {
        update(rows);
        return rows;
      })
      .catch(() => websiteRows.get(url) ?? []);
    websites.set(url, pending);
    return pending;
  };
  const work = async () => {
    if (input.publicationUri) {
      const publication = await resolvePublication(
        input.publicationUri,
        signal,
        deadline,
      );
      if (!publication || signal.aborted) return;
      actors = [publicationRow(publication)];
      publish();
      await website(publication.siteUrl);
    } else {
      await Promise.allSettled([
        input.websiteUrl ? website(input.websiteUrl) : Promise.resolve([]),
        (async () => {
          if (!input.actorQuery) return;
          const publications = await searchPublications(
            input.actorQuery,
            signal,
          );
          if (signal.aborted) return;
          actors = publications.slice(0, DISCOVERY_LIMIT).map(publicationRow);
          publish();
          const sites = [...new Set(actors.map((row) => row.siteUrl!))];
          for await (const result of workerPool(sites, 2, website)) {
            void result;
          }
        })(),
      ]);
    }
    publish();
  };
  try {
    await Promise.race([work(), aborted]);
    return latest;
  } catch (error) {
    if (!signal.aborted)
      captureException(error, { context: "publication-discovery" });
    return latest;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", wakeOnAbort);
    controller.abort();
    close();
    lease.release();
  }
}

/** Completed-array consumers retain the short interactive probing budgets. */
export function discoverFeeds(userId: string, query: string) {
  return runDiscovery(userId, query).catch(nothingWhileBusy);
}

/**
 * Add's discovery, on the same budgets. One the limits turn away throws
 * `DiscoveryBusyError` instead of finding nothing, which would leave Add
 * creating a Feed the reader may already have.
 */
export function discoverFeedsForAdd(userId: string, query: string) {
  return runDiscovery(userId, query);
}

/** Finite request-scoped SSE; coalesce snapshots for slow consumers. */
export async function* streamDiscoverFeeds(
  userId: string,
  query: string,
  callerSignal?: AbortSignal,
) {
  const controller = new AbortController();
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, controller.signal])
    : controller.signal;
  let latest: DiscoveredFeed[] = [];
  let changed = false;
  let done = false;
  let wake: (() => void) | undefined;
  let serialized = "";
  const pending = runDiscovery(
    userId,
    query,
    (rows) => {
      const next = JSON.stringify(rows);
      if (serialized === next) return;
      serialized = next;
      latest = rows;
      changed = true;
      wake?.();
    },
    signal,
  )
    .catch(nothingWhileBusy)
    .then((rows) => {
      latest = rows;
      done = true;
      wake?.();
    });
  try {
    while (!done) {
      if (changed) {
        changed = false;
        yield { feeds: latest, complete: false };
      }
      if (!done && !changed)
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
    }
    if (!signal.aborted) yield { feeds: latest, complete: true };
  } finally {
    controller.abort();
    await pending;
  }
}

/** Explicit revalidation must distinguish an unavailable site from an empty discovery. */
export async function discoverFeedOriginsForRevalidation(url: string) {
  const { read, close } = requestReader();
  try {
    const deadline = Date.now() + DISCOVERY_TOTAL_BUDGET_MS;
    const signal = AbortSignal.timeout(DISCOVERY_TOTAL_BUDGET_MS);
    const response = await read(url, undefined);
    if (!response.ok) throw new Error("Unable to read the Feed website");
    return await discoverWebsite(url, read, signal, true, undefined, deadline);
  } finally {
    close();
  }
}

/**
 * Imports require completed discovery; an unavailable source is never evidence
 * of absence. A site that answers 410 is reported as gone, apart from
 * discovery that could not finish and is worth another attempt.
 *
 * An import is background work: it waits for one of the user's background
 * discovery slots, until `signal` gives up the wait. `publication` is one the
 * caller already read, which discovery uses instead of reading its record
 * again. Besides the rows it hands back a reader that answers from the
 * responses discovery holds, so the caller reads none of them twice.
 *
 * It stops guessing feed addresses once an advertised Feed the publication
 * combines with validates, unless the user already has an RSS Feed on that
 * site, which only a guessed address may match. A guess that fails leaves discovery
 * complete.
 */
export async function discoverFeedOriginsForImport(
  userId: string,
  url: string,
  importing: {
    publication?: ResolvedPublication;
    hasFeedOnSite?: boolean;
    signal?: AbortSignal;
  } = {},
) {
  const { publication } = importing;
  const lease = await captureLimiter.acquireInBackground(
    userId,
    "discovery",
    importing.signal,
  );
  if (!lease.ok)
    throw new FeedImportDeferredError(
      undefined,
      new Date(Date.now() + 600_000),
    );
  const { read: request, reuse, close } = requestReader();
  try {
    const resolve: PublicationResolver = (uri, ...rest) =>
      uri === publication?.uri
        ? Promise.resolve(publication)
        : resolvePublication(uri, ...rest);
    let incomplete: FeedImportDeferredError | undefined;
    /** Leaves discovery incomplete until `time`, or later if a failure asked. */
    const deferUntil = (time: number) => {
      incomplete = new FeedImportDeferredError(
        undefined,
        new Date(Math.max(time, incomplete?.retryAt.getTime() ?? 0)),
      );
    };
    const read: typeof readFeedHttp = async (target, options) => {
      try {
        const response = await request(target, options);
        // Missing optional endpoints are normal. Other HTTP failures leave discovery incomplete.
        if (
          !response.ok &&
          response.status !== 404 &&
          response.status !== 410
        ) {
          const wait = pauseLength(response.headers.get("retry-after"));
          deferUntil(Date.now() + Math.max(60_000, wait));
        }
        return response;
      } catch (error) {
        deferUntil(pauseEnd(error)?.getTime() ?? Date.now() + 60_000);
        throw error;
      }
    };
    const deadline = Date.now() + DISCOVERY_TOTAL_BUDGET_MS;
    const signal = AbortSignal.timeout(DISCOVERY_TOTAL_BUDGET_MS);
    const page = await read(url);
    // Only 410 says the site is gone for good. A 404 can be a bad deploy or a
    // parked host, so it waits with every outage and refusal.
    if (page.status === 410)
      throw new PublicationGoneError("The publication's website is gone");
    if (!page.ok) throw incomplete ?? new FeedImportDeferredError();
    const guessing: FeedGuessing = {
      // Guesses bypass the completeness check above.
      read: request,
      suffices:
        publication && !importing.hasFeedOnSite
          ? (feed) => combinesWithPublication(feed, publication.siteUrl)
          : undefined,
    };
    const rows = await discoverWebsite(
      url,
      read,
      signal,
      true,
      undefined,
      deadline,
      resolve,
      guessing,
    ).catch((error: unknown) => {
      throw incomplete ?? error;
    });
    if (incomplete || signal.aborted)
      throw incomplete ?? new FeedImportDeferredError();
    return { rows, read: reuse };
  } catch (error) {
    if (
      error instanceof FeedImportDeferredError ||
      error instanceof PublicationGoneError
    )
      throw error;
    throw new FeedImportDeferredError(undefined, pauseEnd(error));
  } finally {
    close();
    lease.release();
  }
}
