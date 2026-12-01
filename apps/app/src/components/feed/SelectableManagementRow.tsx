import type { MouseEventHandler, ReactNode } from "react";

interface SelectableManagementRowProps {
  title: string;
  selectionLabel: string;
  selected: boolean;
  leading: ReactNode;
  /** Badges describing the row. Below md they wrap under the title. */
  details?: ReactNode;
  action: ReactNode;
  onSelect: MouseEventHandler<HTMLButtonElement>;
}

export function SelectableManagementRow({
  title,
  selectionLabel,
  selected,
  leading,
  details,
  action,
  onSelect,
}: SelectableManagementRowProps) {
  return (
    <div
      className="hover:bg-muted/50 relative flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-left transition-colors"
      data-management-selection-row
    >
      <button
        type="button"
        className="focus-visible:ring-ring/50 absolute inset-0 z-0 cursor-pointer rounded-[inherit] outline-none focus-visible:ring-[3px]"
        aria-label={selectionLabel}
        aria-pressed={selected}
        onClick={onSelect}
      />
      <div className="relative z-10 shrink-0">{leading}</div>
      <div className="pointer-events-none flex min-w-0 flex-1 flex-col gap-1.5 md:contents">
        <span className="line-clamp-1 max-md:line-clamp-2 max-md:text-sm max-md:leading-snug max-md:font-medium md:flex-1">
          {title}
        </span>
        {details && (
          <div className="flex flex-wrap items-center gap-3 max-md:gap-1 max-md:empty:hidden">
            {details}
          </div>
        )}
      </div>
      <div className="relative z-10 shrink-0">{action}</div>
    </div>
  );
}
