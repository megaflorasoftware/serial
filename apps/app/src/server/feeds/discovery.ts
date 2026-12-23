import { discoverFeeds as discoverFeedsFromUrl } from "feedscout";
import { defaultPlatformOptions } from "feedscout/feeds";
import {
  bookwyrmHandler,
  discourseHandler,
  friendicaHandler,
  gitlabHandler,
  lemmyHandler,
  mastodonHandler,
  misskeyHandler,
  pixelfedHandler,
  pleromaHandler,
} from "feedscout/platform";

import { captureLimiter } from "~/server/bookmarks/limits";
import { captureException } from "~/server/logger";
import { readFeedHttp } from "~/server/rss/feedHttp";

export type DiscoveredFeed = {
  url: string;
  title?: string;
  format?: string;
};

// Self-hosted platforms run on any domain, so only their pages identify them.
const SELF_HOSTED_PLATFORM_HANDLERS = new Set([
  bookwyrmHandler,
  discourseHandler,
  friendicaHandler,
  gitlabHandler,
  lemmyHandler,
  mastodonHandler,
  misskeyHandler,
  pixelfedHandler,
  pleromaHandler,
]);

// These platforms identify themselves near the start of a page. Searching all
// of a long one takes far longer than reading it.
const PLATFORM_MARKUP_LENGTH = 128 * 1_024;

// Every other platform is recognized by URL alone.
const PLATFORM_HANDLERS = defaultPlatformOptions.handlers.map(
  (handler): typeof handler => ({
    ...handler,
    match: (url, context) =>
      SELF_HOSTED_PLATFORM_HANDLERS.has(handler)
        ? handler.match(url, {
            ...context,
            content: context?.content?.slice(0, PLATFORM_MARKUP_LENGTH),
          })
        : handler.match(url),
  }),
);

async function discoverYouTubeFeeds(url: string) {
  if (!url.includes("youtube.com/@") && !url.includes("youtube.com/channel/")) {
    return null;
  }

  try {
    const response = await readFeedHttp(url);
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

async function discoverPageFeeds(url: string) {
  // Given a URL, feedscout guesses at feed paths even when the page itself is
  // unreachable. Reading the page here ends discovery at the failed read.
  const page = await readFeedHttp(url);

  return discoverFeedsFromUrl(
    { url: page.url, content: page.text, headers: page.headers },
    {
      methods: {
        platform: { handlers: PLATFORM_HANDLERS },
        html: true,
        headers: true,
        // Guesses under site sections would fall past maxUris, so skip the
        // extra pass over the page that looks for them.
        guess: { sectionNames: [] },
      },
      concurrency: 2,
      maxUris: 8,
      fetchFn: async (targetUrl, options) => {
        const response = await readFeedHttp(targetUrl, {
          headers: options?.headers,
          method: options?.method === "HEAD" ? "HEAD" : "GET",
        });
        return {
          headers: response.headers,
          body: response.text,
          url: response.url,
          status: response.status,
        };
      },
    },
  );
}

async function discoverFeedsWithoutLimits(
  url: string,
): Promise<DiscoveredFeed[]> {
  const [youtubeResult, feedscoutResult] = await Promise.allSettled([
    discoverYouTubeFeeds(url),
    discoverPageFeeds(url),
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
    discoveredFeeds.push(
      ...feedscoutResult.value.filter((feed) => feed.isValid),
    );
  } else {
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

export async function discoverFeeds(
  userId: string,
  url: string,
): Promise<DiscoveredFeed[]> {
  const lease = captureLimiter.acquire(userId, "discovery");
  if (!lease.ok) return [];

  try {
    return await discoverFeedsWithoutLimits(url);
  } finally {
    lease.release();
  }
}
