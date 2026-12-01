import { ChevronRightIcon } from "lucide-react";
import type * as React from "react";
import { Checkbox } from "~/components/ui/checkbox";

/** Joins the non-zero counts of a row's attachments: "2 tags · 1 view". */
export function summarizeCounts(
  counts: Array<[count: number, singular: string]>,
) {
  return counts
    .filter(([count]) => count > 0)
    .map(([count, singular]) => `${count} ${singular}${count === 1 ? "" : "s"}`)
    .join(" · ");
}

/**
 * Phone-width stand-in for a manage row's badges and controls. The chevron
 * marks that the row opens its details sheet.
 */
export function ManagementRowSummary({ children }: { children?: string }) {
  return (
    <span className="text-muted-foreground flex items-center gap-1 text-xs whitespace-nowrap">
      {children}
      <ChevronRightIcon size={16} className="-mr-1 opacity-60" />
    </span>
  );
}

/**
 * Selection checkbox for a manage row. On a phone the row itself opens the
 * details sheet, so the checkbox claims the row's whole leading edge as its
 * touch target.
 */
export function ManagementSelectionCheckbox({
  id,
  onClick,
  ...props
}: React.ComponentProps<typeof Checkbox> & { id: string }) {
  return (
    <label
      htmlFor={id}
      className="max-md:-my-2 max-md:-mr-3 max-md:-ml-3 max-md:flex max-md:min-h-11 max-md:items-center max-md:px-3 md:contents"
    >
      <Checkbox
        id={id}
        {...props}
        onClick={(event) => {
          event.stopPropagation();
          onClick?.(event);
        }}
      />
    </label>
  );
}
