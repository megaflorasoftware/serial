"use client";

import { useLayoutEffect, useState } from "react";
import type { LeftPane } from "~/lib/data/atoms";
import { getScrollContainer } from "~/lib/scroll";

/** The width every left pane takes when nothing beside it constrains it. */
export const LEFT_PANE_WIDTH = 264;

/** Settings and Appearance are panes from here up and keep their phone sheet and drawer below. */
export const LEFT_PANE_MEDIA_QUERY = "(min-width: 640px)";

/**
 * Where every left pane sits: vertically centred, half the viewport tall,
 * lined up with Home (`left` is measured).
 */
export const LEFT_PANE_POSITION_CLASS_NAME =
  "group fixed inset-y-0 z-10 my-auto flex h-[50svh] items-center";

/** The id of a Settings or Appearance pane, for the button that toggles it. */
export function leftPaneId(pane: LeftPane) {
  return `left-pane-${pane}`;
}

/** The element whose left edge every left pane lines up with (Home on content pages). */
export function getLeftBoundaryElement() {
  return document.querySelector<HTMLElement>(
    "[data-serial-reader-left-boundary]",
  );
}

export function measureLeftBoundary(
  scrollContainer: HTMLElement,
  boundaryElement = getLeftBoundaryElement(),
) {
  return (
    boundaryElement?.getBoundingClientRect().left ??
    scrollContainer.getBoundingClientRect().left + 24
  );
}

/** The left edge of a pane that floats over the page, kept in step with the layout. */
export function useLeftPaneLeft() {
  const [left, setLeft] = useState<number | null>(() =>
    typeof document === "undefined"
      ? null
      : Math.round(measureLeftBoundary(getScrollContainer())),
  );

  useLayoutEffect(() => {
    const scrollContainer = getScrollContainer();
    const update = () =>
      setLeft(Math.round(measureLeftBoundary(scrollContainer)));

    update();
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(scrollContainer);
    window.addEventListener("resize", update);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  return left;
}
