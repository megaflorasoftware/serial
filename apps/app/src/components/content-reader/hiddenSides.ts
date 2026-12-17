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
