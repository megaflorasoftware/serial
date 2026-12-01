"use client";

import { useMutation } from "@tanstack/react-query";
import { atom, useAtom } from "jotai";
import type { PageWidthKind } from "~/lib/constants/page-widths";
import {
  CONTENT_PLATFORM,
  isTextPlatform,
  isVideoPlatform,
} from "~/lib/content/descriptor";
import {
  DEFAULT_PAGE_WIDTH_STEPS,
  PAGE_WIDTH_CSS_VARIABLES,
  PAGE_WIDTHS,
} from "~/lib/constants/page-widths";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useCanMutate } from "~/lib/data/offline-mutations";
import { useFeedItemValue } from "~/lib/data/store";
import { useContentPage } from "~/lib/hooks/useContentPage";
import { useShortcut } from "~/lib/hooks/useShortcut";
import { orpc } from "~/lib/orpc";

/**
 * Which Page Width the open page uses. An item still loading takes its
 * route's (article on `/read`, video on `/watch`); Nebula plays on its own
 * site, so its page has none.
 */
export function usePageWidthKind(): PageWidthKind | null {
  const page = useContentPage();
  const id = page?.id ?? "";
  const feedItem = useFeedItemValue(id);
  const bookmark = useBookmarkValue(id);
  const platform = feedItem?.platform ?? bookmark?.platform;
  const orientation = feedItem?.orientation ?? bookmark?.orientation;

  if (!page) return null;
  if (!platform) return page.kind === "read" ? "article" : "video";
  if (isVideoPlatform(platform)) {
    if (platform === CONTENT_PLATFORM.NEBULA) return null;
    return orientation === "vertical" ? "verticalVideo" : "video";
  }
  return isTextPlatform(platform) ? "article" : null;
}

// Steps changed this session; until a kind changes, its saved width is the
// one the server put on `:root`.
const changedStepsAtom = atom<Partial<Record<PageWidthKind, number>>>({});

function readSavedStep(kind: PageWidthKind) {
  if (typeof document === "undefined") return DEFAULT_PAGE_WIDTH_STEPS[kind];
  const width = getComputedStyle(document.documentElement)
    .getPropertyValue(PAGE_WIDTH_CSS_VARIABLES[kind])
    .trim();
  const step = PAGE_WIDTHS[kind].indexOf(width);
  return step === -1 ? DEFAULT_PAGE_WIDTH_STEPS[kind] : step;
}

/** Narrows or widens one kind's page, applying at once and saving it. */
export function usePageWidth(kind: PageWidthKind) {
  const canMutate = useCanMutate();
  const [changedSteps, setChangedSteps] = useAtom(changedStepsAtom);
  const { mutate: savePageWidth } = useMutation(
    orpc.userConfig.setPageWidth.mutationOptions(),
  );
  const step = changedSteps[kind] ?? readSavedStep(kind);
  const lastStep = PAGE_WIDTHS[kind].length - 1;

  const moveTo = (next: number) => {
    if (!canMutate || next < 0 || next > lastStep) return;
    setChangedSteps((steps) => ({ ...steps, [kind]: next }));
    document.documentElement.style.setProperty(
      PAGE_WIDTH_CSS_VARIABLES[kind],
      PAGE_WIDTHS[kind][next]!,
    );
    savePageWidth({ kind, step: next });
  };

  return {
    canNarrow: canMutate && step > 0,
    canWiden: canMutate && step < lastStep,
    narrow: () => moveTo(step - 1),
    widen: () => moveTo(step + 1),
  };
}

/** `-` and `=` narrow and widen the open page. */
export function usePageWidthShortcuts() {
  const kind = usePageWidthKind();
  const { narrow, widen } = usePageWidth(kind ?? "article");

  useShortcut("-", () => {
    if (kind) narrow();
  });
  useShortcut("=", () => {
    if (kind) widen();
  });
}
