"use client";

import { createFileRoute } from "@tanstack/react-router";
import clsx from "clsx";
import { useEffect } from "react";
import { useView } from "~/components/feed/watch/[id]/useView";
import { VideoDisplay } from "~/components/feed/watch/[id]/VideoDisplay";
import useIsInactive from "~/lib/hooks/useIsInactive";
import { useFeedItemValue } from "~/lib/data/store";
import { pageWidthMaxWidth } from "~/lib/constants/page-widths";
import { useOpenOriginalShortcut } from "~/lib/hooks/useOpenOriginalShortcut";
import { usePageWidthKind } from "~/lib/hooks/usePageWidth";
import { useRefreshFeedItem } from "~/lib/hooks/useRefreshFeedItem";
import { useRetentionPin } from "~/lib/hooks/useRetentionPin";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { BookmarkVideoDisplay } from "~/components/content-player/BookmarkVideoDisplay";
import { ContentRendererFallback } from "~/components/content-renderer/ContentRendererFallback";
import {
  contentDestination,
  resolveContentItem,
} from "~/lib/data/content-items/resolver";

export const Route = createFileRoute("/_app/watch/$id")({
  component: WatchVideoPage,
});

function WatchVideoPage() {
  const params = Route.useParams();
  const bookmark = useBookmarkValue(params.id);
  const feedItem = useFeedItemValue(params.id);
  useRefreshFeedItem(bookmark ? undefined : params.id);
  const resolution = resolveContentItem({ bookmark, feedItem });
  if (resolution.status === "ambiguous") {
    return <p className="p-6 text-center">This content ID is ambiguous.</p>;
  }
  if (resolution.status === "missing") {
    return <p className="p-6 text-center">Loading content…</p>;
  }
  const destination = contentDestination(resolution.item);
  if (destination.renderer !== "watch") {
    return <ContentRendererFallback destination={destination} />;
  }
  return (
    <VideoPage
      id={params.id}
      bookmark={
        resolution.item.entityKind === "bookmark"
          ? resolution.item.entity
          : undefined
      }
    />
  );
}

function VideoPage({
  id,
  bookmark,
}: {
  id: string;
  bookmark?: NonNullable<ReturnType<typeof useBookmarkValue>>;
}) {
  useRetentionPin(bookmark ? "bookmark" : "feed-item", id);

  const { view } = useView();

  const isInactive = useIsInactive();
  const feedItem = useFeedItemValue(id);
  const pageWidthKind = usePageWidthKind();

  useEffect(() => {
    if (isInactive) {
      document.body.classList.add("no-cursor");
    } else {
      document.body.classList.remove("no-cursor");
    }

    return () => {
      document.body.classList.remove("no-cursor");
    };
  }, [isInactive]);

  // Shortcut to open original URL
  useOpenOriginalShortcut(bookmark?.sourceUrl ?? feedItem?.url);

  return (
    <div
      className={clsx("mx-auto grid h-full w-full place-items-center", {
        "bg-background absolute inset-0 z-30": view === "fullscreen",
      })}
      style={
        view === "windowed"
          ? {
              maxWidth: pageWidthMaxWidth(
                pageWidthKind === "verticalVideo" ? "verticalVideo" : "video",
              ),
            }
          : undefined
      }
    >
      <div
        className={clsx("h-full w-full", {
          "sm:py-6": view === "windowed",
        })}
      >
        {bookmark ? (
          <BookmarkVideoDisplay bookmark={bookmark} isInactive={isInactive} />
        ) : (
          <VideoDisplay id={id} isInactive={isInactive} />
        )}
      </div>
    </div>
  );
}
