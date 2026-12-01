import type { ComponentProps } from "react";
import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

/**
 * Badge shown on a management row. Below md, where badges stack under the
 * row's name, a badge longer than the row truncates instead of overflowing.
 */
export function ManagementRowBadge({
  className,
  ...props
}: ComponentProps<typeof Badge>) {
  return (
    <Badge
      className={cn(
        "max-md:block max-md:max-w-full max-md:truncate",
        className,
      )}
      {...props}
    />
  );
}
