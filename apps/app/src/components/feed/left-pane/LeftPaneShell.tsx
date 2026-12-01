"use client";

import clsx from "clsx";
import { LEFT_PANE_WIDTH } from "./leftPaneLayout";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The card on the left of an article or video page: vertically centred, half
 * the viewport tall, content scrolling inside. The table of contents and the
 * Settings and Appearance panes share it.
 */
export function LeftPaneShell({
  id,
  label,
  title,
  icon: Icon,
  titleAction,
  footer,
  left,
  width = LEFT_PANE_WIDTH,
  revealOnHover = false,
  children,
}: {
  id?: string;
  label: string;
  title: string;
  icon: LucideIcon;
  titleAction?: ReactNode;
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
        <div className="min-h-0 overflow-y-auto p-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-muted-foreground flex items-center gap-2 px-2 py-1.5 text-xs font-medium tracking-wide uppercase">
              <Icon aria-hidden="true" className="size-3.5" />
              {title}
            </div>
            {titleAction}
          </div>
          {children}
        </div>
        {footer && <div className="shrink-0 border-t p-2">{footer}</div>}
      </div>
    </aside>
  );
}
