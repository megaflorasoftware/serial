"use client";

import { Link, useLocation } from "@tanstack/react-router";
import {
  HomeIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "lucide-react";
import {
  AppearancePaneButton,
  SettingsPaneButton,
} from "./left-pane/LeftPaneButtons";
import { RefetchItemsButton } from "./RefetchItemsButton";
import type { ComponentProps } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { useSidebar } from "~/components/ui/sidebar";
import { useContentPage } from "~/lib/hooks/useContentPage";

function MenuButton() {
  const { toggleSidebar, openLeftMobile, isMobile } = useSidebar();

  return (
    <ButtonWithShortcut
      data-onboarding="open-menu"
      shortcut="\"
      onClick={() => toggleSidebar("left")}
      size="icon"
      variant="outline"
    >
      {isMobile && openLeftMobile && <PanelLeftCloseIcon size={16} />}
      {isMobile && !openLeftMobile && <PanelLeftOpenIcon size={16} />}
      {!isMobile && <MenuIcon size={16} />}
      <span className="hidden pl-1 md:block">Menu</span>
    </ButtonWithShortcut>
  );
}

function HomeButton(
  props: Omit<ComponentProps<typeof ButtonWithShortcut>, "shortcut">,
) {
  return (
    <Link to="/">
      <ButtonWithShortcut size="icon" shortcut="h" variant="outline" {...props}>
        <HomeIcon size={16} />
        <span className="hidden pl-1 md:block">Home</span>
      </ButtonWithShortcut>
    </Link>
  );
}

export function TopLeftButton() {
  const location = useLocation();
  const contentPage = useContentPage();

  if (contentPage) {
    // Article and video panes line up with Home's left edge.
    return (
      <div className="flex gap-2">
        <HomeButton data-serial-reader-left-boundary />
        <SettingsPaneButton page={contentPage} />
        <AppearancePaneButton page={contentPage} />
      </div>
    );
  }

  if (location.pathname !== "/") {
    return (
      <div className="flex gap-2">
        <MenuButton />
        <HomeButton />
      </div>
    );
  }

  return (
    <div className="flex gap-2">
      <MenuButton />
      <RefetchItemsButton />
    </div>
  );
}
