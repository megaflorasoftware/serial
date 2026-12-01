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
      <div className="mb-2 flex items-center justify-between">
        <Label htmlFor="video-player-select" className="block font-semibold">
          Inline Shortcuts
        </Label>
        <KeyboardShortcutDisplay
          shortcut={getShortcutKey(SHORTCUT_KEYS.TOGGLE_INLINE_SHORTCUTS)}
          // Offset by the shadow (1px spread plus 1px drop) so the badge
          // lines up by how it looks, not by its box
          className="static -translate-x-px -translate-y-px"
          alwaysVisible
        />
      </div>
      <ToggleGroup
        id="show-shortcuts-select"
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
      </ToggleGroup>
    </div>
  );
};
