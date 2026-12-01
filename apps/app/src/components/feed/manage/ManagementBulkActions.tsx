import { Trash2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";

/**
 * Below md the groups share one row when their buttons fit and otherwise take
 * a row each; either way the buttons stretch to fill the row.
 */
const ACTION_GROUP = "flex gap-2 max-md:flex-auto max-md:*:flex-1";

export function ManagementBulkActions({
  selectedCount,
  isAtBottom,
  onClear,
  isClearing,
  onDelete,
  isDeleting,
  children,
}: {
  selectedCount: number;
  isAtBottom: boolean;
  onClear: () => void;
  isClearing?: boolean;
  onDelete: () => void;
  isDeleting: boolean;
  /** The tab's own actions, shown ahead of Clear and Delete. */
  children: ReactNode;
}) {
  if (selectedCount === 0) return null;

  return (
    <div
      className={`bg-background sticky bottom-0 z-10 border-t transition-[border-color] ${
        isAtBottom ? "border-transparent" : "border-border"
      }`}
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4 max-md:flex-wrap max-md:gap-2">
        <div className={ACTION_GROUP}>{children}</div>
        <div className={ACTION_GROUP}>
          <ButtonWithShortcut
            variant="outline"
            onClick={onClear}
            disabled={isClearing}
            shortcut="c"
          >
            Clear
          </ButtonWithShortcut>
          <ButtonWithShortcut
            variant="destructive"
            onClick={onDelete}
            disabled={isDeleting}
            shortcut="d"
          >
            <Trash2Icon size={16} className="mr-2" />
            Delete ({selectedCount})
          </ButtonWithShortcut>
        </div>
      </div>
    </div>
  );
}
