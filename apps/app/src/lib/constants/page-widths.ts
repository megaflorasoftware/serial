/**
 * Page Width: the reading column's width for articles, the player's for
 * horizontal videos, and the player's for vertical videos. Each is a step
 * into its own list of widths, saved per user; the step itself never shows.
 */
export const PAGE_WIDTH_KINDS = ["article", "video", "verticalVideo"] as const;
export type PageWidthKind = (typeof PAGE_WIDTH_KINDS)[number];

// Tailwind's container sizes xl to 7xl, the widths the zoom classes used.
const WIDE_PAGE_WIDTHS = [
  "36rem",
  "42rem",
  "48rem",
  "56rem",
  "64rem",
  "72rem",
  "80rem",
] as const;

/** Narrowest first. */
export const PAGE_WIDTHS: Record<PageWidthKind, readonly string[]> = {
  article: WIDE_PAGE_WIDTHS,
  video: WIDE_PAGE_WIDTHS,
  // Tailwind's sm to xl.
  verticalVideo: ["24rem", "28rem", "32rem", "36rem"],
};

export const DEFAULT_PAGE_WIDTH_STEPS: Record<PageWidthKind, number> = {
  article: 1,
  video: 3,
  verticalVideo: 2,
};

/** Set on `:root` by the server for a saved width and by the client on change. */
export const PAGE_WIDTH_CSS_VARIABLES: Record<PageWidthKind, string> = {
  article: "--article-page-width",
  video: "--video-page-width",
  verticalVideo: "--vertical-video-page-width",
};

export function isPageWidthStep(kind: PageWidthKind, step: number) {
  return Number.isInteger(step) && step >= 0 && step < PAGE_WIDTHS[kind].length;
}

/** The saved step, or the default when nothing valid is saved. */
export function resolvePageWidthStep(
  kind: PageWidthKind,
  step: number | null | undefined,
) {
  return step != null && isPageWidthStep(kind, step)
    ? step
    : DEFAULT_PAGE_WIDTH_STEPS[kind];
}

/** The `max-width` for a kind: the saved width, falling back to the default. */
export function pageWidthMaxWidth(kind: PageWidthKind) {
  const fallback = PAGE_WIDTHS[kind][DEFAULT_PAGE_WIDTH_STEPS[kind]];
  return `var(${PAGE_WIDTH_CSS_VARIABLES[kind]}, ${fallback})`;
}
