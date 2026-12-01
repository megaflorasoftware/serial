// @vitest-environment jsdom

import { getDefaultStore } from "jotai";
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RefObject } from "react";
import type { VideoShortcutActions } from "~/components/CustomVideoPlayer/useVideoShortcuts";
import {
  useVideoShortcuts,
  VIDEO_PLAYER_ROOT_PROPS,
} from "~/components/CustomVideoPlayer/useVideoShortcuts";
import { articleSelectedElementAtom } from "~/lib/hooks/useArticleNavigation";

vi.mock("~/lib/doesAnyFormElementHaveFocus", () => ({
  doesAnyFormElementHaveFocus: () => false,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const roots: Array<ReturnType<typeof createRoot>> = [];

function actions(
  overrides: Partial<VideoShortcutActions> = {},
): VideoShortcutActions {
  return {
    progress: 50,
    duration: 100,
    speed: 1,
    togglePlayback: vi.fn(),
    seekTo: vi.fn(),
    changeSpeed: vi.fn(),
    toggleMute: vi.fn(),
    toggleFullscreen: vi.fn(),
    toggleWindowedFullscreen: vi.fn(),
    captions: { loaded: true, toggle: vi.fn() },
    ...overrides,
  };
}

function mountVideoShortcuts(
  player: VideoShortcutActions,
  articlePlayerRef?: RefObject<HTMLElement | null>,
  disabled = false,
) {
  function VideoShortcutHarness() {
    useVideoShortcuts(player, { articlePlayerRef, disabled });
    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(createElement(VideoShortcutHarness));
  });
}

function releaseKey(init: KeyboardEventInit) {
  const event = new KeyboardEvent("keyup", { cancelable: true, ...init });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

/** A player root inside an article stop, as the players mark theirs. */
function playerIn(stop: HTMLElement) {
  const player = document.createElement("div");
  for (const [name, value] of Object.entries(VIDEO_PLAYER_ROOT_PROPS)) {
    player.setAttribute(name, value);
  }
  stop.append(player);
  const ref = createRef<HTMLElement>() as { current: HTMLElement | null };
  ref.current = player;
  return ref;
}

function select(stop: HTMLElement | null) {
  act(() => {
    getDefaultStore().set(articleSelectedElementAtom, stop);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "platform", {
    value: "MacIntel",
    configurable: true,
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  select(null);
  document.body.replaceChildren();
});

describe("useVideoShortcuts", () => {
  it("toggles mute on m", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "m", code: "KeyM" });

    expect(player.toggleMute).toHaveBeenCalledTimes(1);
  });

  it("toggles mute while Alt composes the key on macOS", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "µ", code: "KeyM", altKey: true });

    expect(player.toggleMute).toHaveBeenCalledTimes(1);
  });

  it("enters fullscreen on f while Alt is held", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "ƒ", code: "KeyF", altKey: true });

    expect(player.toggleFullscreen).toHaveBeenCalledTimes(1);
  });

  it("changes playback speed on Shift+> while Alt is held", () => {
    const player = actions();
    mountVideoShortcuts(player);
    // German mac-style composition of Shift+Period under Option.
    releaseKey({ key: "˘", code: "Period", altKey: true, shiftKey: true });

    expect(player.changeSpeed).toHaveBeenCalledWith(1.25);
  });

  it("still ignores keys behind Ctrl and Meta", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "m", code: "KeyM", ctrlKey: true });
    releaseKey({ key: "m", code: "KeyM", metaKey: true });

    expect(player.toggleMute).not.toHaveBeenCalled();
  });

  it("seeks to the tenth a digit names", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "3", code: "Digit3" });

    expect(player.seekTo).toHaveBeenCalledWith(30);
  });

  it("leaves captions and windowed fullscreen keys to a player without them", () => {
    const player = actions({
      captions: undefined,
      toggleWindowedFullscreen: undefined,
    });
    mountVideoShortcuts(player);

    expect(releaseKey({ key: "c", code: "KeyC" }).defaultPrevented).toBe(false);
    expect(
      releaseKey({ key: "F", code: "KeyF", shiftKey: true }).defaultPrevented,
    ).toBe(false);
    expect(player.toggleFullscreen).not.toHaveBeenCalled();
  });

  it("drives captions and windowed fullscreen on a player with them", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "c", code: "KeyC" });
    releaseKey({ key: "F", code: "KeyF", shiftKey: true });

    expect(player.captions?.toggle).toHaveBeenCalledTimes(1);
    expect(player.toggleWindowedFullscreen).toHaveBeenCalledTimes(1);
  });

  it("acts in an article only while its player leads the selected stop", () => {
    const stop = document.createElement("div");
    document.body.append(stop);
    const first = actions();
    const second = actions();
    mountVideoShortcuts(first, playerIn(stop));
    mountVideoShortcuts(second, playerIn(stop));

    releaseKey({ key: "m", code: "KeyM" });
    expect(first.toggleMute).not.toHaveBeenCalled();

    select(stop);
    releaseKey({ key: "m", code: "KeyM" });
    expect(first.toggleMute).toHaveBeenCalledTimes(1);
    expect(second.toggleMute).not.toHaveBeenCalled();
  });

  it("seeks five scaled seconds either way without touching playback", () => {
    const player = actions({ speed: 2 });
    mountVideoShortcuts(player);
    releaseKey({ key: "ArrowRight", code: "ArrowRight" });
    releaseKey({ key: "ArrowLeft", code: "ArrowLeft" });

    expect(player.seekTo).toHaveBeenNthCalledWith(1, 60);
    expect(player.seekTo).toHaveBeenNthCalledWith(2, 40);
    expect(player.togglePlayback).not.toHaveBeenCalled();
  });

  it("keeps the speed within the rail", () => {
    const fastest = actions({ speed: 2 });
    mountVideoShortcuts(fastest);
    releaseKey({ key: ">", code: "Period", shiftKey: true });
    expect(fastest.changeSpeed).not.toHaveBeenCalled();

    const slowest = actions({ speed: 0.5 });
    mountVideoShortcuts(slowest);
    releaseKey({ key: "<", code: "Comma", shiftKey: true });
    expect(slowest.changeSpeed).not.toHaveBeenCalled();
  });

  it("toggles windowed fullscreen on backtick", () => {
    const player = actions();
    mountVideoShortcuts(player);
    releaseKey({ key: "`", code: "Backquote" });

    expect(player.toggleWindowedFullscreen).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disabled", () => {
    const player = actions();
    mountVideoShortcuts(player, undefined, true);
    releaseKey({ key: "m", code: "KeyM" });
    releaseKey({ key: " ", code: "Space" });

    expect(player.toggleMute).not.toHaveBeenCalled();
    expect(player.togglePlayback).not.toHaveBeenCalled();
  });

  it("stops acting once the selection moves to another stop", () => {
    const stop = document.createElement("div");
    const other = document.createElement("div");
    document.body.append(stop, other);
    const player = actions();
    mountVideoShortcuts(player, playerIn(stop));

    select(other);
    releaseKey({ key: "m", code: "KeyM" });

    expect(player.toggleMute).not.toHaveBeenCalled();
  });
});
