import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { Input } from "~/components/ui/input";

/**
 * Sticky search and select-all bar above a manage list. Below `md` the
 * Deselect All button lives in the bulk bar, next to the selection count.
 */
export function ManageToolbar({
  placeholder,
  searchQuery,
  onSearchChange,
  isScrolled,
  allSelected,
  hasSelection,
  onSelectAll,
  onDeselectAll,
}: {
  placeholder: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  isScrolled: boolean;
  allSelected: boolean;
  hasSelection: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
}) {
  return (
    <div
      className={`bg-background sticky top-0 z-10 border-b transition-[border-color] ${
        isScrolled ? "border-border" : "border-transparent"
      }`}
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-6 py-4 md:gap-4">
        <Input
          placeholder={placeholder}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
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
            onClick={onDeselectAll}
            disabled={!hasSelection}
            shortcut="esc"
            className="hidden md:inline-flex"
          >
            Deselect All
          </ButtonWithShortcut>
        </div>
      </div>
    </div>
  );
}
