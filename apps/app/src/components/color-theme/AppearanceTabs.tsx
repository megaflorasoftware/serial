import { ArticlesTab } from "./ArticlesTab";
import { DesignTab } from "./DesignTab";
import { VideosTab } from "./VideosTab";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

/**
 * Every appearance setting, or, on an article or video page (`kind`), Design
 * and that page's own tab, opened on it.
 */
export function AppearanceTabs({ kind }: { kind?: ContentPage["kind"] }) {
  const showVideos = kind !== "read";
  const showArticles = kind !== "watch";
  const defaultTab =
    kind === "read" ? "articles" : kind === "watch" ? "videos" : "design";

  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList className="w-full">
        <TabsTrigger value="design">Design</TabsTrigger>
        {showVideos && <TabsTrigger value="videos">Videos</TabsTrigger>}
        {showArticles && <TabsTrigger value="articles">Articles</TabsTrigger>}
      </TabsList>
      <TabsContent value="design">
        <DesignTab />
      </TabsContent>
      {showVideos && (
        <TabsContent value="videos">
          <VideosTab />
        </TabsContent>
      )}
      {showArticles && (
        <TabsContent value="articles">
          <ArticlesTab />
        </TabsContent>
      )}
    </Tabs>
  );
}
