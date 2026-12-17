"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

type ScrollExtent = Pick<
  HTMLElement,
  "scrollLeft" | "scrollWidth" | "clientWidth"
>;

/** The sides of a scroll region with content hidden past them, as `start`, `end` or both. */
export function hiddenSides(region: ScrollExtent) {
  const hidden = region.scrollWidth - region.clientWidth;
  // A right-to-left region counts its scroll position down from zero.
  const scrolled = Math.abs(region.scrollLeft);
  return [scrolled > 1 && "start", hidden - scrolled > 1 && "end"]
    .filter(Boolean)
    .join(" ");
}

/**
 * A table's own sideways scroll region, so a wide table never widens the
 * reading column. The outer element keeps the column's box and is the table's
 * one navigation stop; the region inside it reaches through the column's side
 * padding and fades each side that has table hidden past it.
 */
export function ReaderTableRegion({ children }: { children: ReactNode }) {
  const regionRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState("");

  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    // An observer reports once when it starts, which is the first measurement.
    const observer = new ResizeObserver(() => setFade(hiddenSides(region)));
    observer.observe(region);
    // The table changes width without its region doing so.
    if (region.firstElementChild) observer.observe(region.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div data-reader-table data-article-block="">
      <div
        ref={regionRef}
        data-reader-table-region
        data-reader-table-fade={fade || undefined}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- An overflowing table must be scrollable with the keyboard.
        tabIndex={0}
        role="region"
        aria-label="Table"
        onScroll={(event) => setFade(hiddenSides(event.currentTarget))}
      >
        {children}
      </div>
    </div>
  );
}
