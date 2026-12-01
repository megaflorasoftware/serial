import { useEffect, useEffectEvent } from "react";
import { doesAnyFormElementHaveFocus } from "~/lib/doesAnyFormElementHaveFocus";
import { useCanMutate } from "~/lib/data/offline-mutations";

export function useFeedManagementShortcuts({
  onEscape,
  onSelectAll,
  onEdit,
  onClear,
  onDelete,
  onRevalidate,
  isDialogOpen,
  hasSelection,
}: {
  onEscape: () => void;
  onSelectAll: () => void;
  onEdit: () => void;
  onClear: () => void;
  onDelete: () => void;
  /** Only pages that revalidate a selection pass it. */
  onRevalidate?: () => void;
  isDialogOpen: boolean;
  hasSelection: boolean;
}) {
  const canMutate = useCanMutate();
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (doesAnyFormElementHaveFocus()) return;

    const target = event.target as HTMLElement;
    const isInDialog = target.closest('[role="dialog"]') !== null;

    switch (event.key) {
      case "Escape":
        if (!isDialogOpen && !isInDialog) {
          onEscape();
        }
        break;
      case "s":
        if (!isDialogOpen) {
          onSelectAll();
        }
        break;
      case "e":
        if (canMutate && !isDialogOpen && hasSelection) {
          onEdit();
        }
        break;
      case "c":
        if (canMutate && !isDialogOpen && hasSelection) {
          onClear();
        }
        break;
      case "d":
        if (canMutate && !isDialogOpen && hasSelection) {
          onDelete();
        }
        break;
      case "r":
        if (onRevalidate && canMutate && !isDialogOpen && hasSelection) {
          onRevalidate();
        }
        break;
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
