// @vitest-environment jsdom

import { getDefaultStore } from "jotai";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InlineShortcutsListener } from "~/components/InlineShortcutsListener";
import { flagAtoms } from "~/lib/hooks/useFlagState";

const dialog = vi.hoisted(() => ({ open: null as string | null }));

vi.mock("~/components/feed/dialogStore", () => ({
  useDialogStore: (selector: (store: { dialog: string | null }) => unknown) =>
    selector({ dialog: dialog.open }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const STORAGE_KEY = "serial-flag-display-inline-shortcuts";
const roots: Array<ReturnType<typeof createRoot>> = [];

function mountListener() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(createElement(InlineShortcutsListener));
  });
}

function pressKey(init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function inlineShortcuts() {
  return getDefaultStore().get(flagAtoms.INLINE_SHORTCUTS);
}

function focusTextInput() {
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
}

beforeEach(() => {
  dialog.open = null;
  localStorage.clear();
  act(() => {
    getDefaultStore().set(flagAtoms.INLINE_SHORTCUTS, "hide-shortcuts");
  });
  mountListener();
});

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
});

describe("InlineShortcutsListener", () => {
  it("flips and saves the setting on ?", () => {
    const event = pressKey({ key: "?", code: "Slash", shiftKey: true });

    expect(inlineShortcuts()).toBe("show-shortcuts");
    expect(localStorage.getItem(STORAGE_KEY)).toBe('"show-shortcuts"');
    expect(event.defaultPrevented).toBe(true);

    pressKey({ key: "?", code: "Slash", shiftKey: true });

    expect(inlineShortcuts()).toBe("hide-shortcuts");
    expect(localStorage.getItem(STORAGE_KEY)).toBe('"hide-shortcuts"');
  });

  it("flips on ? where the layout types it without Shift", () => {
    pressKey({ key: "?", code: "Minus" });

    expect(inlineShortcuts()).toBe("show-shortcuts");
  });

  it("flips on Ctrl+/ and Cmd+/, with or without Shift", () => {
    pressKey({ key: "/", code: "Slash", ctrlKey: true });
    expect(inlineShortcuts()).toBe("show-shortcuts");

    pressKey({ key: "/", code: "Slash", metaKey: true });
    expect(inlineShortcuts()).toBe("hide-shortcuts");

    // German layout: `/` is Shift+7
    pressKey({ key: "/", code: "Digit7", ctrlKey: true, shiftKey: true });
    expect(inlineShortcuts()).toBe("show-shortcuts");
  });

  it("leaves ? to text inputs but flips on Ctrl+/ there", () => {
    focusTextInput();

    pressKey({ key: "?", code: "Slash", shiftKey: true });
    expect(inlineShortcuts()).toBe("hide-shortcuts");

    pressKey({ key: "/", code: "Slash", ctrlKey: true });
    expect(inlineShortcuts()).toBe("show-shortcuts");
  });

  it("flips while a dialog is open", () => {
    act(() => {
      for (const root of roots.splice(0)) root.unmount();
    });
    dialog.open = "add-feed";
    mountListener();

    pressKey({ key: "?", code: "Slash", shiftKey: true });

    expect(inlineShortcuts()).toBe("show-shortcuts");
  });

  it("does not flip on Alt", () => {
    pressKey({ key: "Alt", code: "AltLeft", altKey: true });
    pressKey({ key: "?", code: "Slash", shiftKey: true, altKey: true });

    expect(inlineShortcuts()).toBe("hide-shortcuts");
  });
});
