import { describe, expect, it } from "vitest";
import { tagNameSchema } from "~/lib/schemas/tag-name";

describe("tagNameSchema", () => {
  it.each(["🎵", "ab", "Research"])("accepts %s", (name) => {
    expect(tagNameSchema.safeParse(name).success).toBe(true);
  });

  it.each(["", "a"])("refuses %j", (name) => {
    expect(tagNameSchema.safeParse(name).success).toBe(false);
  });
});
