"use client";

import { useAtom } from "jotai";
import { useCallback, useEffect } from "react";
import {
  LEFT_PANE_ID,
  LEFT_PANE_MEDIA_QUERY,
  useLeftPaneLeft,
} from "./leftPaneLayout";
import { LeftPaneShell } from "./LeftPaneShell";
import type { ComponentProps } from "react";
import type { AppearanceTab } from "~/components/color-theme/appearanceTab";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import {
  EditFeedActiveSwitch,
  EditFeedDialog,
  EditFeedFields,
  EditFeedFooter,
  useEditFeed,
} from "~/components/AddFeedDialog";
import { appearanceTabFor } from "~/components/color-theme/appearanceTab";
import { AppearanceTabs } from "~/components/color-theme/AppearanceTabs";
import { leftPaneAtom } from "~/lib/data/atoms";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useFeedItemValue } from "~/lib/data/store";
import { useMediaQuery } from "~/lib/hooks/use-media-query";
import { useShortcut } from "~/lib/hooks/useShortcut";

/** A left pane floating over the page, lined up with Home. */
function FloatingLeftPane(
  props: Omit<ComponentProps<typeof LeftPaneShell>, "id" | "left">,
) {
  const left = useLeftPaneLeft();
  if (left === null) return null;
  return <LeftPaneShell id={LEFT_PANE_ID} left={left} {...props} />;
}

function SettingsPane({
  feedId,
  onClose,
}: {
  feedId: number;
  onClose: () => void;
}) {
  const editFeed = useEditFeed(feedId, onClose);

  // The Edit Feed dialog's layout: title and active switch, fields, Save.
  return (
    <FloatingLeftPane
      label="Settings"
      footer={<EditFeedFooter editFeed={editFeed} canDelete={false} />}
    >
      <div className="grid gap-4 p-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg leading-none font-semibold tracking-tight">
            Edit Feed
          </h2>
          <EditFeedActiveSwitch editFeed={editFeed} />
        </div>
        <EditFeedFields editFeed={editFeed} stackActions />
      </div>
    </FloatingLeftPane>
  );
}

// The Appearance popover's content and padding.
function AppearancePane({ tab }: { tab: AppearanceTab }) {
  return (
    <FloatingLeftPane label="Appearance">
      <div className="p-2">
        <AppearanceTabs key={tab} defaultTab={tab} />
      </div>
    </FloatingLeftPane>
  );
}

/**
 * The Settings and Appearance panes of an article or video page. From 640px
 * up they float on the left; below, Settings keeps its sheet (Appearance's
 * drawer lives on its button). Editing a feed from one of its items never
 * offers Delete.
 */
export function LeftPanes({ page }: { page: ContentPage }) {
  const [openPane, setOpenPane] = useAtom(leftPaneAtom);
  const isWide = useMediaQuery(LEFT_PANE_MEDIA_QUERY);
  const bookmark = useBookmarkValue(page.id);
  const feedItem = useFeedItemValue(page.id);
  const feedId = bookmark ? null : (feedItem?.feedId ?? null);
  const close = useCallback(() => setOpenPane(null), [setOpenPane]);

  // Leaving article and video pages unmounts this and closes the pane.
  useEffect(() => close, [close]);

  // A bookmark has no feed to edit.
  useEffect(() => {
    if (bookmark) setOpenPane((pane) => (pane === "settings" ? null : pane));
  }, [bookmark, setOpenPane]);

  useShortcut(
    "Escape",
    (event) => {
      // An Escape a popup inside the pane already took leaves the pane open.
      if (!isWide || openPane === null || event.defaultPrevented) return;
      close();
    },
    { disableTextInputs: false },
  );

  if (!isWide) {
    return feedId === null ? null : (
      <EditFeedDialog
        key={feedId}
        selectedFeedId={openPane === "settings" ? feedId : null}
        onClose={close}
        canDelete={false}
      />
    );
  }

  if (openPane === "settings" && feedId !== null) {
    // Keyed by feed so a draft never saves to the next item's feed.
    return <SettingsPane key={feedId} feedId={feedId} onClose={close} />;
  }

  if (openPane === "appearance") {
    return <AppearancePane tab={appearanceTabFor(page.kind)} />;
  }

  return null;
}
