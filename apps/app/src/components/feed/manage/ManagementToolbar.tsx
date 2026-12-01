import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

/**
 * Below md the two selection buttons share one cell and only the one that
 * applies is visible, so the search input keeps a readable, stable width.
 */
const SELECTION_BUTTON_CELL = "max-md:col-start-1 max-md:row-start-1";

export function ManagementToolbar({
  searchPlaceholder,
  searchQuery,
  onSearchQueryChange,
  allSelected,
  hasSelection,
  onSelectAll,
  onDeselectAll,
  isScrolled,
}: {
  searchPlaceholder: string;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  allSelected: boolean;
  hasSelection: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  isScrolled: boolean;
}) {
  return (
    <div
      className={`bg-background sticky top-0 z-10 border-b transition-[border-color] max-md:z-20 ${
        isScrolled ? "border-border" : "border-transparent"
      }`}
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-6 py-4">
        <Input
          placeholder={searchPlaceholder}
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          className="flex-1"
        />
        <div className="flex gap-2 max-md:grid">
          <ButtonWithShortcut
            variant="outline"
            onClick={onSelectAll}
            disabled={allSelected}
            shortcut="s"
            className={cn(
              SELECTION_BUTTON_CELL,
              hasSelection && "max-md:invisible",
            )}
          >
            Select All
          </ButtonWithShortcut>
          <ButtonWithShortcut
            variant="outline"
            onClick={onDeselectAll}
            disabled={!hasSelection}
            shortcut="esc"
            className={cn(
              SELECTION_BUTTON_CELL,
              !hasSelection && "max-md:invisible",
            )}
          >
            Deselect All
          </ButtonWithShortcut>
        </div>
      </div>
    </div>
  );
}
