"use client";

import { SettingStepper } from "./SettingStepper";
import type { PageWidthKind } from "~/lib/constants/page-widths";
import { usePageWidth, usePageWidthKind } from "~/lib/hooks/usePageWidth";

export function PageWidthControl({ kind }: { kind: PageWidthKind }) {
  const { canNarrow, canWiden, narrow, widen } = usePageWidth(kind);
  // `-` and `=` change the open page's width, so only its row shows them.
  const hasShortcuts = usePageWidthKind() === kind;

  // Phones are narrower than every width, as the old header −/+ assumed.
  return (
    <div className="hidden sm:block">
      <SettingStepper
        label="Page Width"
        decrease={{
          label: "Narrower page",
          onClick: narrow,
          disabled: !canNarrow,
          shortcut: hasShortcuts ? "-" : undefined,
        }}
        increase={{
          label: "Wider page",
          onClick: widen,
          disabled: !canWiden,
          shortcut: hasShortcuts ? "+" : undefined,
        }}
      />
    </div>
  );
}
