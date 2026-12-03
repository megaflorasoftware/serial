import { describe, expect, it } from "vitest";
import { clampThemeColor } from "~/lib/constants/theme-colors";

describe("clampThemeColor", () => {
  it("keeps a light background light and a dark one dark", () => {
    expect(clampThemeColor("light", [200, 40, 8])).toEqual([200, 40, 70]);
    expect(clampThemeColor("dark", [200, 40, 85])).toEqual([200, 40, 30]);
  });

  it("holds hue and saturation to their scales", () => {
    expect(clampThemeColor("light", [-5, 140, 96])).toEqual([0, 100, 96]);
    expect(clampThemeColor("dark", [400, -1, 12])).toEqual([360, 0, 12]);
  });
});
