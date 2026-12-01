import type { KeyboardEvent } from "react";
import { getShortcutKeys, SHORTCUT_KEYS } from "~/lib/constants/shortcuts";
import { useFlagState } from "~/lib/hooks/useFlagState";
import { useShortcut } from "~/lib/hooks/useShortcut";

/** Flips the saved Inline Shortcuts setting from the keyboard. */
export function InlineShortcutsListener() {
  const [inlineShortcuts, setInlineShortcuts] =
    useFlagState("INLINE_SHORTCUTS");

  const toggleInlineShortcuts = (event: KeyboardEvent) => {
    event.preventDefault();
    setInlineShortcuts(
      inlineShortcuts === "show-shortcuts"
        ? "hide-shortcuts"
        : "show-shortcuts",
    );
  };

  useShortcut(
    getShortcutKeys(SHORTCUT_KEYS.TOGGLE_INLINE_SHORTCUTS),
    toggleInlineShortcuts,
    { disableDialogs: false },
  );
  useShortcut(
    getShortcutKeys(SHORTCUT_KEYS.TOGGLE_INLINE_SHORTCUTS_ANYWHERE),
    toggleInlineShortcuts,
    { disableTextInputs: false, disableDialogs: false },
  );

  return null;
}
