"use client";

import { ResponsiveDropdown } from "../ui/responsive-dropdown";
import { AppearanceTabs } from "./AppearanceTabs";
import type { PageWidthKind } from "~/lib/constants/page-widths";
import type React from "react";

/** Appearance in a dropdown, or a drawer on phones, opened by `children`. */
export function AppearanceDropdown({
  children,
  kind,
}: {
  children: React.ReactNode;
  kind?: PageWidthKind;
}) {
  return (
    <ResponsiveDropdown trigger={children} side="right" flush>
      <AppearanceTabs kind={kind} />
    </ResponsiveDropdown>
  );
}
