import { sql } from "drizzle-orm";
import { z } from "zod";

import { parseHSL, serializeHSL } from "./hsl";
import { PAGE_WIDTH_COLUMNS } from "./page-widths";
import type { ThemeMode } from "~/lib/constants/theme-colors";
import { ARTICLE_FONT_FAMILIES } from "~/lib/constants/article-fonts";
import { isPageWidthStep, PAGE_WIDTH_KINDS } from "~/lib/constants/page-widths";
import {
  THEME_HUE_RANGE,
  THEME_LIGHTNESS_RANGES,
  THEME_MODES,
  THEME_SATURATION_RANGE,
} from "~/lib/constants/theme-colors";
import { userConfig } from "~/server/db/schema";
import { protectedProcedure, publicProcedure } from "~/server/orpc/base";

export type UserConfigValues = {
  lightHSL: number[] | undefined;
  darkHSL: number[] | undefined;
  articleFontSize: number | undefined;
  articleFontFamily: string | undefined;
};

export const setThemeHSL = protectedProcedure
  .input(
    z.object({
      theme: z.enum(THEME_MODES),
      hsl: z.tuple([z.number(), z.number(), z.number()]),
    }),
  )
  .handler(async ({ context, input }) => {
    let key: keyof typeof userConfig = "lightHSL";
    if (input.theme === "dark") {
      key = "darkHSL";
    }

    const formattedHSL = serializeHSL(input.hsl);

    await context.db
      .insert(userConfig)
      .values({
        userId: context.user.id,
        [key]: formattedHSL,
      })
      .onConflictDoUpdate({
        target: userConfig.userId,
        set: {
          [key]: formattedHSL,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        },
      });
  });

export const setArticleFont = protectedProcedure
  .input(
    z.object({
      fontSize: z.number().min(12).max(24).optional(),
      fontFamily: z.enum(ARTICLE_FONT_FAMILIES).optional(),
    }),
  )
  .handler(async ({ context, input }) => {
    const set: Record<string, unknown> = {
      updatedAt: sql`CURRENT_TIMESTAMP`,
    };
    if (input.fontSize !== undefined) set.articleFontSize = input.fontSize;
    if (input.fontFamily !== undefined)
      set.articleFontFamily = input.fontFamily;

    await context.db
      .insert(userConfig)
      .values({
        userId: context.user.id,
        ...set,
      })
      .onConflictDoUpdate({
        target: userConfig.userId,
        set,
      });
  });

export const setPageWidth = protectedProcedure
  .input(
    z
      .object({
        kind: z.enum(PAGE_WIDTH_KINDS),
        step: z.number().int(),
      })
      .refine(({ kind, step }) => isPageWidthStep(kind, step), {
        message: "Page width step out of range",
        path: ["step"],
      }),
  )
  .handler(async ({ context, input }) => {
    const set = {
      [PAGE_WIDTH_COLUMNS[input.kind]]: input.step,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    };

    await context.db
      .insert(userConfig)
      .values({ userId: context.user.id, ...set })
      .onConflictDoUpdate({ target: userConfig.userId, set });
  });

export const getConfig = publicProcedure.handler(
  async ({ context }): Promise<UserConfigValues> => {
    if (!context.user?.id) {
      return {
        lightHSL: undefined,
        darkHSL: undefined,
        articleFontSize: undefined,
        articleFontFamily: undefined,
      };
    }

    const config = await context.db.query.userConfig.findFirst({
      where: sql`user_id = ${context.user.id}`,
    });

    return {
      lightHSL: parseHSL(config?.lightHSL),
      darkHSL: parseHSL(config?.darkHSL),
      articleFontSize: config?.articleFontSize ?? undefined,
      articleFontFamily: config?.articleFontFamily ?? undefined,
    };
  },
);

const within = ([min, max]: readonly [number, number]) =>
  z.number().min(min).max(max);

const themeColor = (mode: ThemeMode) =>
  z.tuple([
    within(THEME_HUE_RANGE),
    within(THEME_SATURATION_RANGE),
    within(THEME_LIGHTNESS_RANGES[mode]),
  ]);

export const setThemePair = protectedProcedure
  .input(z.object({ light: themeColor("light"), dark: themeColor("dark") }))
  .handler(async ({ context, input }) => {
    const colors = {
      lightHSL: serializeHSL(input.light),
      darkHSL: serializeHSL(input.dark),
    };
    await context.db
      .insert(userConfig)
      .values({ userId: context.user.id, ...colors })
      .onConflictDoUpdate({
        target: userConfig.userId,
        set: { ...colors, updatedAt: sql`CURRENT_TIMESTAMP` },
      });
  });
