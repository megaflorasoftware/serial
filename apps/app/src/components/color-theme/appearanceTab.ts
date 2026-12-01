import type { ContentPage } from "~/lib/hooks/useContentPage";

export type AppearanceTab = "design" | "videos" | "articles";

/** The tab for an article or video page. */
export function appearanceTabFor(kind: ContentPage["kind"]): AppearanceTab {
  return kind === "watch" ? "videos" : "articles";
}
