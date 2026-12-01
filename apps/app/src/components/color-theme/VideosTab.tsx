import { EnableCustomVideoPlayerToggle } from "./EnableCustomVideoPlayerToggle";
import { PageWidthControl } from "./PageWidthControl";

/** The Videos tab, or the Shorts tab for vertical videos' own width. */
export function VideosTab({ kind }: { kind: "video" | "verticalVideo" }) {
  return (
    <>
      <EnableCustomVideoPlayerToggle />
      <PageWidthControl kind={kind} />
    </>
  );
}
