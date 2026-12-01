"use client";

import clsx from "clsx";
import { Loader2Icon, PlayIcon } from "lucide-react";
import { useState } from "react";
import { YOUTUBE_MISSING_THUMBNAIL_WIDTH } from "@serial/bookmark-capture";
import { PLAYBACK_SPEEDS } from "./constants";
import type { ComponentProps, ReactNode } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { Slider } from "~/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useFlagState } from "~/lib/hooks/useFlagState";
import { REMOTE_IMAGE_PROPS } from "~/lib/remoteMedia";
import { transformSecondsToFormattedTime } from "~/lib/transformSecondsToFormattedTime";

/**
 * A control overlay that fades in under the pointer. An inactive player (the
 * watch page after the pointer rests) keeps it hidden along with the cursor.
 */
function controlOverlayClassName(isInactive: boolean, placement: string) {
  return clsx(
    "dark absolute z-30 flex flex-col from-black/50 from-70% to-transparent p-4 text-white opacity-0 transition-opacity",
    placement,
    isInactive ? "cursor-none!" : "group-hover:opacity-100",
  );
}

/**
 * The still over a player before it plays. `sources` lists stills sharpest
 * first: one that fails, or loads as YouTube's grey missing-size still, gives
 * way to the next, and the last is kept. The player's black shows until a
 * still loads.
 */
export function VideoPoster({
  sources,
  visible,
  cover = false,
}: {
  sources: readonly string[];
  visible: boolean;
  cover?: boolean;
}) {
  return (
    <div
      className={clsx("absolute inset-0 bg-black transition-opacity", {
        "pointer-events-none opacity-0": !visible,
      })}
    >
      <PosterStill key={sources.join(" ")} sources={sources} cover={cover} />
    </div>
  );
}

function PosterStill({
  sources,
  cover,
}: {
  sources: readonly string[];
  cover: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = sources[index];

  const settle = (image: HTMLImageElement) => {
    const missing = image.naturalWidth <= YOUTUBE_MISSING_THUMBNAIL_WIDTH;
    if (missing && index < sources.length - 1) setIndex(index + 1);
    else setLoaded(image.naturalWidth > 0);
  };

  if (!src) return null;

  return (
    <img
      {...REMOTE_IMAGE_PROPS}
      className={clsx("h-full w-full transition-opacity", {
        "object-cover": cover,
        "object-contain": !cover,
        "opacity-0": !loaded,
      })}
      alt=""
      src={src}
      onLoad={(event) => settle(event.currentTarget)}
      onError={(event) => settle(event.currentTarget)}
    />
  );
}

/** The button over the whole player: play or pause, with a spinner while it loads. */
export function VideoPlayToggle({
  label,
  loading,
  faceVisible,
  isInactive = false,
  className,
  ...props
}: Omit<ComponentProps<"button">, "aria-label"> & {
  label: string;
  loading: boolean;
  faceVisible: boolean;
  isInactive?: boolean;
}) {
  return (
    <button
      type="button"
      className={clsx(
        "absolute inset-0 inset-y-8 z-20 grid place-items-center",
        isInactive ? "cursor-none!" : "cursor-pointer",
        className,
      )}
      {...props}
      aria-label={label}
    >
      <span
        className={clsx(
          "bg-background grid size-20 place-items-center rounded-2xl shadow-2xl transition-all group-hover:scale-105",
          { "opacity-0": !faceVisible },
        )}
      >
        {loading ? (
          <Loader2Icon aria-hidden="true" className="animate-spin" size={32} />
        ) : (
          <PlayIcon aria-hidden="true" size={32} />
        )}
      </span>
    </button>
  );
}

/** The speed choices down the player's right edge. */
export function PlaybackSpeedRail({
  speed,
  onSpeedChange,
  isInactive = false,
}: {
  speed: number;
  onSpeedChange: (speed: number) => void;
  isInactive?: boolean;
}) {
  return (
    <div
      className={controlOverlayClassName(
        isInactive,
        "inset-y-0 right-0 items-end justify-center bg-gradient-to-l pl-8",
      )}
    >
      <ToggleGroup
        type="single"
        value={speed.toString()}
        onValueChange={(value) => {
          if (value) onSpeedChange(parseFloat(value));
        }}
        size="xs"
        className="flex flex-col items-center justify-center font-mono"
      >
        {PLAYBACK_SPEEDS.map((entry) => (
          <ToggleGroupItem key={entry.value} value={entry.value.toString()}>
            {entry.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** Elapsed over total time, as the control bar shows it. */
export function VideoTimestamps({
  progress,
  duration,
}: {
  progress: number;
  duration: number;
}) {
  return (
    <div className="w-max font-mono text-sm font-bold">
      {transformSecondsToFormattedTime(progress)} /{" "}
      {transformSecondsToFormattedTime(duration)}
    </div>
  );
}

/** One shortcut button of the control bar, named by its tooltip. */
export function VideoControlButton({
  shortcut,
  label,
  onClick,
  disabled,
  children,
}: {
  shortcut: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [hasInlineShortcutsVisible] = useFlagState("INLINE_SHORTCUTS");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <ButtonWithShortcut
          shortcut={shortcut}
          size="icon"
          variant={
            hasInlineShortcutsVisible === "show-shortcuts" ? "outline" : "ghost"
          }
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </ButtonWithShortcut>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The bar along the player's bottom: a row of controls over the scrubber. */
export function VideoControlBar({
  start,
  end,
  progress,
  duration,
  seekStep,
  onSeek,
  isInactive = false,
}: {
  start: ReactNode;
  end: ReactNode;
  progress: number;
  duration: number;
  seekStep: number;
  onSeek: (seconds: number) => void;
  isInactive?: boolean;
}) {
  return (
    <div
      className={controlOverlayClassName(
        isInactive,
        "inset-x-0 bottom-0 justify-end bg-gradient-to-t pt-8",
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">{start}</div>
        <div className="flex items-center gap-2">{end}</div>
      </div>
      <Slider
        value={[progress]}
        min={0}
        max={duration || 1}
        step={seekStep}
        onValueChange={(value) => onSeek(value[0]!)}
        className="mt-2 mr-4"
      />
    </div>
  );
}
