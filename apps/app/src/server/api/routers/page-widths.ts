import type { PageWidthKind } from "~/lib/constants/page-widths";
import type { DatabaseUserConfig } from "~/server/db/schema";

/** The `serial_user_config` column that holds each Page Width step. */
export const PAGE_WIDTH_COLUMNS = {
  article: "articlePageWidth",
  video: "videoPageWidth",
  verticalVideo: "verticalVideoPageWidth",
} as const satisfies Record<PageWidthKind, keyof DatabaseUserConfig>;
