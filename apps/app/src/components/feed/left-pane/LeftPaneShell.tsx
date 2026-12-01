"use client";

import clsx from "clsx";
import { LEFT_PANE_WIDTH } from "./leftPaneLayout";
import type { ReactNode } from "react";

/**
 * The card on the left of an article or video page: vertically centred, half
 * the viewport tall, content scrolling inside. The table of contents and the
 * Settings and Appearance panes share it.
 */
export function LeftPaneShell({
  id,
  label,
  footer,
  left,
  width = LEFT_PANE_WIDTH,
  revealOnHover = false,
  children,
}: {
  id?: string;
  label: string;
  /** Stays below the scrolling content. */
  footer?: ReactNode;
  left: number;
  width?: number;
  revealOnHover?: boolean;
  children: ReactNode;
}) {
  return (
    <aside
      id={id}
      aria-label={label}
      className="group fixed top-1/2 z-10 flex h-[50svh] -translate-y-1/2 items-center"
      style={{ left, width }}
    >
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
    </aside>
  );
}
