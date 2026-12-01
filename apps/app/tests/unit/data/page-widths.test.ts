import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_WIDTH_STEPS,
  isPageWidthStep,
  PAGE_WIDTH_KINDS,
  PAGE_WIDTHS,
  pageWidthMaxWidth,
} from "~/lib/constants/page-widths";

describe("page widths", () => {
  it("accepts only whole steps inside each kind's widths", () => {
    expect(isPageWidthStep("article", 0)).toBe(true);
    expect(isPageWidthStep("article", 6)).toBe(true);
    expect(isPageWidthStep("article", 7)).toBe(false);
    expect(isPageWidthStep("verticalVideo", 3)).toBe(true);
    expect(isPageWidthStep("verticalVideo", 4)).toBe(false);
    expect(isPageWidthStep("video", -1)).toBe(false);
    expect(isPageWidthStep("video", 1.5)).toBe(false);
  });

  it("defaults every kind to one of its own widths", () => {
    for (const kind of PAGE_WIDTH_KINDS) {
      expect(isPageWidthStep(kind, DEFAULT_PAGE_WIDTH_STEPS[kind])).toBe(true);
    }
  });

  it("falls back to the default width until a width is saved", () => {
    expect(pageWidthMaxWidth("article")).toBe(
      `var(--article-page-width, ${PAGE_WIDTHS.article[1]})`,
    );
    expect(pageWidthMaxWidth("verticalVideo")).toBe(
      `var(--vertical-video-page-width, ${PAGE_WIDTHS.verticalVideo[2]})`,
    );
  });
});
