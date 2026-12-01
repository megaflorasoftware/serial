import { PencilIcon } from "lucide-react";
import { useState } from "react";
import { FeedRowBadges } from "./FeedRowControls";
import type * as React from "react";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { ControlledResponsiveDialog } from "~/components/ui/responsive-dropdown";
import { useIsMobile } from "~/hooks/use-mobile";

/**
 * A manage row selects when pressed. On a phone the checkbox selects instead
 * and pressing the row opens its details sheet.
 */
export function useManagementRowDetails(
  selectRow: (id: number, event?: { shiftKey?: boolean }) => void,
) {
  const rowOpensDetails = useIsMobile();
  // The id outlives `open` so the sheet keeps its content while it closes.
  const [details, setDetails] = useState<{ id: number; open: boolean }>();

  return {
    rowOpensDetails,
    detailsId: details?.id,
    isDetailsOpen: rowOpensDetails && details?.open === true,
    closeDetails: () =>
      setDetails((current) => current && { ...current, open: false }),
    pressRow: (id: number, event?: { shiftKey?: boolean }) => {
      if (rowOpensDetails) {
        setDetails({ id, open: true });
      } else {
        selectRow(id, event);
      }
    },
  };
}

/**
 * Bottom sheet holding everything a phone-width manage row summarises: the
 * full name, each attachment, and the way into the item's edit dialog.
 */
export function ManagementDetailsSheet({
  open,
  onClose,
  title,
  description,
  onEdit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <ControlledResponsiveDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={title}
      // A long name wraps; from `sm` it stops short of the dialog's close
      // button, which is pinned to the header's right edge.
      titleClassName="leading-snug sm:pr-8"
      description={description}
      footer={
        <Button variant="outline" className="w-full" onClick={onEdit}>
          <PencilIcon size={16} className="mr-2" />
          Edit
        </Button>
      }
    >
      <div className="grid gap-4">{children}</div>
    </ControlledResponsiveDialog>
  );
}

/** A labelled group of badges in the details sheet, or its empty state. */
export function ManagementDetailsSection({
  label,
  ids,
  namesMap,
  variant,
}: {
  label: string;
  ids: number[];
  namesMap: Map<number, string>;
  variant: "outline" | "secondary";
}) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      {ids.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No {label.toLowerCase()}
        </p>
      ) : (
        <FeedRowBadges
          ids={ids}
          namesMap={namesMap}
          variant={variant}
          keyPrefix={label}
          badgeClassName="max-w-full shrink justify-start text-left whitespace-normal"
        />
      )}
    </div>
  );
}
