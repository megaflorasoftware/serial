"use client";

import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { AddFeedButton } from "./AddFeedButton";
import { ManageFeedsButton } from "./ManageFeedsButton";
import { OpenRightSidebarButton } from "./OpenRightSidebarButton";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { SHORTCUT_KEYS } from "~/lib/constants/shortcuts";
import { PLATFORM_TO_FORMATTED_NAME_MAP } from "~/lib/data/feeds/utils";
import { useFeedItemValue } from "~/lib/data/store";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useContentItemActions } from "~/lib/hooks/useContentItemActions";
import { useContentPage } from "~/lib/hooks/useContentPage";
import { useShortcut } from "~/lib/hooks/useShortcut";

function CopyUrlButton({ contentId }: { contentId: string }) {
  const { copyUrl } = useContentItemActions(contentId);

  useShortcut(SHORTCUT_KEYS.COPY_URL, (event) => {
    event.preventDefault();
    void copyUrl();
  });

  return (
    <ButtonWithShortcut
      aria-label="Copy URL"
      variant="outline"
      shortcut={SHORTCUT_KEYS.COPY_URL}
      size="icon md:default"
      onClick={() => void copyUrl()}
    >
      <CopyIcon size={16} />
      <span className="hidden pl-1.5 md:block">Copy URL</span>
    </ButtonWithShortcut>
  );
}

function OpenOriginalButton({ contentId }: { contentId: string }) {
  const feedItem = useFeedItemValue(contentId);
  const bookmark = useBookmarkValue(contentId);
  const originalUrl = bookmark?.sourceUrl ?? feedItem?.url;
  const platform = bookmark?.platform ?? feedItem?.platform;

  if (!originalUrl || !platform) return null;

  return (
    <a href={originalUrl} target="_blank" rel="noopener noreferrer">
      <ButtonWithShortcut
        data-serial-reader-right-boundary
        variant="outline"
        shortcut={SHORTCUT_KEYS.OPEN_ORIGINAL}
        size="icon md:default"
      >
        <span className="hidden pr-1.5 md:block">
          {PLATFORM_TO_FORMATTED_NAME_MAP[platform]}
        </span>
        <ExternalLinkIcon size={16} />
      </ButtonWithShortcut>
    </a>
  );
}

export function TopRightHeaderContent() {
  const contentPage = useContentPage();

  if (contentPage) {
    return (
      <div className="flex items-center gap-2">
        <CopyUrlButton contentId={contentPage.id} />
        <OpenOriginalButton contentId={contentPage.id} />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <AddFeedButton />
      <ManageFeedsButton />
      <div className="lg:hidden">
        <OpenRightSidebarButton />
      </div>
    </div>
  );
}
