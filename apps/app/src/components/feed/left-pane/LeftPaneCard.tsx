"use client";

import clsx from "clsx";
import type { ReactNode } from "react";

/**
 * The card every left pane shows, its content scrolling inside. The table of
 * contents and the Settings and Appearance panes share it.
 */
export function LeftPaneCard({
  footer,
  revealOnHover = false,
  flush = false,
  children,
}: {
  /** Stays below the scrolling content. */
  footer?: ReactNode;
  revealOnHover?: boolean;
  /** The content pads itself, so parts of it can reach the card's edges. */
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={clsx(
        "bg-background/95 border-border flex max-h-full w-full flex-col rounded-lg border shadow-sm backdrop-blur-sm transition-opacity",
        revealOnHover &&
          "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
        // The card's corners round off whatever reaches them.
        flush && "overflow-hidden",
      )}
    >
      <div className={clsx("min-h-0 overflow-y-auto", !flush && "p-2")}>
        {children}
      </div>
      {footer && <div className="shrink-0 px-4 pb-4">{footer}</div>}
    </div>
  );
}
