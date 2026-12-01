import type { PageWidthKind } from "~/lib/constants/page-widths";
import type { DatabaseUserConfig } from "~/server/db/schema";
import { PAGE_WIDTH_KINDS } from "~/lib/constants/page-widths";

/** The `serial_user_config` column that holds each Page Width step. */
export const PAGE_WIDTH_COLUMNS = {
  article: "articlePageWidth",
  video: "videoPageWidth",
  verticalVideo: "verticalVideoPageWidth",
} as const satisfies Record<PageWidthKind, keyof DatabaseUserConfig>;

/** The saved steps; a kind with nothing saved is left out. */
export function readPageWidthSteps(
  config: DatabaseUserConfig | undefined,
): Partial<Record<PageWidthKind, number>> {
  return Object.fromEntries(
    PAGE_WIDTH_KINDS.flatMap((kind) => {
      const step = config?.[PAGE_WIDTH_COLUMNS[kind]];
      return step == null ? [] : [[kind, step]];
    }),
  );
}
