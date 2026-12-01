import { Label } from "../ui/label";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { KeyboardShortcutDisplay } from "~/components/ButtonWithShortcut";
import { getShortcutKey, SHORTCUT_KEYS } from "~/lib/constants/shortcuts";
import { useFlagState } from "~/lib/hooks/useFlagState";

export const ShowShortcutsToggle = () => {
  const [inlineShortcuts, setInlineShortcuts] =
    useFlagState("INLINE_SHORTCUTS");

  return (
    <div className="mt-2">
      <Label htmlFor="video-player-select" className="mb-2 block font-semibold">
        Inline Shortcuts
      </Label>
      <ToggleGroup
        id="show-shortcuts-select"
        className="relative"
        type="single"
        size="sm"
        value={inlineShortcuts}
        onValueChange={setInlineShortcuts}
      >
        <ToggleGroupItem className="w-full" value="show-shortcuts">
          Show
        </ToggleGroupItem>
        <ToggleGroupItem className="w-full" value="hide-shortcuts">
          Hide
        </ToggleGroupItem>
        <KeyboardShortcutDisplay
          shortcut={getShortcutKey(SHORTCUT_KEYS.TOGGLE_INLINE_SHORTCUTS)}
          alwaysVisible
        />
      </ToggleGroup>
    </div>
  );
};
