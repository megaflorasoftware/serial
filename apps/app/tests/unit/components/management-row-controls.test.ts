import { describe, expect, test } from "vitest";
import { summarizeCounts } from "~/components/feed/manage/ManagementRowControls";

describe("summarizeCounts", () => {
  test("joins counts and pluralizes each noun", () => {
    expect(
      summarizeCounts([
        [2, "tag"],
        [1, "view"],
      ]),
    ).toBe("2 tags · 1 view");
  });

  test("leaves out empty counts", () => {
    expect(
      summarizeCounts([
        [0, "tag"],
        [3, "view"],
      ]),
    ).toBe("3 views");
  });

  test("is empty when nothing is attached", () => {
    expect(
      summarizeCounts([
        [0, "tag"],
        [0, "view"],
      ]),
    ).toBe("");
  });
});
