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

// These platforms identify themselves near the start of a page. Searching all
// of a long one takes far longer than reading it.
const PLATFORM_MARKUP_LENGTH = 128 * 1_024;

// Any link that mentions feeds counts as linked, such as a blogroll or a
// repository about RSS. More of these would crowd out the platform's Feeds.
const MAX_OTHER_LINKS_FIRST = 2;

function linkedUris({ url, content, headers }: Page) {
  const headerUris = headers
    ? discoverUrisFromHeaders(headers, {
        ...defaultHeadersOptions,
        baseUrl: url,
      }).flatMap((uri) => URL.parse(uri, url)?.href ?? [])
    : [];
  const htmlUris = content
    ? discoverUrisFromHtml(content, { ...defaultHtmlOptions, baseUrl: url })
    : [];
  return [...new Set([...headerUris, ...htmlUris])].filter(
    (uri) => uri.split("#")[0] !== url,
  );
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
  const platformUris = new Set(
    platformFeeds.flatMap((feed) => (feed && "uri" in feed ? feed.uri : [])),
  );
  // Without Feeds of its own, a platform leaves the page to other handlers.
  if (platformUris.size === 0) return platformFeeds;

  let otherLinks = 0;
  const first = linkedUris(page).filter(
    (uri) => platformUris.has(uri) || ++otherLinks <= MAX_OTHER_LINKS_FIRST,
  );
  return [...first.map((uri) => ({ uri })), ...platformFeeds];
}

function matchesPlatform(
  handler: PlatformHandler,
  ...[url, context]: Parameters<PlatformHandler["match"]>
) {
  // Every other platform is recognized by URL alone.
  if (!SELF_HOSTED_PLATFORM_HANDLERS.has(handler)) return handler.match(url);
  return handler.match(url, {
    ...context,
    content: context?.content?.slice(0, PLATFORM_MARKUP_LENGTH),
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
