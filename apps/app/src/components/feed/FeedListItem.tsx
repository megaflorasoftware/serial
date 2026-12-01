import { GlobeIcon, OrbitIcon, PlayCircleIcon } from "lucide-react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@serial/ui";
import type * as React from "react";
import type { ContentPlatform } from "~/lib/content/descriptor";
import { YoutubeIcon } from "~/components/brand-icons";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { cn } from "~/lib/utils";
import { REMOTE_IMAGE_PROPS } from "~/lib/remoteMedia";

function PlatformIcon({ platform }: { platform: ContentPlatform }) {
  switch (platform) {
    case "youtube":
      return <YoutubeIcon size={16} />;
    case "peertube":
      return <PlayCircleIcon size={16} />;
    case "leaflet":
    case "pckt":
    case "offprint":
      return <OrbitIcon size={16} />;
    case "website":
    default:
      return <GlobeIcon size={16} />;
  }
}

function FeedMedia({
  imageUrl,
  title,
  platform,
}: {
  imageUrl?: string;
  title: string;
  platform: ContentPlatform;
}) {
  if (!imageUrl) {
    return (
      <div className="bg-muted text-muted-foreground grid size-7 place-items-center rounded">
        <PlatformIcon platform={platform} />
      </div>
    );
  }

  return (
    <img
      {...REMOTE_IMAGE_PROPS}
      src={imageUrl}
      alt={title}
      className="size-7 rounded object-cover"
    />
  );
}

export function FeedAvatar({
  imageUrl,
  title,
  platform,
  fallback,
}: {
  imageUrl?: string;
  title: string;
  platform: ContentPlatform;
  fallback?: React.ReactNode;
}) {
  return (
    <Avatar className="size-7 rounded">
      {imageUrl && (
        <AvatarImage
          {...REMOTE_IMAGE_PROPS}
          className="rounded"
          src={imageUrl}
          alt={title}
        />
      )}
      <AvatarFallback className="rounded">
        {fallback ?? <PlatformIcon platform={platform} />}
      </AvatarFallback>
    </Avatar>
  );
}

/** The feed name, linked when the row has somewhere to send the reader. */
function FeedTitle({
  title,
  titleHref,
  className,
}: {
  title: string;
  titleHref?: string;
  className: string;
}) {
  if (!titleHref) return <span className={className}>{title}</span>;

  return (
    <a
      href={titleHref}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "pointer-events-auto relative z-10 hover:underline",
        className,
      )}
      onClick={(event) => event.stopPropagation()}
    >
      {title}
    </a>
  );
}

/**
 * The row's trailing content. A `summary` stands in for `details` and
 * `actions` below `md`, keeping the row one line.
 */
function FeedRowTrailing({
  summary,
  details,
  actions,
}: {
  summary?: React.ReactNode;
  details?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const hiddenBelowMd = summary ? "max-md:hidden" : undefined;

  return (
    <>
      {summary && (
        <div className="pointer-events-none shrink-0 md:hidden">{summary}</div>
      )}
      {details && (
        <div
          className={cn(
            "pointer-events-none ml-auto flex flex-wrap items-center justify-end gap-3",
            hiddenBelowMd,
          )}
        >
          {details}
        </div>
      )}
      {actions && (
        <ItemActions
          className={cn(
            "relative z-10 flex-wrap justify-end gap-3",
            hiddenBelowMd,
          )}
        >
          {actions}
        </ItemActions>
      )}
    </>
  );
}

/**
 * An inactive row dims as a whole. When a summary names the inactive state,
 * below `md` it stays legible and only the feed's identity dims.
 */
function inactiveDimming(inactive: boolean, hasSummary: boolean) {
  if (!inactive) return {};
  if (!hasSummary) return { row: "opacity-50" };
  return {
    row: "opacity-50 max-md:opacity-100",
    identity: "max-md:opacity-50",
  };
}

export function FeedListItem({
  title,
  titleHref,
  description,
  platform,
  imageUrl,
  media,
  leading,
  summary,
  details,
  actions,
  interactive = false,
  disabled = false,
  selected = false,
  inactive = false,
  variant = "default",
  size = "default",
  className,
  onClick,
}: {
  title: string;
  titleHref?: string;
  description?: React.ReactNode;
  platform: ContentPlatform;
  imageUrl?: string;
  media?: React.ReactNode;
  leading?: React.ReactNode;
  /** Replaces `details` and `actions` below `md`, keeping the row one line. */
  summary?: React.ReactNode;
  details?: React.ReactNode;
  actions?: React.ReactNode;
  interactive?: boolean;
  disabled?: boolean;
  selected?: boolean;
  inactive?: boolean;
  variant?: "default" | "outline" | "muted";
  size?: "default" | "sm" | "xs";
  className?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}) {
  const dimming = inactiveDimming(inactive, Boolean(summary));
  // A one-line phone row cuts the name at the last character that fits
  // rather than at the last whole word.
  const titleClamp = cn(
    "line-clamp-1",
    summary && "max-md:block max-md:truncate",
  );

  return (
    <Item
      variant={variant}
      size={size}
      className={cn(
        "relative rounded-lg",
        size === "default" && "gap-3 px-3 py-3",
        interactive && "hover:bg-muted/50 cursor-pointer text-left",
        dimming.row,
        className,
      )}
    >
      {interactive && (
        <button
          type="button"
          className="focus-visible:ring-ring/50 absolute inset-0 z-0 rounded-[inherit] outline-none focus-visible:ring-[3px]"
          aria-label={title}
          aria-pressed={selected}
          disabled={disabled}
          onClick={onClick}
        />
      )}
      {leading && <div className="relative z-10">{leading}</div>}
      <ItemMedia className={cn("pointer-events-none", dimming.identity)}>
        {media ?? (
          <FeedMedia imageUrl={imageUrl} title={title} platform={platform} />
        )}
      </ItemMedia>
      <ItemContent
        className={cn("pointer-events-none min-w-0", dimming.identity)}
      >
        <ItemTitle className="w-full">
          <FeedTitle
            title={title}
            titleHref={titleHref}
            className={titleClamp}
          />
        </ItemTitle>
        {description && (
          <ItemDescription className="line-clamp-1">
            {description}
          </ItemDescription>
        )}
      </ItemContent>
      <FeedRowTrailing summary={summary} details={details} actions={actions} />
    </Item>
  );
}
