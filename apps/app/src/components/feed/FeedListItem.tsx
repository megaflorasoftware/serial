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
  // The summary names the inactive state, so below `md` it stays legible and
  // only the feed's identity dims.
  const dimsIdentityOnPhone = inactive && !!summary;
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
        inactive && "opacity-50",
        dimsIdentityOnPhone && "max-md:opacity-100",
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
      <ItemMedia
        className={cn(
          "pointer-events-none",
          dimsIdentityOnPhone && "max-md:opacity-50",
        )}
      >
        {media ?? (
          <FeedMedia imageUrl={imageUrl} title={title} platform={platform} />
        )}
      </ItemMedia>
      <ItemContent
        className={cn(
          "pointer-events-none min-w-0",
          dimsIdentityOnPhone && "max-md:opacity-50",
        )}
      >
        <ItemTitle className="w-full">
          {titleHref ? (
            <a
              href={titleHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "pointer-events-auto relative z-10 hover:underline",
                titleClamp,
              )}
              onClick={(event) => event.stopPropagation()}
            >
              {title}
            </a>
          ) : (
            <span className={titleClamp}>{title}</span>
          )}
        </ItemTitle>
        {description && (
          <ItemDescription className="line-clamp-1">
            {description}
          </ItemDescription>
        )}
      </ItemContent>
      {summary && (
        <div className="pointer-events-none shrink-0 md:hidden">{summary}</div>
      )}
      {(details || actions) && (
        <>
          {details && (
            <div
              className={cn(
                "pointer-events-none ml-auto flex flex-wrap items-center justify-end gap-3",
                summary && "max-md:hidden",
              )}
            >
              {details}
            </div>
          )}
          {actions && (
            <ItemActions
              className={cn(
                "relative z-10 flex-wrap justify-end gap-3",
                summary && "max-md:hidden",
              )}
            >
              {actions}
            </ItemActions>
          )}
        </>
      )}
    </Item>
  );
}
