import type { ApplicationFeedItem } from "./db/schema";

export function checkFeedItemIsVerticalFromUrl(
  url: string,
): ApplicationFeedItem["orientation"] {
  return url.includes("/shorts/") ? "vertical" : "horizontal";
}
