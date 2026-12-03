"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ThemeHSL, ThemeMode } from "~/lib/constants/theme-colors";
import { authClient } from "~/lib/auth-client";
import { clampThemeColor } from "~/lib/constants/theme-colors";
import { orpc } from "~/lib/orpc";

/** The color `mode` shows on this page, as the server or an earlier change set it. */
function readThemeColor(mode: ThemeMode): ThemeHSL {
  const style = getComputedStyle(document.documentElement);
  const read = (part: string) =>
    parseInt(style.getPropertyValue(`--${mode}-${part}`), 10) || 0;
  return [read("hue"), read("sat"), read("lgt")];
}

/** Repaints the page with `mode`'s color, without saving it. */
export function applyThemeColor(
  mode: ThemeMode,
  [hue, saturation, lightness]: ThemeHSL,
) {
  const style = document.documentElement.style;
  style.setProperty(`--${mode}-hue`, `${hue}`);
  style.setProperty(`--${mode}-sat`, `${saturation}%`);
  style.setProperty(`--${mode}-lgt`, `${lightness}%`);
}

/**
 * Every color on the page derives from this one, so a repaint restyles every
 * element (tens of milliseconds on a full feed). A control in motion would
 * stutter if each step paid that, so the page follows once it pauses.
 */
const REPAINT_PAUSE_MS = 50;

/**
 * One mode's Theme Color. `preview` repaints the page when a moving control
 * pauses, `commit` repaints at once and saves, and `restore` repaints at once
 * without saving.
 */
export function useThemeColor(mode: ThemeMode) {
  const { data } = authClient.useSession();
  const { mutate: saveThemeColor } = useMutation(
    orpc.userConfig.setThemeHSL.mutationOptions(),
  );
  const [color, setColor] = useState(() => readThemeColor(mode));
  const pausedRepaint = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const repaint = pausedRepaint;
    return () => clearTimeout(repaint.current);
  }, []);

  /** Shows `next` in the controls and drops any repaint still waiting. */
  const show = (next: ThemeHSL) => {
    const allowed = clampThemeColor(mode, next);
    setColor(allowed);
    clearTimeout(pausedRepaint.current);
    return allowed;
  };

  /** Shows `next` and repaints with it at once. */
  const apply = (next: ThemeHSL) => {
    const allowed = show(next);
    applyThemeColor(mode, allowed);
    return allowed;
  };

  return {
    color,
    preview: (next: ThemeHSL) => {
      const allowed = show(next);
      pausedRepaint.current = setTimeout(
        () => applyThemeColor(mode, allowed),
        REPAINT_PAUSE_MS,
      );
    },
    /** Puts back a color that was only previewed: nothing to wait for, nothing to save. */
    restore: (next: ThemeHSL) => void apply(next),
    commit: (next: ThemeHSL) => {
      const allowed = apply(next);
      if (data?.session.id) saveThemeColor({ theme: mode, hsl: allowed });
    },
  };
}
