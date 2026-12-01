"use client";

import { ResponsiveDropdown } from "../ui/responsive-dropdown";
import { AppearanceTabs } from "./AppearanceTabs";
import type { AppearanceTab } from "./AppearanceTabs";
import type React from "react";

/** Appearance in a dropdown, or a drawer on phones, opened by `children`. */
export function AppearanceDropdown({
  children,
  defaultTab,
}: {
  children: React.ReactNode;
  defaultTab?: AppearanceTab;
}) {
  return (
    <ResponsiveDropdown trigger={children} side="right">
      <AppearanceTabs defaultTab={defaultTab} />
    </ResponsiveDropdown>
  );
}
