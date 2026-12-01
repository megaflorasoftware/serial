import { Trash2Icon, XIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

/**
 * Sticky bar of bulk actions for the current selection. Below `md` it leads
 * with the selection count and the actions share one full-width row.
 */
export function ManageBulkBar({
  selectedCount,
  isAtBottom,
  onDeselectAll,
  leading,
  trailing,
}: {
  selectedCount: number;
  isAtBottom: boolean;
  onDeselectAll: () => void;
  leading: ReactNode;
  trailing: ReactNode;
}) {
  return (
    <div
      className={`bg-background sticky bottom-0 z-10 border-t transition-[border-color] ${
        isAtBottom ? "border-transparent" : "border-border"
      }`}
    >
      <div className="mx-auto max-w-3xl px-6 py-3 md:py-4">
        <div className="mb-2 -ml-2 flex items-center gap-1 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Deselect All"
            onClick={onDeselectAll}
          >
            <XIcon size={16} />
          </Button>
          <p className="text-sm font-medium" aria-live="polite">
            {selectedCount} selected
          </p>
        </div>
        <div className="flex items-center gap-2 md:justify-between">
          <div className="contents md:flex md:gap-2">{leading}</div>
          <div className="contents md:flex md:gap-2">{trailing}</div>
        </div>
      </div>
    </div>
  );
}

export function BulkActionButton({
  className,
  ...props
}: ComponentProps<typeof ButtonWithShortcut>) {
  return (
    <ButtonWithShortcut
      className={cn("flex-auto px-2 md:flex-initial md:px-4", className)}
      {...props}
    />
  );
}

export function BulkDeleteButton({
  selectedCount,
  ...props
}: Omit<ComponentProps<typeof BulkActionButton>, "shortcut" | "variant"> & {
  selectedCount: number;
}) {
  return (
    <BulkActionButton variant="destructive" shortcut="d" {...props}>
      <Trash2Icon size={16} className="mr-2 hidden md:block" />
      <span className="md:hidden">Delete</span>
      <span className="hidden md:inline">Delete ({selectedCount})</span>
    </BulkActionButton>
  );
}
