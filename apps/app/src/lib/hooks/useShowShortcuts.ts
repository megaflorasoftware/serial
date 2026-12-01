"use client";

import { useFlagState } from "~/lib/hooks/useFlagState";

export function useShowShortcuts() {
  const [shortcutDisplay] = useFlagState("INLINE_SHORTCUTS");
  return shortcutDisplay === "show-shortcuts";
}
