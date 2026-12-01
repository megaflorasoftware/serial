"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { pageWidthMaxWidth } from "~/lib/constants/page-widths";

/**
 * The reader column every `/read` surface shares: the article Page Width, the
 * source row above the article, and the sticky action bar below it.
 */
export function ReaderLayout({
  source,
  actions,
  barsHidden = false,
  children,
}: {
  source: ReactNode;
  actions?: ReactNode;
  barsHidden?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="mx-auto grid h-full w-full grid-cols-1 place-items-center"
      style={{ maxWidth: pageWidthMaxWidth("article") }}
    >
      <div
        data-reader-source
        className="mb-4 flex w-full items-center gap-3 px-6 sm:pt-6"
      >
        {source}
      </div>
      {children}
      {actions ? (
        <div
          className={clsx(
            "sticky inset-x-0 bottom-0 left-0 grid place-items-center transition-transform duration-300",
            barsHidden && "translate-y-full",
          )}
        >
          {actions}
        </div>
      ) : null}
    </div>
  );
}
