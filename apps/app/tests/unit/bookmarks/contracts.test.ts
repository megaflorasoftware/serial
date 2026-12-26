import { describe, expect, it } from "vitest";
import { extensionCaptureCandidateSchema } from "~/server/bookmarks/contracts";

describe("extension capture contract", () => {
  it("discards malformed optional metadata field by field", () => {
    const parsed = extensionCaptureCandidateSchema.parse({
      effectiveUrl: "https://example.com/article",
      title: "Article",
      descriptor: {
        platform: "website",
        contentType: "text",
        orientation: null,
        contentId: null,
        classifierVersion: 1,
      },
      author: "a".repeat(513),
      publishedAt: "not-a-date",
      iconUrl: 42,
      thumbnailUrl: "https://example.com/image.jpg",
      contentHtml: "<p>Content</p>",
      extractorVersion: "mozilla-readability-0.6",
      sanitizerPolicyVersion: 1,
    });
    expect(parsed.author).toBeUndefined();
    expect(parsed.publishedAt).toBeUndefined();
    expect(parsed.iconUrl).toBeUndefined();
    expect(parsed.thumbnailUrl).toBe("https://example.com/image.jpg");
  });

  it.each([
    "2024-01-01T10:00:00Z",
    "2024-01-01T10:00:00.000+02:00",
    "2024-01-01T10:00Z",
    "2024-01-01T10:00+02:00",
  ])("keeps the publish time %s", (publishedAt) => {
    const parsed =
      extensionCaptureCandidateSchema.shape.publishedAt.parse(publishedAt);
    expect(parsed).toBe(publishedAt);
  });

  it("rejects required capture metadata beyond its limits", () => {
    expect(
      extensionCaptureCandidateSchema.safeParse({
        effectiveUrl: "https://example.com/article",
        title: "x".repeat(1_025),
        descriptor: {
          platform: "website",
          contentType: "text",
          orientation: null,
          contentId: null,
          classifierVersion: 1,
        },
        contentHtml: "<p>Content</p>",
        extractorVersion: "mozilla-readability-0.6",
        sanitizerPolicyVersion: 1,
      }).success,
    ).toBe(false);
  });
});
