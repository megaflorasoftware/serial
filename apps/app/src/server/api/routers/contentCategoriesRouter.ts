import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { verifyFeedsOwnedByUser } from "./feed-router/utils";
import { protectedProcedure } from "~/server/orpc/base";
import { contentCategories, feedCategories } from "~/server/db/schema";
import {
  deduplicateByLastValue,
  MAX_BULK_MUTATION_ITEMS,
} from "~/lib/schemas/bulk";
import { tagNameSchema } from "~/lib/schemas/tag-name";
import {
  organizationInvalidationSummary,
  publishReconciliationInvalidation,
} from "~/server/reconciliation/invalidation";

const feedCategorizationSchema = z.object({
  feedId: z.number(),
  selected: z.boolean(),
});
export type FeedCategorization = Required<
  z.infer<typeof feedCategorizationSchema>
>;

const feedCategorizationsSchema = z
  .array(feedCategorizationSchema)
  .max(MAX_BULK_MUTATION_ITEMS)
  .transform((values) =>
    deduplicateByLastValue(values, (value) => value.feedId),
  )
  .optional();

export const create = protectedProcedure
  .input(
    z.object({
      name: tagNameSchema,
      feedCategorizations: feedCategorizationsSchema,
    }),
  )
  .handler(async ({ context, input }) => {
    const result = await context.db.transaction(async (tx) => {
      const feedIdsToCategorize =
        input.feedCategorizations
          ?.filter((categorization) => categorization.selected)
          .map((categorization) => categorization.feedId) ?? [];

      if (feedIdsToCategorize.length > 0) {
        const isOwned = await verifyFeedsOwnedByUser({
          feedIds: feedIdsToCategorize,
          userId: context.user.id,
          db: tx,
        });

        if (!isOwned) {
          throw new Error(
            "Unauthorized: One or more feeds do not belong to user",
          );
        }
      }

      const categories = await tx
        .insert(contentCategories)
        .values({
          userId: context.user.id,
          name: input.name,
        })
        .returning();
      const category = categories[0];

      if (!category) return null;

      if (feedIdsToCategorize.length > 0) {
        await tx.insert(feedCategories).values(
          feedIdsToCategorize.map((feedId) => ({
            categoryId: category.id,
            feedId,
          })),
        );
      }

      return category;
    });
    if (result) {
      await publishReconciliationInvalidation(
        context.user.id,
        organizationInvalidationSummary(),
      );
    }
    return result;
  });

export const getAll = protectedProcedure.handler(async ({ context }) => {
  const contentCategoriesList = await context.db
    .select()
    .from(contentCategories)
    .where(eq(contentCategories.userId, context.user.id))
    .orderBy(asc(contentCategories.name));

  return contentCategoriesList;
});

export const update = protectedProcedure
  .input(
    z.object({
      id: z.number(),
      name: tagNameSchema,
      feedCategorizations: feedCategorizationsSchema,
    }),
  )
  .handler(async ({ context, input }) => {
    await context.db.transaction(async (tx) => {
      const allFeedIds = input.feedCategorizations?.map((c) => c.feedId) ?? [];

      if (allFeedIds.length > 0) {
        const isOwned = await verifyFeedsOwnedByUser({
          feedIds: allFeedIds,
          userId: context.user.id,
          db: tx,
        });

        if (!isOwned) {
          throw new Error(
            "Unauthorized: One or more feeds do not belong to user",
          );
        }
      }

      const categories = await tx
        .update(contentCategories)
        .set({
          name: input.name,
        })
        .where(
          and(
            eq(contentCategories.userId, context.user.id),
            eq(contentCategories.id, input.id),
          ),
        )
        .returning();
      const category = categories[0];

      if (!input.feedCategorizations || !category) return;

      const feedIdsToCategorize = input.feedCategorizations
        .filter((categorization) => categorization.selected)
        .map((categorization) => categorization.feedId);

      const feedIdsToDecategorize = input.feedCategorizations
        .filter((categorization) => !categorization.selected)
        .map((categorization) => categorization.feedId);

      if (feedIdsToCategorize.length > 0) {
        await tx
          .insert(feedCategories)
          .values(
            feedIdsToCategorize.map((feedId) => ({
              categoryId: category.id,
              feedId,
            })),
          )
          .onConflictDoNothing();
      }

      if (feedIdsToDecategorize.length > 0) {
        await tx
          .delete(feedCategories)
          .where(
            and(
              inArray(feedCategories.feedId, feedIdsToDecategorize),
              eq(feedCategories.categoryId, input.id),
            ),
          );
      }
    });
    await publishReconciliationInvalidation(
      context.user.id,
      organizationInvalidationSummary(),
    );
  });

export const deleteCategory = protectedProcedure
  .input(z.object({ id: z.number() }))
  .handler(async ({ context, input }) => {
    // feedCategories and viewCategories are automatically deleted via cascade
    await context.db
      .delete(contentCategories)
      .where(
        and(
          eq(contentCategories.id, input.id),
          eq(contentCategories.userId, context.user.id),
        ),
      );
    await publishReconciliationInvalidation(
      context.user.id,
      organizationInvalidationSummary(),
    );
  });
