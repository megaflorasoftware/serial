import { useStore } from "jotai";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { YOUTUBE_FASTEST_SPEED, YOUTUBE_PLAYBACK_SPEEDS } from "./constants";
import type { RefObject } from "react";
import { doesAnyFormElementHaveFocus } from "~/lib/doesAnyFormElementHaveFocus";
import { getShortcutEventKey } from "~/lib/getShortcutEventKey";
import { articleSelectedElementAtom } from "~/lib/hooks/useArticleNavigation";

/** Marks a player's root so a selected article stop can find its first player. */
export const VIDEO_PLAYER_ROOT_PROPS = { "data-video-player": "" } as const;
const VIDEO_PLAYER_SELECTOR = "[data-video-player]";

/**
 * What a player lets the keyboard do. Captions and windowed fullscreen belong
 * to the YouTube player alone; a player without them leaves their keys free.
 */
export type VideoShortcutActions = {
  progress: number;
  duration: number;
  speed: number;
  togglePlayback: () => void;
  seekTo: (seconds: number) => void;
  changeSpeed: (speed: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
  toggleWindowedFullscreen?: () => void;
  captions?: { loaded: boolean; toggle: () => void };
};

/** One key's action; false leaves the key to the page. */
type Shortcut = {
  shift?: boolean;
  run: (actions: VideoShortcutActions) => boolean;
};

function stepSpeed(actions: VideoShortcutActions, direction: -1 | 1) {
  const index = YOUTUBE_PLAYBACK_SPEEDS.findIndex(
    (speed) => speed.value === actions.speed,
  );
  const atEnd =
    direction < 0 ? index <= 0 : actions.speed >= YOUTUBE_FASTEST_SPEED;
  if (!atEnd) {
    actions.changeSpeed(YOUTUBE_PLAYBACK_SPEEDS[index + direction]!.value);
  }
  return true;
}

function toggleCaptions({ captions }: VideoShortcutActions) {
  if (!captions) return false;
  if (!captions.loaded) {
    toast.error("Play video to load available captions");
  } else {
    captions.toggle();
  }
  return true;
}

function toggleWindowedFullscreen(actions: VideoShortcutActions) {
  actions.toggleWindowedFullscreen?.();
  return Boolean(actions.toggleWindowedFullscreen);
}

/** Digits seek to that tenth of the video. */
const SEEK_SHORTCUTS = Object.fromEntries(
  Array.from({ length: 10 }, (_, tenth) => [
    String(tenth),
    {
      run: (actions: VideoShortcutActions) => {
        actions.seekTo((actions.duration / 10) * tenth);
        return true;
      },
    },
  ]),
);

const SHORTCUTS: Record<string, Shortcut> = {
  ...SEEK_SHORTCUTS,
  " ": {
    run: (actions) => {
      actions.togglePlayback();
      return true;
    },
  },
  ArrowLeft: {
    run: (actions) => {
      actions.seekTo(actions.progress - 5 * actions.speed);
      return true;
    },
  },
  ArrowRight: {
    run: (actions) => {
      actions.seekTo(actions.progress + 5 * actions.speed);
      actions.togglePlayback();
      return true;
    },
  },
  "<": { shift: true, run: (actions) => stepSpeed(actions, -1) },
  ">": { shift: true, run: (actions) => stepSpeed(actions, 1) },
  c: { run: toggleCaptions },
  m: {
    run: (actions) => {
      actions.toggleMute();
      return true;
    },
  },
  F: { shift: true, run: toggleWindowedFullscreen },
  "`": { run: toggleWindowedFullscreen },
  f: {
    shift: false,
    run: (actions) => {
      actions.toggleFullscreen();
      return true;
    },
  },
};

/** True when this player is the first one in the selected article stop. */
function isSelectedPlayer(
  selected: HTMLElement | null,
  player: HTMLElement | null,
) {
  return (
    selected !== null &&
    player !== null &&
    selected.querySelector(VIDEO_PLAYER_SELECTOR) === player
  );
}

/**
 * The player keyboard shortcuts, for any player that hands over its actions.
 * An article player passes its root as `articlePlayerRef`, and its shortcuts
 * then act only while it is the first player in the selected article stop.
 */
export function useVideoShortcuts(
  actions: VideoShortcutActions,
  {
    disabled = false,
    articlePlayerRef,
  }: {
    disabled?: boolean;
    articlePlayerRef?: RefObject<HTMLElement | null>;
  } = {},
) {
  // Read at key time so moving the article selection re-renders no player.
  const store = useStore();
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });

  const keypressTimeRef = useRef<Record<string, number | null>>({});

  useEffect(() => {
    if (disabled) return;

    const processKeyDown = (event: KeyboardEvent) => {
      // Track by the normalized key so pressing Option mid-hold cannot
      // strand an entry under the composed character
      const key = getShortcutEventKey(event);
      if (typeof keypressTimeRef.current[key] === "number") {
        return;
      }

      keypressTimeRef.current[key] = Date.now();
    };

    const processKeyUp = (event: KeyboardEvent) => {
      // Alt only peeks at the shortcut hints, so it never disqualifies a
      // shortcut
      if (event.metaKey || event.ctrlKey) {
        return;
      }
      if (doesAnyFormElementHaveFocus()) return;

      const key = getShortcutEventKey(event);

      keypressTimeRef.current[key] = null;

      if (
        articlePlayerRef &&
        !isSelectedPlayer(
          store.get(articleSelectedElementAtom),
          articlePlayerRef.current,
        )
      ) {
        return;
      }

      const shortcut = SHORTCUTS[key];
      if (!shortcut) return;
      if (shortcut.shift !== undefined && shortcut.shift !== event.shiftKey) {
        return;
      }
      if (shortcut.run(actionsRef.current)) event.preventDefault();
    };

    window.addEventListener("keydown", processKeyDown);
    window.addEventListener("keyup", processKeyUp);

    return () => {
      window.removeEventListener("keydown", processKeyDown);
      window.removeEventListener("keyup", processKeyUp);
    };
  }, [disabled, store, articlePlayerRef]);
}
