// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShortcut } from "~/lib/hooks/useShortcut";

vi.mock("~/components/feed/dialogStore", () => ({
  useDialogStore: (selector: (store: { dialog: null }) => unknown) =>
    selector({ dialog: null }),
}));

vi.mock("~/lib/doesAnyFormElementHaveFocus", () => ({
  doesAnyFormElementHaveFocus: () => false,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const roots: Array<ReturnType<typeof createRoot>> = [];

function mountShortcut(shortcut: string | string[], callback: () => void) {
  function ShortcutHarness() {
    useShortcut(shortcut, callback);
    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(createElement(ShortcutHarness));
  });
}

function pressKey(init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
});

describe("useShortcut", () => {
  it("fires a single-key shortcut without modifiers", () => {
    const callback = vi.fn();
    mountShortcut("e", callback);

    pressKey({ key: "e", code: "KeyE" });

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("blocks single-key shortcuts behind any modifier", () => {
    const callback = vi.fn();
    mountShortcut("e", callback);

    pressKey({ key: "e", code: "KeyE", altKey: true });
    pressKey({ key: "e", code: "KeyE", shiftKey: true });
    pressKey({ key: "e", code: "KeyE", ctrlKey: true });
    pressKey({ key: "e", code: "KeyE", metaKey: true });

    expect(callback).not.toHaveBeenCalled();
  });

  it("leaves Alt+letter to the browser", () => {
    const callback = vi.fn();
    mountShortcut("e", callback);

    const event = pressKey({ key: "e", code: "KeyE", altKey: true });

    expect(event.defaultPrevented).toBe(false);
  });

  it("fires a Shift combo only without other modifiers", () => {
    const callback = vi.fn();
    mountShortcut("Shift+F", callback);

    pressKey({ key: "F", code: "KeyF", shiftKey: true });
    expect(callback).toHaveBeenCalledTimes(1);

    pressKey({ key: "F", code: "KeyF", shiftKey: true, altKey: true });
    pressKey({ key: "F", code: "KeyF", shiftKey: true, ctrlKey: true });
    pressKey({ key: "F", code: "KeyF", shiftKey: true, metaKey: true });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("fires a shortcut that explicitly binds Alt, and only with Alt", () => {
    const callback = vi.fn();
    mountShortcut("Alt+e", callback);

    pressKey({ key: "e", code: "KeyE" });
    pressKey({ key: "e", code: "KeyE", altKey: true, ctrlKey: true });
    expect(callback).not.toHaveBeenCalled();

    pressKey({ key: "e", code: "KeyE", altKey: true });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("fires any of several bound keys", () => {
    const callback = vi.fn();
    mountShortcut(["?", "Shift+?"], callback);

    pressKey({ key: "?", code: "Slash", shiftKey: true });
    pressKey({ key: "?", code: "Minus" });

    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("fires a key sequence", () => {
    const callback = vi.fn();
    mountShortcut("g+i", callback);

    pressKey({ key: "g", code: "KeyG" });
    pressKey({ key: "i", code: "KeyI" });

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("does not advance a key sequence behind any modifier", () => {
    const callback = vi.fn();
    mountShortcut("g+i", callback);

    pressKey({ key: "g", code: "KeyG", altKey: true });
    pressKey({ key: "i", code: "KeyI", altKey: true });
    pressKey({ key: "g", code: "KeyG", ctrlKey: true });
    pressKey({ key: "i", code: "KeyI", ctrlKey: true });
    pressKey({ key: "g", code: "KeyG", metaKey: true });
    pressKey({ key: "i", code: "KeyI", metaKey: true });

    expect(callback).not.toHaveBeenCalled();
  });
});
