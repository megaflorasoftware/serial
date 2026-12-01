"use client";

import { useAtom } from "jotai";
import { PaletteIcon, SettingsIcon } from "lucide-react";
import { useCallback } from "react";
import { LEFT_PANE_ID, LEFT_PANE_MEDIA_QUERY } from "./leftPaneLayout";
import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import type { AppearanceTab } from "~/components/color-theme/AppearanceTabs";
import type { LeftPane } from "~/lib/data/atoms";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { AppearanceDropdown } from "~/components/color-theme/AppearanceDropdown";
import { leftPaneAtom } from "~/lib/data/atoms";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useMediaQuery } from "~/lib/hooks/use-media-query";
import { useShortcut } from "~/lib/hooks/useShortcut";

export function appearanceTabFor(kind: ContentPage["kind"]): AppearanceTab {
  return kind === "watch" ? "videos" : "articles";
}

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
    toggle,
    toggleProps: {
      "aria-expanded": isOpen,
      "aria-controls": isWide && isOpen ? LEFT_PANE_ID : undefined,
      onClick: toggle,
    },
  };
}

/** A header button styled like Home: icon, label from `md`, shortcut badge. */
function HeaderPaneButton({
  label,
  icon: Icon,
  ...props
}: Omit<ComponentProps<typeof ButtonWithShortcut>, "children"> & {
  label: string;
  icon: LucideIcon;
}) {
  return (
    <ButtonWithShortcut
      aria-label={label}
      size="icon"
      variant="outline"
      {...props}
    >
      <Icon size={16} />
      <span className="hidden pl-1 md:block">{label}</span>
    </ButtonWithShortcut>
  );
}

function SettingsToggle() {
  const { toggleProps } = useLeftPaneToggle("settings", ",");

  return (
    <HeaderPaneButton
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

export function AppearancePaneButton({ page }: { page: ContentPage }) {
  const { isWide, toggleProps } = useLeftPaneToggle("appearance", "p");

  if (!isWide) {
    return (
      <AppearanceDropdown defaultTab={appearanceTabFor(page.kind)}>
        <HeaderPaneButton label="Appearance" icon={PaletteIcon} shortcut="p" />
      </AppearanceDropdown>
    );
  }

  return (
    <HeaderPaneButton
      label="Appearance"
      icon={PaletteIcon}
      shortcut="p"
      {...toggleProps}
    />
  );
}
