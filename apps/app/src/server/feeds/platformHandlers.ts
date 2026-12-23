import {
  defaultHeadersOptions,
  defaultHtmlOptions,
  defaultPlatformOptions,
} from "feedscout/feeds";
import {
  discoverUrisFromHeaders,
  discoverUrisFromHtml,
} from "feedscout/methods";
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

type PlatformHandler = (typeof defaultPlatformOptions.handlers)[number];
type PlatformFeeds = Awaited<ReturnType<PlatformHandler["resolve"]>>;
type Page = { url: string; content?: string; headers?: Headers };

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

// Self-hosted platforms identify themselves near the start of a page, where it
// also declares its Feeds. Searching all of a long one takes far longer than
// reading it.
const PAGE_START_LENGTH = 128 * 1_024;

// Any anchor that mentions feeds counts as linking to one, such as a blogroll or
// a repository about RSS. More of these would crowd out the platform's Feeds.
const MAX_ANCHORS_FIRST = 2;

// Leaves half of discovery's lookups for the platform's Feeds.
const MAX_OTHER_LINKS_FIRST = 4;

const DECLARED_LINK_OPTIONS = {
  ...defaultHtmlOptions,
  anchorUris: [],
  anchorPathSegments: [],
  anchorLabels: [],
  anchorAttributes: [],
};

/** Feeds the page declares in its Link header or its first link elements. */
function declaredUris({ url, content = "", headers = new Headers() }: Page) {
  const headerUris = discoverUrisFromHeaders(headers, {
    ...defaultHeadersOptions,
    baseUrl: url,
  }).flatMap((uri) => URL.parse(uri, url)?.href ?? []);
  const htmlUris = discoverUrisFromHtml(content.slice(0, PAGE_START_LENGTH), {
    ...DECLARED_LINK_OPTIONS,
    baseUrl: url,
  });
  return [...headerUris, ...htmlUris];
}

/** Anything on the page that looks like a Feed, except the page itself. */
function linkedUris({ url, content = "" }: Page) {
  return discoverUrisFromHtml(content, {
    ...defaultHtmlOptions,
    baseUrl: url,
  }).filter((uri) => uri.split("#")[0] !== url);
}

function withoutScheme(uri: string) {
  return uri.replace(/^https?:/, "");
}

/**
 * feedscout tries a platform's Feeds before the ones a page links to, and some
 * platforms have enough to use up every lookup. It drops the repeats, and tries
 * the remaining links after the platform's Feeds.
 */
function withLinkedFeedsFirst(
  platformFeeds: PlatformFeeds,
  page: Page,
): PlatformFeeds {
  // A platform can list several addresses for a Feed, which stay together.
  const platformFeedsByUri = new Map(
    platformFeeds.flatMap((feed) =>
      feed && "uri" in feed
        ? [feed.uri].flat().map((uri) => [withoutScheme(uri), feed] as const)
        : [],
    ),
  );
  // Without Feeds of its own, a platform leaves the page to other handlers.
  if (platformFeedsByUri.size === 0) return platformFeeds;

  const platformFeedOf = (uri: string) =>
    platformFeedsByUri.get(withoutScheme(uri));
  const isOther = (uri: string) => !platformFeedOf(uri);
  const declared = new Set(declaredUris(page));
  const linked = linkedUris(page);
  const otherAnchors = linked.filter(
    (uri) => isOther(uri) && !declared.has(uri),
  );
  const others = [
    ...[...declared].filter(isOther),
    ...otherAnchors.slice(0, MAX_ANCHORS_FIRST),
  ].slice(0, MAX_OTHER_LINKS_FIRST);

  return [
    ...[...declared, ...linked].flatMap((uri) => platformFeedOf(uri) ?? []),
    ...others.map((uri) => ({ uri })),
    ...platformFeeds,
  ];
}

function matchesPlatform(
  handler: PlatformHandler,
  ...[url, context]: Parameters<PlatformHandler["match"]>
) {
  // Every other platform is recognized by URL alone.
  if (!SELF_HOSTED_PLATFORM_HANDLERS.has(handler)) return handler.match(url);
  return handler.match(url, {
    ...context,
    content: context?.content?.slice(0, PAGE_START_LENGTH),
  });
}

/** feedscout's platforms, limited to what is quick to recognize. */
export const PLATFORM_HANDLERS = defaultPlatformOptions.handlers.map(
  (handler): PlatformHandler => ({
    ...handler,
    match: (url, context) => matchesPlatform(handler, url, context),
    resolve: async (url, context) =>
      withLinkedFeedsFirst(await handler.resolve(url, context), {
        url,
        content: context?.content,
        headers: context?.headers,
      }),
  }),
);
