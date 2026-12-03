import { ColorModeToggleGroup } from "./ColorModeToggleGroup";
import { ShowShortcutsToggle } from "./ShowShortcutsToggle";
import { ThemeColorPicker } from "./ThemeColorPicker";

/**
 * The color mode band runs edge to edge and opens onto the Theme Color of
 * the mode it shows, so this tab pads its own sections.
 */
export function DesignTab() {
  return (
    <>
      <div className="px-4 pb-4">
        <ShowShortcutsToggle />
      </div>
      <ColorModeToggleGroup band />
      <div className="p-4">
        <ThemeColorPicker />
      </div>
    </>
  );
}
