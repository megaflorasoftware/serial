import type { MouseEventHandler, ReactNode } from "react";
import { cn } from "~/lib/utils";

interface SelectableManagementRowProps {
  title: string;
  rowLabel: string;
  /** Omitted when pressing the row does something other than select it. */
  selected?: boolean;
  leading: ReactNode;
  /** Replaces `details` and `action` below `md`, keeping the row one line. */
  summary?: ReactNode;
  details?: ReactNode;
  action: ReactNode;
  onPress: MouseEventHandler<HTMLButtonElement>;
}

export function SelectableManagementRow({
  title,
  rowLabel,
  selected,
  leading,
  summary,
  details,
  action,
  onPress,
}: SelectableManagementRowProps) {
  return (
    <div
      className={cn(
        "hover:bg-muted/50 relative flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-left transition-colors",
        summary && "max-md:min-h-11 max-md:py-2",
      )}
      data-management-selection-row
    >
      <button
        type="button"
        className="focus-visible:ring-ring/50 absolute inset-0 z-0 cursor-pointer rounded-[inherit] outline-none focus-visible:ring-[3px]"
        aria-label={rowLabel}
        aria-pressed={selected}
        onClick={onPress}
      />
      <div className="relative z-10 shrink-0">{leading}</div>
      <span
        className={cn(
          "pointer-events-none line-clamp-1 flex-1",
          summary && "max-md:block max-md:truncate",
        )}
      >
        {title}
      </span>
      {summary && (
        <div className="pointer-events-none shrink-0 md:hidden">{summary}</div>
      )}
      {details && (
        <div className={cn("pointer-events-none", summary && "max-md:hidden")}>
          {details}
        </div>
      )}
      <div className={cn("relative z-10 shrink-0", summary && "max-md:hidden")}>
        {action}
      </div>
    </div>
  );
}
