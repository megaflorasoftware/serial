"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";

/** A header button: icon, label from `md`, shortcut badge. */
export function HeaderButton({
  label,
  icon: Icon,
  ...props
}: Omit<ComponentProps<typeof ButtonWithShortcut>, "children"> & {
  label: string;
  icon: LucideIcon;
}) {
  return (
    <ButtonWithShortcut
      aria-label={label}
      size="icon"
      variant="outline"
      {...props}
    >
      <Icon size={16} />
      <span className="hidden pl-1 md:block">{label}</span>
    </ButtonWithShortcut>
  );
}
