"use client";

import { LaptopIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { cn } from "~/lib/utils";

const MODES = [
  { value: "light", label: "Toggle light mode", Icon: SunIcon },
  { value: "dark", label: "Toggle dark mode", Icon: MoonIcon },
  { value: "system", label: "Toggle system color theme", Icon: LaptopIcon },
];

// The modes not chosen are shaded; the chosen one is left open, so it runs
// into whatever sits below the band.
const BAND_ITEM_CLASS_NAME =
  "bg-muted/70 hover:bg-muted border-border h-10 rounded-none border-r border-b last:border-r-0 focus-visible:ring-inset data-[state=on]:border-b-transparent data-[state=on]:bg-transparent data-[state=on]:hover:bg-transparent";

/**
 * Light, dark, or the device's choice. As a `band` it spans its container
 * edge to edge and the chosen mode opens onto what is below it, the way a
 * tab does: that is the mode whose settings follow.
 */
export function ColorModeToggleGroup({ band = false }: { band?: boolean }) {
  const { theme, setTheme } = useTheme();

  return (
    <ToggleGroup
      type="single"
      className={cn(band && "gap-0 border-t")}
      value={theme ?? "light"}
      // Pressing the chosen mode again would otherwise leave none chosen.
      onValueChange={(mode) => mode && setTheme(mode)}
    >
      {MODES.map(({ value, label, Icon }) => (
        <ToggleGroupItem
          key={value}
          className={cn("w-full", band && BAND_ITEM_CLASS_NAME)}
          value={value}
          aria-label={label}
        >
          <Icon className="h-4 w-4" />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
