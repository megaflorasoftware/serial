import { useLocation } from "@tanstack/react-router";
import { useMemo } from "react";

/** An article (`/read/$id`) or video (`/watch/$id`) page. */
export type ContentPage = { kind: "read" | "watch"; id: string };

const CONTENT_PAGE_PATH = /^\/(read|watch)\/([^/]+)/;

export function parseContentPage(pathname: string): ContentPage | null {
  const match = CONTENT_PAGE_PATH.exec(pathname);
  if (!match) return null;
  return { kind: match[1] as ContentPage["kind"], id: match[2]! };
}

export function useContentPage(): ContentPage | null {
  const pathname = useLocation({ select: (location) => location.pathname });
  return useMemo(() => parseContentPage(pathname), [pathname]);
}
