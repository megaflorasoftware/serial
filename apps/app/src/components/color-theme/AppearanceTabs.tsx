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

/**
 * Every appearance setting, or, on an article or video page (`kind`), Design
 * and that page's own tab, opened on it.
 */
export function AppearanceTabs({ kind }: { kind?: PageWidthKind }) {
  const media = kind ? [kind] : UNTIED_MEDIA;

  return (
    <Tabs defaultValue={kind ? MEDIA_TABS[kind].value : "design"}>
      <TabsList className="w-full">
        <TabsTrigger value="design">Design</TabsTrigger>
        {media.map((mediaKind) => (
          <TabsTrigger key={mediaKind} value={MEDIA_TABS[mediaKind].value}>
            {MEDIA_TABS[mediaKind].label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="design">
        <DesignTab />
      </TabsContent>
      {media.map((mediaKind) => (
        <TabsContent key={mediaKind} value={MEDIA_TABS[mediaKind].value}>
          <MediaTab kind={mediaKind} />
        </TabsContent>
      ))}
    </Tabs>
  );
}
