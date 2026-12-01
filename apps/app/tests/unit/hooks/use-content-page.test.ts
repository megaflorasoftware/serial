import { describe, expect, it } from "vitest";
import { parseContentPage } from "~/lib/hooks/useContentPage";

describe("parseContentPage", () => {
  it("reads article and video pages", () => {
    expect(parseContentPage("/read/article-1")).toEqual({
      kind: "read",
      id: "article-1",
    });
    expect(parseContentPage("/watch/video-1")).toEqual({
      kind: "watch",
      id: "video-1",
    });
  });

  it("ignores every other page", () => {
    for (const pathname of ["/", "/read", "/read/", "/views", "/tags/1"]) {
      expect(parseContentPage(pathname)).toBeNull();
    }
  });
});
