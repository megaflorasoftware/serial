import { CheckIcon } from "lucide-react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@serial/ui";
import type { MouseEventHandler, ReactNode } from "react";
import { Badge } from "~/components/ui/badge";
import { useMediaQuery } from "~/lib/hooks/use-media-query";
import { cn } from "~/lib/utils";

/** How many related names a card previews before collapsing the rest. */
export const MANAGE_CARD_PREVIEW_LIMIT = 4;

/** Below Tailwind's `md` breakpoint the manage lists show cards instead of rows. */
export function useManageCards() {
  return useMediaQuery("(width < 48rem)");
}

export function ManageCardList({ children }: { children: ReactNode }) {
  return <ItemGroup className="gap-2 py-2">{children}</ItemGroup>;
}

function SelectedMark() {
  return (
    <span
      aria-hidden="true"
      className="bg-primary text-primary-foreground pointer-events-none absolute -top-2 -left-2 z-10 grid size-5 place-items-center rounded-full"
    >
      <CheckIcon className="size-3.5" />
    </span>
  );
}

export function ManageCard({
  title,
  selectionLabel,
  selected,
  inactive = false,
  media,
  action,
  onSelect,
  children,
}: {
  title: string;
  selectionLabel: string;
  selected: boolean;
  inactive?: boolean;
  media?: ReactNode;
  action: ReactNode;
  onSelect: MouseEventHandler<HTMLButtonElement>;
  /** Labelled lines, one `ManageCardBadges` per related list. */
  children?: ReactNode;
}) {
  return (
    <Item
      variant="outline"
      className={cn(
        "hover:bg-muted/50 relative isolate items-start gap-x-3 gap-y-2 p-3 text-left",
        selected && "border-primary ring-primary/30 bg-muted/50 ring-1",
      )}
      data-inactive={inactive}
      data-management-selection-row
    >
      <button
        type="button"
        className="focus-visible:ring-ring/50 absolute inset-0 z-0 cursor-pointer rounded-[inherit] outline-none focus-visible:ring-[3px]"
        aria-label={selectionLabel}
        aria-pressed={selected}
        onClick={onSelect}
      />
      {selected && <SelectedMark />}
      {media && (
        <ItemMedia className="pointer-events-none group-data-[inactive=true]/item:opacity-50">
          {media}
        </ItemMedia>
      )}
      <ItemContent className="pointer-events-none min-w-0 gap-0 py-1">
        <ItemTitle className="line-clamp-none w-full group-data-[inactive=true]/item:opacity-50">
          <span className="line-clamp-3 break-words">{title}</span>
        </ItemTitle>
        {inactive && (
          <ItemDescription className="text-xs">Inactive</ItemDescription>
        )}
      </ItemContent>
      {/* A 44px touch area, so a near miss does not select the card. */}
      <ItemActions className="relative z-10 -m-2 h-11 p-2">
        {action}
      </ItemActions>
      {children}
    </Item>
  );
}

export function ManageCardBadges({
  label,
  names,
  variant,
  limit = names.length,
}: {
  label: string;
  names: string[];
  variant: "outline" | "secondary";
  /** Names past the limit collapse into a "+N more" count. */
  limit?: number;
}) {
  if (names.length === 0) return null;

  const hiddenCount = names.length - Math.min(limit, names.length);

  return (
    <div className="pointer-events-none flex min-w-0 basis-full items-baseline gap-2 group-data-[inactive=true]/item:opacity-50">
      <span className="text-muted-foreground w-8 shrink-0 text-xs">
        {label}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {names.slice(0, limit).map((name, index) => (
          <Badge
            key={`${name}-${index}`}
            variant={variant}
            className="max-w-full shrink"
          >
            <span className="truncate">{name}</span>
          </Badge>
        ))}
        {hiddenCount > 0 && (
          <span className="text-muted-foreground px-1 text-xs">
            +{hiddenCount} more
          </span>
        )}
      </div>
    </div>
  );
}
