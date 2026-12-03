import { ColorModeToggleGroup } from "./ColorModeToggleGroup";
import { ShowShortcutsToggle } from "./ShowShortcutsToggle";
import { ThemeColorPicker } from "./ThemeColorPicker";

export function DesignTab() {
  return (
    <>
      <ColorModeToggleGroup />
      <div className="h-4" />
      <ThemeColorPicker />
      <div className="h-6" />
      <ShowShortcutsToggle />
    </>
  );
}
