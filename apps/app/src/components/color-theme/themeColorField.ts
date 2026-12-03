import type { ThemeHSL, ThemeMode } from "~/lib/constants/theme-colors";
import {
  THEME_HUE_RANGE,
  THEME_LIGHTNESS_RANGES,
  THEME_SATURATION_RANGE,
} from "~/lib/constants/theme-colors";

/**
 * The Color Field: hue runs left to right and saturation bottom to top. A
 * real background is nearly white or nearly black, where hues are hard to
 * tell apart, so the field is drawn nearer the middle than the color it sets.
 */
const FIELD_LIGHTNESS: Record<ThemeMode, number> = { light: 86, dark: 26 };

const HUE_STOPS = [0, 60, 120, 180, 240, 300, 360];

export function hsl([hue, saturation, lightness]: ThemeHSL) {
  return `hsl(${hue} ${saturation}% ${lightness}%)`;
}

/** `color` as the field draws it. */
export function fieldColor(mode: ThemeMode, [hue, saturation]: ThemeHSL) {
  return hsl([hue, saturation, FIELD_LIGHTNESS[mode]]);
}

export function fieldBackground(mode: ThemeMode) {
  const lightness = FIELD_LIGHTNESS[mode];
  const hues = HUE_STOPS.map((hue) => hsl([hue, 100, lightness])).join(", ");
  return `linear-gradient(to bottom, transparent, ${hsl([0, 0, lightness])}), linear-gradient(to right, ${hues})`;
}

/** The lightness track: `color` from the darkest to the lightest `mode` allows. */
export function lightnessBackground(
  mode: ThemeMode,
  [hue, saturation]: ThemeHSL,
) {
  const [min, max] = THEME_LIGHTNESS_RANGES[mode];
  return `linear-gradient(to right, ${hsl([hue, saturation, min])}, ${hsl([hue, saturation, max])})`;
}

function fraction(value: number, start: number, size: number) {
  return Math.min(Math.max((value - start) / size, 0), 1);
}

/** The hue and saturation under a pointer, held to the field's edges. */
export function fieldColorAt(
  pointer: { clientX: number; clientY: number },
  field: { left: number; top: number; width: number; height: number },
): [hue: number, saturation: number] {
  const across = fraction(pointer.clientX, field.left, field.width);
  const down = fraction(pointer.clientY, field.top, field.height);
  return [
    Math.round(across * THEME_HUE_RANGE[1]),
    Math.round((1 - down) * THEME_SATURATION_RANGE[1]),
  ];
}

/** Where `color` sits in the field. */
export function fieldPosition([hue, saturation]: ThemeHSL) {
  return {
    left: `${(hue / THEME_HUE_RANGE[1]) * 100}%`,
    top: `${100 - (saturation / THEME_SATURATION_RANGE[1]) * 100}%`,
  };
}

const KEY_STEPS: Record<string, [hue: number, saturation: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/** `color` moved one step by an arrow key, or ten with Shift; undefined for other keys. */
export function fieldColorAfterKey(
  [hue, saturation, lightness]: ThemeHSL,
  key: string,
  shiftKey: boolean,
): ThemeHSL | undefined {
  const step = KEY_STEPS[key];
  if (!step) return undefined;
  const size = shiftKey ? 10 : 1;
  return [hue + step[0] * size, saturation + step[1] * size, lightness];
}
