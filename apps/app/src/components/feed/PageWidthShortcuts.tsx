"use client";

import type { PageWidthKind } from "~/lib/constants/page-widths";
import { usePageWidth } from "~/lib/hooks/usePageWidth";
import { useShortcut } from "~/lib/hooks/useShortcut";

/** `-` and `=` narrow and widen the open page. */
export function PageWidthShortcuts({ kind }: { kind: PageWidthKind }) {
  const { narrow, widen } = usePageWidth(kind);

  useShortcut("-", narrow);
  useShortcut("=", widen);

  return null;
}
