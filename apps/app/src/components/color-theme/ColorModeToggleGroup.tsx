"use client";

import { LaptopIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import type { ThemeMode } from "~/lib/constants/theme-colors";
import { cn } from "~/lib/utils";

/** The Theme Color saved for `mode`, read from the page so it follows every repaint. */
const modeColor = (mode: ThemeMode) =>
  `hsl(var(--${mode}-hue) var(--${mode}-sat) var(--${mode}-lgt))`;

const MODES = [
  {
    value: "light",
    label: "Toggle light mode",
    Icon: SunIcon,
    color: modeColor("light"),
  },
  {
    value: "dark",
    label: "Toggle dark mode",
    Icon: MoonIcon,
    color: modeColor("dark"),
  },
  {
    value: "system",
    label: "Toggle system color theme",
    Icon: LaptopIcon,
    // System follows the device, so it carries both.
    color: `linear-gradient(135deg, ${modeColor("light")} calc(50% - 0.5px), ${modeColor("dark")} calc(50% + 0.5px))`,
  },
];

/**
 * Light, dark, or the device's choice. With `showColors`, each carries the
 * Theme Color it uses, so it is plain that every mode has its own.
 */
export function ColorModeToggleGroup({
  showColors = false,
}: {
  showColors?: boolean;
}) {
  const { theme, setTheme } = useTheme();

  return (
    <ToggleGroup
      type="single"
      value={theme ?? "light"}
      onValueChange={setTheme}
    >
      {MODES.map(({ value, label, Icon, color }) => (
        <ToggleGroupItem
          key={value}
          className={cn("w-full", showColors && "gap-2")}
          value={value}
          aria-label={label}
        >
          <Icon className="h-4 w-4" />
          {showColors && (
            <span
              aria-hidden
              // An inset ring, not a border: a background repeats under a
              // border, which leaves slivers of the wrong half on the split dot.
              className="inset-ring-foreground/30 h-3.5 w-3.5 rounded-full inset-ring"
              style={{ background: color }}
            />
          )}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
