import { describe, expect, it } from "vitest";
import { resolveItemDate } from "~/server/rss/publishedDate";

const firstSeen = new Date("2026-12-01T12:00:00.400Z");
const undated = new Date("");

describe("resolveItemDate", () => {
  it("keeps a stated date", () => {
    const stated = new Date("2026-11-24T10:00:00Z");
    expect(resolveItemDate(stated, undefined, firstSeen, 3)).toBe(stated);
  });

  it("keeps a stored date for an undated item", () => {
    const stored = new Date("2026-11-30T08:00:00Z");
    expect(resolveItemDate(undated, stored, firstSeen, 3)).toBe(stored);
  });

  it("places undated items first seen together in feed order, newest first", () => {
    expect(
      [0, 1, 2].map((position) =>
        resolveItemDate(undated, undefined, firstSeen, position).toISOString(),
      ),
    ).toEqual([
      "2026-12-01T12:00:00.000Z",
      "2026-12-01T11:59:59.000Z",
      "2026-12-01T11:59:58.000Z",
    ]);
  });
});
