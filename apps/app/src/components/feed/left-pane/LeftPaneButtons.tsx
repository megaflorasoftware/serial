"use client";

import { useAtom } from "jotai";
import { PaletteIcon, SettingsIcon } from "lucide-react";
import { useCallback } from "react";
import { LEFT_PANE_ID, LEFT_PANE_MEDIA_QUERY } from "./leftPaneLayout";
import type { LeftPane } from "~/lib/data/atoms";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import { AppearanceDropdown } from "~/components/color-theme/AppearanceDropdown";
import { appearanceTabFor } from "~/components/color-theme/AppearanceTabs";
import { HeaderButton } from "~/components/feed/HeaderButton";
import { leftPaneAtom } from "~/lib/data/atoms";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useMediaQuery } from "~/lib/hooks/use-media-query";
import { useShortcut } from "~/lib/hooks/useShortcut";

/** Opens `pane` in the left slot, or closes it when it is already open. */
function useLeftPaneToggle(pane: LeftPane, shortcut: string) {
  const [openPane, setOpenPane] = useAtom(leftPaneAtom);
  const isWide = useMediaQuery(LEFT_PANE_MEDIA_QUERY);
  const isOpen = openPane === pane;
  const toggle = useCallback(
    () => setOpenPane((current) => (current === pane ? null : pane)),
    [pane, setOpenPane],
  );

  useShortcut(shortcut, toggle);

  return {
    isWide,
    toggleProps: {
      "aria-expanded": isOpen,
      "aria-controls": isWide && isOpen ? LEFT_PANE_ID : undefined,
      onClick: toggle,
    },
  };
}

function SettingsToggle() {
  const { toggleProps } = useLeftPaneToggle("settings", ",");

  return (
    <HeaderButton
      label="Settings"
      icon={SettingsIcon}
      shortcut=","
      {...toggleProps}
    />
  );
}

/** Edits the item's feed; bookmarks have none. */
export function SettingsPaneButton({ page }: { page: ContentPage }) {
  const bookmark = useBookmarkValue(page.id);
  return bookmark ? null : <SettingsToggle />;
}

/** Toggles the pane from 640px up; below, opens the phone drawer. */
export function AppearancePaneButton({ page }: { page: ContentPage }) {
  const { isWide, toggleProps } = useLeftPaneToggle("appearance", "p");
  const button = (
    <HeaderButton
      label="Appearance"
      icon={PaletteIcon}
      shortcut="p"
      {...(isWide ? toggleProps : {})}
    />
  );

  return isWide ? (
    button
  ) : (
    <AppearanceDropdown defaultTab={appearanceTabFor(page.kind)}>
      {button}
    </AppearanceDropdown>
  );
}
