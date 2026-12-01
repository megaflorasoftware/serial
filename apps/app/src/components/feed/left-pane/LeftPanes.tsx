"use client";

import * as SheetPrimitive from "@radix-ui/react-dialog";
import { useAtom } from "jotai";
import { useCallback, useEffect } from "react";
import {
  LEFT_PANE_MEDIA_QUERY,
  LEFT_PANE_POSITION_CLASS_NAME,
  LEFT_PANE_WIDTH,
  leftPaneId,
  useLeftPaneLeft,
} from "./leftPaneLayout";
import { LeftPaneCard } from "./LeftPaneShell";
import type { ReactNode } from "react";
import type { LeftPane } from "~/lib/data/atoms";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import {
  EditFeedActiveSwitch,
  EditFeedDialog,
  EditFeedFields,
  EditFeedFooter,
  useEditFeed,
} from "~/components/AddFeedDialog";
import { AppearanceTabs } from "~/components/color-theme/AppearanceTabs";
import { Sheet, SheetTitle } from "~/components/ui/sheet";
import { leftPaneAtom } from "~/lib/data/atoms";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useFeedItemValue } from "~/lib/data/store";
import { useMediaQuery } from "~/lib/hooks/use-media-query";
import { usePageWidthKind } from "~/lib/hooks/usePageWidth";
import { cn } from "~/lib/utils";

// A quick, slight fade and slide in from the left, reversed on close.
const LEFT_PANE_MOTION_CLASS_NAME =
  "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:slide-in-from-left-[3%] data-[state=closed]:slide-out-to-left-[3%]";

/**
 * A Settings or Appearance pane over the page, lined up with Home. A
 * non-modal sheet: Escape or a click outside closes it, except a click on its
 * own header button, which toggles it.
 */
function FloatingLeftPane({
  pane,
  label,
  open,
  left,
  onClose,
  children,
}: {
  pane: LeftPane;
  label: string;
  open: boolean;
  left: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = leftPaneId(pane);

  return (
    <Sheet
      modal={false}
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetPrimitive.Content
        id={id}
        aria-describedby={undefined}
        className={cn(
          LEFT_PANE_POSITION_CLASS_NAME,
          LEFT_PANE_MOTION_CLASS_NAME,
        )}
        style={{ left, width: LEFT_PANE_WIDTH }}
        // Focus stays where it was, so shortcuts keep working.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest(`[aria-controls="${id}"]`)
          ) {
            event.preventDefault();
          }
        }}
      >
        <SheetTitle className="sr-only">{label}</SheetTitle>
        {children}
      </SheetPrimitive.Content>
    </Sheet>
  );
}

function SettingsPaneCard({
  feedId,
  onClose,
}: {
  feedId: number;
  onClose: () => void;
}) {
  const editFeed = useEditFeed(feedId, onClose);

  // The Edit Feed dialog's layout: title and active switch, fields, Save.
  return (
    <LeftPaneCard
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
    </LeftPaneCard>
  );
}

// The Appearance popover's content and padding.
function AppearancePaneCard() {
  const kind = usePageWidthKind() ?? undefined;

  return (
    <LeftPaneCard>
      <div className="p-2">
        <AppearanceTabs key={kind} kind={kind} />
      </div>
    </LeftPaneCard>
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
  const left = useLeftPaneLeft();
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

  if (left === null) return null;

  return (
    <>
      <FloatingLeftPane
        pane="settings"
        label="Settings"
        open={openPane === "settings" && feedId !== null}
        left={left}
        onClose={close}
      >
        {/* Keyed by feed so a draft never saves to the next item's feed. */}
        {feedId !== null && (
          <SettingsPaneCard key={feedId} feedId={feedId} onClose={close} />
        )}
      </FloatingLeftPane>
      <FloatingLeftPane
        pane="appearance"
        label="Appearance"
        open={openPane === "appearance"}
        left={left}
        onClose={close}
      >
        <AppearancePaneCard />
      </FloatingLeftPane>
    </>
  );
}
