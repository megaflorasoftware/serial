"use client";

import clsx from "clsx";
import {
  LEFT_PANE_POSITION_CLASS_NAME,
  LEFT_PANE_WIDTH,
} from "./leftPaneLayout";
import type { ReactNode } from "react";

/**
 * The card every left pane shows, its content scrolling inside. The table of
 * contents and the Settings and Appearance panes share it.
 */
export function LeftPaneCard({
  footer,
  revealOnHover = false,
  children,
}: {
  /** Stays below the scrolling content. */
  footer?: ReactNode;
  revealOnHover?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={clsx(
        "bg-background/95 border-border flex max-h-full w-full flex-col rounded-lg border shadow-sm backdrop-blur-sm transition-opacity",
        revealOnHover &&
          "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
      )}
    >
      <div className="min-h-0 overflow-y-auto p-2">{children}</div>
      {footer && <div className="shrink-0 px-4 pb-4">{footer}</div>}
    </div>
  );
}

/** A left pane that is always on the page, like the table of contents. */
export function LeftPaneShell({
  label,
  left,
  width = LEFT_PANE_WIDTH,
  revealOnHover,
  children,
}: {
  label: string;
  left: number;
  width?: number;
  revealOnHover?: boolean;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      className={LEFT_PANE_POSITION_CLASS_NAME}
      style={{ left, width }}
    >
      <LeftPaneCard revealOnHover={revealOnHover}>{children}</LeftPaneCard>
    </aside>
  );
}
