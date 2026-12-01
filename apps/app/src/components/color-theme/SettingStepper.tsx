"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { KeyboardShortcutDisplay } from "~/components/ButtonWithShortcut";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { cn } from "~/lib/utils";

type StepAction = {
  label: string;
  onClick: () => void;
  disabled: boolean;
  /** Shown as a badge while inline shortcuts are on. */
  shortcut?: string;
};

function StepButton({
  action,
  children,
}: {
  action: StepAction;
  children: ReactNode;
}) {
  return (
    <Button
      variant="outline"
      size="icon"
      className={cn("h-7 w-7", action.shortcut && "relative overflow-visible")}
      aria-label={action.label}
      onClick={action.onClick}
      disabled={action.disabled}
    >
      {action.shortcut && (
        <KeyboardShortcutDisplay
          shortcut={action.shortcut}
          className="-top-2 -right-3"
        />
      )}
      {children}
    </Button>
  );
}

/** A labeled setting changed one step at a time with − and +. */
export function SettingStepper({
  label,
  value,
  decrease,
  increase,
}: {
  label: string;
  value?: ReactNode;
  decrease: StepAction;
  increase: StepAction;
}) {
  return (
    <div className="mt-4 flex items-center justify-between">
      <Label className="font-semibold">{label}</Label>
      <div className="flex items-center gap-2">
        <StepButton action={decrease}>
          <MinusIcon className="h-3 w-3" />
        </StepButton>
        {value}
        <StepButton action={increase}>
          <PlusIcon className="h-3 w-3" />
        </StepButton>
      </div>
    </div>
  );
}
