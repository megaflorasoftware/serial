/**
 * Theme Color: the background color every other color on the page derives
 * from, saved per user for light and for dark.
 */
export const THEME_MODES = ["light", "dark"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** Hue in degrees, then saturation and lightness in percent. */
export type ThemeHSL = [hue: number, saturation: number, lightness: number];

export const THEME_HUE_RANGE = [0, 360] as const;
export const THEME_SATURATION_RANGE = [0, 100] as const;

/** A light background stays light and a dark one dark, so text keeps its contrast. */
export const THEME_LIGHTNESS_RANGES: Record<
  ThemeMode,
  readonly [min: number, max: number]
> = {
  light: [70, 100],
  dark: [0, 30],
};

function clamp(value: number, [min, max]: readonly [number, number]) {
  return Math.min(Math.max(value, min), max);
}

/** The nearest color `mode` allows. */
export function clampThemeColor(
  mode: ThemeMode,
  [hue, saturation, lightness]: ThemeHSL,
): ThemeHSL {
  return [
    clamp(hue, THEME_HUE_RANGE),
    clamp(saturation, THEME_SATURATION_RANGE),
    clamp(lightness, THEME_LIGHTNESS_RANGES[mode]),
  ];
}
