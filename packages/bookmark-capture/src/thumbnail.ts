import type {
  BookmarkContentPlatform,
  BookmarkContentType,
} from "./capabilities";

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * YouTube's stills for a video, sharpest first. It makes `maxresdefault` only
 * for 720p uploads and `sddefault` only for 480p ones; `hqdefault` always
 * exists.
 */
const YOUTUBE_THUMBNAIL_SIZES = [
  "maxresdefault",
  "sddefault",
  "hqdefault",
] as const;

/**
 * YouTube answers a size it never made with a 404 that still carries a grey
 * still this wide, which an image element shows without an error.
 */
export const YOUTUBE_MISSING_THUMBNAIL_WIDTH = 120;

export function youtubeThumbnailUrls(contentId: string | null) {
  return contentId && YOUTUBE_VIDEO_ID.test(contentId)
    ? YOUTUBE_THUMBNAIL_SIZES.map(
        (size) => `https://i.ytimg.com/vi/${contentId}/${size}.jpg`,
      )
    : [];
}

/** The still every YouTube video has. */
export function youtubeThumbnailUrl(contentId: string | null) {
  return youtubeThumbnailUrls(contentId).at(-1) ?? null;
}

export function selectBookmarkPreviewThumbnail(input: {
  platform: BookmarkContentPlatform;
  contentType: BookmarkContentType;
  contentId: string | null;
  observedThumbnailUrl?: string | null;
}) {
  if (input.platform !== "youtube" || input.contentType !== "video") {
    return input.observedThumbnailUrl;
  }
  return youtubeThumbnailUrl(input.contentId) ?? input.observedThumbnailUrl;
}
