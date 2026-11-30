import {
  buildConditionalHeaders,
  parseHttpHeaders,
} from "../calculateNextFetch";
import { newRssFeedDetails } from "../types";
import { readFeedHttp } from "../feedHttp";
import { boundFeedItems } from "../feedBounds";
import { FeedParseError, parseSyndicationFeed } from "../syndication";
import { readLegacyInputs } from "../legacyItemHash";
import type {
  ConditionalHeaders,
  FeedFetchMetadata,
  FeedFetchResult,
  FetchableOrigin,
  LegacyItemInputs,
  NewFeedDetails,
} from "../types";
import { captureException, logError, logWarning } from "~/server/logger";

/** A site serving something that is not a feed: one line, and nothing for Sentry. */
export function logFeedParseFailure(url: string, error: FeedParseError) {
  logWarning(`[feed-parse] ${url}: ${error.message}`);
}

export async function getWebsiteFeedIfMatches(
  text: string,
  url: string,
): Promise<NewFeedDetails | null> {
  const data = parseSyndicationFeed(text, url);
  if (!data.title) return null;
  return newRssFeedDetails({
    url,
    platform: "website",
    name: data.title,
    imageUrl: data.imageUrl,
    siteUrl: data.siteUrl,
    description: data.description,
  });
}

/**
 * Reads the document the previous way for a Feed served another reader's
 * parsed feed, which keeps no document: the Feed fetches it. A document that
 * cannot be fetched or read gives no reading, and its legacy items wait for a
 * fetch that can read it.
 */
export async function fetchLegacyInputs(
  locator: string,
): Promise<Map<string, LegacyItemInputs> | null> {
  try {
    const response = await readFeedHttp(locator);
    if (!response.ok) return null;
    return await readLegacyInputs(
      response.text,
      parseSyndicationFeed(response.text, locator).items,
    );
  } catch {
    return null;
  }
}

export async function fetchWebsiteFeedData(
  { origin, feed }: FetchableOrigin,
  cached?: ConditionalHeaders,
): Promise<FeedFetchResult | null> {
  try {
    const feedResponse = await readFeedHttp(origin.locator, {
      headers: cached ? buildConditionalHeaders(cached) : undefined,
    });

    if (feedResponse.status === 304) {
      return {
        notModified: true,
        fetchMetadata: parseHttpHeaders(feedResponse),
      };
    }

    if (!feedResponse.ok) {
      throw new Error(
        `Failed to fetch website feed: ${feedResponse.status} ${feedResponse.statusText}`,
      );
    }
    const data = parseSyndicationFeed(feedResponse.text, origin.locator);
    const fetchMetadata: FeedFetchMetadata = {
      ...parseHttpHeaders(feedResponse),
      ...data.fetchMetadata,
    };

    return {
      id: feed.id,
      title: data.title,
      imageUrl: data.imageUrl,
      description: data.description,
      url: data.siteUrl ?? new URL(origin.locator).origin,
      items: boundFeedItems(data.items),
      fetchMetadata,
      legacyReading: () => readLegacyInputs(feedResponse.text, data.items),
    };
  } catch (e) {
    if (e instanceof FeedParseError) {
      logFeedParseFailure(origin.locator, e);
      return null;
    }
    captureException(e, {
      context: "website-feed-fetch",
      feedId: feed.id,
      url: origin.locator,
    });
    logError("Error fetching website feed data for URL =", origin.locator);
    logError(e);
    return null;
  }
}
