import { ArticlesTab } from "./ArticlesTab";
import { DesignTab } from "./DesignTab";
import { VideosTab } from "./VideosTab";
import type { PageWidthKind } from "~/lib/constants/page-widths";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

const MEDIA_TABS: Record<PageWidthKind, { value: string; label: string }> = {
  article: { value: "articles", label: "Articles" },
  video: { value: "videos", label: "Videos" },
  verticalVideo: { value: "shorts", label: "Shorts" },
};

// Away from an article or video, Shorts has nothing to show a short with.
const UNTIED_MEDIA: PageWidthKind[] = ["video", "article"];

function MediaTab({ kind }: { kind: PageWidthKind }) {
  return kind === "article" ? <ArticlesTab /> : <VideosTab kind={kind} />;
}

// The tabs run edge to edge along the top of whatever holds them, each
// with an underline while it is open. At the edges there is no room for a
// focus ring outside the tab, so it is drawn inside.
const TAB_CLASS_NAME =
  "h-full rounded-none after:inset-x-3 after:-bottom-px focus-visible:ring-inset focus-visible:-outline-offset-1";

/**
 * Every appearance setting, or, on an article or video page (`kind`), Design
 * and that page's own tab, opened on it. It pads itself, so its container
 * adds none.
 */
export function AppearanceTabs({ kind }: { kind?: PageWidthKind }) {
  const media = kind ? [kind] : UNTIED_MEDIA;

  return (
    <Tabs defaultValue={kind ? MEDIA_TABS[kind].value : "design"}>
      <TabsList variant="line" className="flex h-10 w-full gap-0 border-b p-0">
        <TabsTrigger value="design" className={TAB_CLASS_NAME}>
          Design
        </TabsTrigger>
        {media.map((mediaKind) => (
          <TabsTrigger
            key={mediaKind}
            value={MEDIA_TABS[mediaKind].value}
            className={TAB_CLASS_NAME}
          >
            {MEDIA_TABS[mediaKind].label}
          </TabsTrigger>
        ))}
      </TabsList>
      {/* The other tabs' first control brings this top space itself. */}
      <TabsContent value="design" className="px-4 pt-2 pb-4">
        <DesignTab />
      </TabsContent>
      {media.map((mediaKind) => (
        <TabsContent
          key={mediaKind}
          value={MEDIA_TABS[mediaKind].value}
          className="px-4 pb-4"
        >
          <MediaTab kind={mediaKind} />
        </TabsContent>
      ))}
    </Tabs>
  );
}
