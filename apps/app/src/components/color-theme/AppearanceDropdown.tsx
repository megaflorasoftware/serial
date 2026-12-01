"use client";

import { ResponsiveDropdown } from "../ui/responsive-dropdown";
import { AppearanceTabs } from "./AppearanceTabs";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import type React from "react";

/** Appearance in a dropdown, or a drawer on phones, opened by `children`. */
export function AppearanceDropdown({
  children,
  kind,
}: {
  children: React.ReactNode;
  kind?: ContentPage["kind"];
}) {
  return (
    <ResponsiveDropdown trigger={children} side="right">
      <AppearanceTabs kind={kind} />
    </ResponsiveDropdown>
  );
}
