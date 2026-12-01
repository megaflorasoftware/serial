import type * as React from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

/**
 * Sticky search and select-all bar above a manage list. On a phone Deselect
 * All moves to the bulk bar so the search input keeps its width.
 */
export function ManagementToolbar({
  isScrolled,
  searchPlaceholder,
  searchQuery,
  onSearchQueryChange,
  allSelected,
  selectedCount,
  onSelectAll,
  onDeselectAll,
}: {
  isScrolled: boolean;
  searchPlaceholder: string;
  searchQuery: string;
  onSearchQueryChange: (searchQuery: string) => void;
  allSelected: boolean;
  selectedCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
}) {
  return (
    <div
      className={cn(
        // Row checkboxes, switches and edit buttons sit at z-10 and come later
        // in the page, so the bar needs a higher layer for them to scroll under.
        "bg-background sticky top-0 z-20 border-b transition-[border-color]",
        isScrolled ? "border-border" : "border-transparent",
      )}
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-6 py-4 max-md:gap-2">
        <Input
          placeholder={searchPlaceholder}
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          className="flex-1"
        />
        <div className="flex gap-2">
          <ButtonWithShortcut
            variant="outline"
            onClick={onSelectAll}
            disabled={allSelected}
            shortcut="s"
          >
            Select All
          </ButtonWithShortcut>
          <ButtonWithShortcut
            variant="outline"
            className="max-md:hidden"
            onClick={onDeselectAll}
            disabled={selectedCount === 0}
            shortcut="esc"
          >
            Deselect All
          </ButtonWithShortcut>
        </div>
      </div>
    </div>
  );
}

/**
 * Sticky bar of bulk actions for the current selection. On a phone it gains a
 * status line with the selection count and Deselect All, and the action
 * groups share one row beneath it.
 */
export function ManagementBulkBar({
  isAtBottom,
  selectedCount,
  onDeselectAll,
  children,
}: {
  isAtBottom: boolean;
  selectedCount: number;
  onDeselectAll: () => void;
  children: React.ReactNode;
}) {
  if (selectedCount === 0) return null;

  return (
    <div
      className={cn(
        // Same layer as the toolbar, so row controls never show through it.
        "bg-background sticky bottom-0 z-20 border-t transition-[border-color]",
        isAtBottom ? "border-transparent" : "border-border",
      )}
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4 max-md:flex-wrap max-md:gap-2 max-md:py-3">
        <div className="flex w-full items-center justify-between md:hidden">
          <span className="text-sm font-medium">{selectedCount} selected</span>
          <Button variant="ghost" size="sm" onClick={onDeselectAll}>
            Deselect All
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** One side of the bulk bar; on a phone its buttons stretch to fill the row. */
export function ManagementBulkActions({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2 max-md:flex-auto max-md:*:flex-1 max-md:*:px-2">
      {children}
    </div>
  );
}
