import { ArticlesTab } from "./ArticlesTab";
import { DesignTab } from "./DesignTab";
import { VideosTab } from "./VideosTab";
import type { ContentPage } from "~/lib/hooks/useContentPage";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

export type AppearanceTab = "design" | "videos" | "articles";

/** The tab for an article or video page. */
export function appearanceTabFor(kind: ContentPage["kind"]): AppearanceTab {
  return kind === "watch" ? "videos" : "articles";
}

export function AppearanceTabs({
  defaultTab = "design",
}: {
  defaultTab?: AppearanceTab;
}) {
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList className="w-full">
        <TabsTrigger value="design">Design</TabsTrigger>
        <TabsTrigger value="videos">Videos</TabsTrigger>
        <TabsTrigger value="articles">Articles</TabsTrigger>
      </TabsList>
      <TabsContent value="design">
        <DesignTab />
      </TabsContent>
      <TabsContent value="videos">
        <VideosTab />
      </TabsContent>
      <TabsContent value="articles">
        <ArticlesTab />
      </TabsContent>
    </Tabs>
  );
}
