import { resolveFeedSelection } from "./resolveSelection";
import { FeedImportSkippedError } from "./importErrors";
import { commitFeedImport, prepareFeedImport } from "./imports";
import { readOriginEvidence } from "./revalidationEvidence";
import type { PreparedFeedImport } from "./imports";
import type { FeedDatabase } from "./origins";
import type { db as defaultDatabase } from "~/server/db";
import type { DiscoveredFeed } from "@serial/feed-discovery";
import type { NewFeedDetails } from "~/server/rss/types";
import {
  verifyContentCategoriesOwnedByUser,
  verifyViewsOwnedByUser,
} from "~/server/api/routers/feed-router/utils";
import { feedCategories, feedsSchema, viewFeeds } from "~/server/db/schema";
import { parseArrayOfSchema } from "~/lib/schemas/utils";
import { createOrReuseFeed } from "~/server/feeds/origins";
import { getFeedsActivationBudget } from "~/server/subscriptions/helpers";
import {
  atmosphereFeedIds,
  requestSyncForFeedChange,
} from "~/server/publication-sync/requests";
import { wakeRequestedSync } from "~/server/publication-sync/wake";

/** A source the check cannot read shares no articles, so it verifies nothing. */
const readEvidenceOrNone: typeof readOriginEvidence = (origin, includeItems) =>
  readOriginEvidence(origin, includeItems).catch(() => ({
    origin,
    itemUrls: new Set<string>(),
  }));

/**
 * A publication Add found no RSS Feed for, because discovery ran out of time,
 * could not read the site or found no declaration there, may still be one the
 * reader follows by RSS. The import's check against their Feeds on the same
 * site finds the one whose articles overlap, for the publication to join.
 * Without exactly one, Add creates the Atmosphere-only Feed as it always has.
 */
async function prepareSameSiteJoin(
  database: FeedDatabase,
  userId: string,
  details: NewFeedDetails,
): Promise<PreparedFeedImport | undefined> {
  if (details.origins.some((origin) => origin.kind !== "atproto"))
    return undefined;
  try {
    const prepared = await prepareFeedImport(database, userId, details, {
      readOriginEvidence: readEvidenceOrNone,
    });
    return prepared.target && prepared;
  } catch (error) {
    if (error instanceof FeedImportSkippedError) return undefined;
    throw error;
  }
}

/**
 * Joins the Feed the same-site check found, checked again under the write
 * lock as an import's is, or adds the Feed as Add always has.
 */
function addFeed(
  transaction: FeedDatabase,
  input: {
    userId: string;
    details: NewFeedDetails;
    sameSiteJoin?: PreparedFeedImport;
    isActive: boolean;
  },
) {
  return input.sameSiteJoin
    ? commitFeedImport(
        transaction,
        input.userId,
        input.sameSiteJoin,
        input.isActive,
      )
    : createOrReuseFeed(transaction, input);
}

export async function createFeedsForUser(input: {
  database: typeof defaultDatabase;
  userId: string;
  url: string;
  selection?: DiscoveredFeed;
  categoryIds: number[];
  viewIds?: number[];
  returnExisting?: boolean;
}) {
  const newFeedDetails = await resolveFeedSelection(
    input.userId,
    input.url,
    input.selection,
  );
  if (!newFeedDetails.length) throw new Error("Unsupported feed URL");
  // The same-site check reads sources, so it finishes before the write transaction begins.
  const sameSiteJoins = await Promise.all(
    newFeedDetails.map((details) =>
      prepareSameSiteJoin(input.database, input.userId, details),
    ),
  );

  // Read after the same-site check's source reads, so the budget describes the
  // account just before the write rather than seconds earlier.
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await
  const { remainingSlots, maxActiveFeeds } = await getFeedsActivationBudget(
    input.database,
    input.userId,
  );
  let syncRequested = false;
  const results = await input.database.transaction(async (transaction) => {
    const [categoriesOwned, viewsOwned] = await Promise.all([
      verifyContentCategoriesOwnedByUser({
        categoryIds: input.categoryIds,
        userId: input.userId,
        db: transaction,
      }),
      verifyViewsOwnedByUser({
        viewIds: input.viewIds ?? [],
        userId: input.userId,
        db: transaction,
      }),
    ]);
    if (!categoriesOwned) {
      throw new Error(
        "Unauthorized: One or more categories do not belong to user",
      );
    }
    if (!viewsOwned) {
      throw new Error("Unauthorized: One or more views do not belong to user");
    }

    let newFeedCount = 0;
    const results = [];
    const changedFeeds = [];
    for (const [index, newFeed] of newFeedDetails.entries()) {
      // Each lookup must see earlier inserts, and reused Feeds must not consume slots.
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      const result = await addFeed(transaction, {
        userId: input.userId,
        details: newFeed,
        sameSiteJoin: sameSiteJoins[index],
        isActive: newFeedCount < remainingSlots,
      });
      if (result.created || result.attached) changedFeeds.push(result.feed);
      if (!result.created) {
        results.push(
          result.attached || input.returnExisting
            ? result
            : { error: "Feed already exists" },
        );
        continue;
      }
      const insertedFeed = result.feed;
      if (input.categoryIds.length > 0) {
        await transaction.insert(feedCategories).values(
          input.categoryIds.map((categoryId) => ({
            feedId: Number(insertedFeed.id),
            categoryId,
          })),
        );
      }
      if (input.viewIds?.length) {
        await transaction.insert(viewFeeds).values(
          input.viewIds.map((viewId) => ({
            viewId,
            feedId: Number(insertedFeed.id),
          })),
        );
      }
      newFeedCount++;
      results.push({ feed: insertedFeed, created: true as const });
    }
    syncRequested = await requestSyncForFeedChange(
      transaction,
      input.userId,
      atmosphereFeedIds(changedFeeds),
    );
    return results;
  });
  wakeRequestedSync(input.database, syncRequested);

  const errors = results.filter(
    (result): result is { error: string } => "error" in result,
  );
  if (errors.length === newFeedDetails.length) {
    throw new Error(errors[0]?.error ?? "Failed to create feed");
  }
  const returnedFeeds = results.flatMap((result) =>
    "feed" in result ? [result.feed] : [],
  );
  const createdCount = results.filter(
    (result) => "created" in result && result.created,
  ).length;
  return {
    feeds: parseArrayOfSchema(returnedFeeds, feedsSchema),
    createdCount,
    deactivatedCount: Math.max(0, createdCount - remainingSlots),
    maxActiveFeeds,
  };
}
