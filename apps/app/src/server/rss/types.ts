import { z } from "zod";
import type {
  DatabaseFeed,
  feedOriginRss,
  feedOrigins,
  feeds,
  HydratedFeedOrigin,
} from "~/server/db/schema";
import type { ContentPlatform } from "~/lib/content/descriptor";
import { FEED_ORIGIN_KIND } from "~/server/db/schema";

/** Origin values a parser can supply when a Feed is created. */
export type NewFeedOriginDetails = Omit<
  typeof feedOrigins.$inferInsert,
  "id" | "feedId" | "userId" | "createdAt" | "updatedAt"
> &
  // A new origin has ingested nothing, so it never arrives with a digest.
  Omit<typeof feedOriginRss.$inferInsert, "originId" | "itemsDigest">;

/** Feed values plus the origins it starts with, as produced by feed detection. */
export type NewFeedDetails = Omit<
  typeof feeds.$inferInsert,
  "id" | "createdAt" | "updatedAt" | "userId"
> & {
  platform: ContentPlatform;
  origins: NewFeedOriginDetails[];
};

/** Build the Feed plus single-RSS-origin shape parsers return on detection. */
export function newRssFeedDetails(input: {
  url: string;
  platform: ContentPlatform;
  name: string;
  imageUrl?: string;
  siteUrl?: string;
  description?: string;
}): NewFeedDetails {
  return {
    name: input.name,
    imageUrl: input.imageUrl,
    platform: input.platform,
    siteUrl: input.siteUrl ?? null,
    origins: [
      {
        kind: FEED_ORIGIN_KIND.RSS,
        locator: input.url,
        sourceName: input.name,
        sourceImageUrl: input.imageUrl ?? null,
        sourceDescription: input.description ?? null,
      },
    ],
  };
}

/** One origin paired with the Feed it belongs to: the unit the fetch pipeline works on. */
export type FetchableOrigin = {
  origin: HydratedFeedOrigin;
  feed: DatabaseFeed;
};

/**
 * What the website parser before Feed origins read for an item, where it
 * differs from the current reading. See `legacyItemHash.ts`.
 */
export type LegacyItemInputs = {
  title: string;
  author: string;
  publishedDate: string;
  /** Taken from the feed. Absent when the previous ingest looked the page image up instead. */
  thumbnail?: string;
  /** The previous body: the current content between two affixes, or the whole text. */
  content: { lead: string; trail: string } | { text: string };
};

/**
 * What the previous website parser read for each item, by item id. It reads
 * the whole document again, so an ingest asks for it only when the feed
 * states an item stored before observations existed. Null when the document
 * cannot be read again.
 */
export type LegacyReading = () => Promise<Map<string, LegacyItemInputs> | null>;

export type RSSContent = {
  id: string;
  // type: ContentType;
  // platform: RSSPlatform;
  // category: ContentCategory;
  title: string;
  subtitle?: string;
  publishedDate: string;
  updatedDate?: string;
  author: string;
  url: string;
  thumbnail?: string;
  mediaThumbnail?: string;
  firstImageUrl?: string;
  tags?: string[];
  content?: string;
  contentSnippet?: string;
  source?: {
    title?: string;
    description?: string;
    link?: string;
    feedUrl?: string;
    image?: {
      link?: string;
      url?: string;
      title?: string;
      width?: string;
      height?: string;
    };
  };
};

export type RSSFeed = {
  id: number;
  url: string;
  title: string;
  imageUrl?: string;
  description?: string;
  items: RSSContent[];
};

export type FeedFetchMetadata = {
  // HTTP headers
  etag?: string;
  lastModified?: string;
  cacheControlMaxAge?: number; // seconds
  expires?: Date;

  // RSS 2.0 elements
  ttl?: number; // minutes

  // Syndication module (sy:)
  updatePeriod?: "hourly" | "daily" | "weekly" | "monthly" | "yearly";
  updateFrequency?: number;
};

export type RSSFeedWithMetadata = RSSFeed & {
  fetchMetadata: FeedFetchMetadata;
  /** Reads the fetched document the previous way. Never cached. */
  legacyReading?: LegacyReading;
};

export type NotModifiedResult = {
  notModified: true;
  fetchMetadata: FeedFetchMetadata;
};

export type FeedFetchResult = RSSFeedWithMetadata | NotModifiedResult;

export type ConditionalHeaders = {
  etag?: string | null;
  lastModifiedHeader?: string | null;
};

/**
 * Base schema for RSS feed-level metadata fields.
 * All parser schemas should extend this to capture caching hints.
 */
const trimmedUpdatePeriod = z.preprocess(
  (val) => (typeof val === "string" ? val.trim() : val),
  z.enum(["hourly", "daily", "weekly", "monthly", "yearly"]),
);

export const baseFeedSchema = z.object({
  ttl: z.string().optional(),
  "sy:updatePeriod": trimmedUpdatePeriod.optional(),
  "sy:updateFrequency": z.string().optional(),
});

/**
 * Custom fields configuration for rss-parser to capture feed-level metadata.
 * Use this in parser configuration: customFields: { feed: BASE_FEED_CUSTOM_FIELDS, ... }
 */
export const BASE_FEED_CUSTOM_FIELDS = [
  "ttl",
  "sy:updatePeriod",
  "sy:updateFrequency",
] as const;

/**
 * Extract RSS metadata fields from parsed feed data into FeedFetchMetadata format.
 */
export function extractRssMetadata(
  data: z.infer<typeof baseFeedSchema>,
): Partial<FeedFetchMetadata> {
  const metadata: Partial<FeedFetchMetadata> = {};

  if (data.ttl) {
    const ttlNum = parseInt(data.ttl, 10);
    if (!isNaN(ttlNum)) {
      metadata.ttl = ttlNum;
    }
  }

  if (data["sy:updatePeriod"]) {
    metadata.updatePeriod = data["sy:updatePeriod"];
  }

  if (data["sy:updateFrequency"]) {
    const freq = parseInt(data["sy:updateFrequency"], 10);
    if (!isNaN(freq)) {
      metadata.updateFrequency = freq;
    }
  }

  return metadata;
}
