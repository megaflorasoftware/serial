import { describe, expect, it } from "vitest";
import {
  fieldColorAfterKey,
  fieldColorAt,
  fieldPosition,
} from "~/components/color-theme/themeColorField";
import { clampThemeColor } from "~/lib/constants/theme-colors";

const field = { left: 100, top: 50, width: 200, height: 100 };

describe("fieldColorAt", () => {
  it("reads hue across and saturation upward", () => {
    expect(fieldColorAt({ clientX: 100, clientY: 150 }, field)).toEqual([0, 0]);
    expect(fieldColorAt({ clientX: 300, clientY: 50 }, field)).toEqual([
      360, 100,
    ]);
    expect(fieldColorAt({ clientX: 200, clientY: 125 }, field)).toEqual([
      180, 25,
    ]);
  });

  it("holds a pointer dragged past the field to its edges", () => {
    expect(fieldColorAt({ clientX: 20, clientY: 400 }, field)).toEqual([0, 0]);
    expect(fieldColorAt({ clientX: 900, clientY: -30 }, field)).toEqual([
      360, 100,
    ]);
  });

  it("puts the thumb back where the pointer was", () => {
    const [hue, saturation] = fieldColorAt(
      { clientX: 150, clientY: 80 },
      field,
    );
    expect(fieldPosition([hue, saturation, 96])).toEqual({
      left: "25%",
      top: "30%",
    });
  });
});

describe("fieldColorAfterKey", () => {
  it("steps hue sideways and saturation up and down, keeping lightness", () => {
    expect(fieldColorAfterKey([60, 10, 96], "ArrowRight", false)).toEqual([
      61, 10, 96,
    ]);
    expect(fieldColorAfterKey([60, 10, 96], "ArrowLeft", false)).toEqual([
      59, 10, 96,
    ]);
    expect(fieldColorAfterKey([60, 10, 96], "ArrowUp", false)).toEqual([
      60, 11, 96,
    ]);
    expect(fieldColorAfterKey([60, 10, 96], "ArrowDown", false)).toEqual([
      60, 9, 96,
    ]);
  });

  it("takes ten steps with Shift", () => {
    expect(fieldColorAfterKey([60, 10, 96], "ArrowRight", true)).toEqual([
      70, 10, 96,
    ]);
  });

  it("leaves other keys alone", () => {
    expect(fieldColorAfterKey([60, 10, 96], "Tab", false)).toBeUndefined();
  });
});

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
