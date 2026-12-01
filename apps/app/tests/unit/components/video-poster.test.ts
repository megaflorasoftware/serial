// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { youtubeThumbnailUrls } from "@serial/bookmark-capture";
import { VideoPoster } from "~/components/CustomVideoPlayer/VideoPlayerChrome";

vi.mock("~/lib/hooks/useFlagState", () => ({ useFlagState: () => [] }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const VIDEO_ID = "KY8G6WEY4lQ";
const OTHER_VIDEO_ID = "dQw4w9WgXcQ";

let unmount = () => {};

afterEach(() => unmount());

function render(sources: readonly string[]) {
  const container = window.document.createElement("div");
  const root = createRoot(container);
  const draw = (next: readonly string[]) =>
    act(() =>
      root.render(createElement(VideoPoster, { sources: next, visible: true })),
    );
  draw(sources);
  unmount = () => act(() => root.unmount());
  const image = () => container.querySelector("img")!;
  return { image, rerender: draw };
}

/** Settles the current still the way a browser does once its bytes decode. */
function load(image: HTMLImageElement, naturalWidth: number) {
  Object.defineProperty(image, "naturalWidth", {
    configurable: true,
    value: naturalWidth,
  });
  act(() => {
    image.dispatchEvent(new Event("load"));
  });
}

function fail(image: HTMLImageElement) {
  Object.defineProperty(image, "naturalWidth", {
    configurable: true,
    value: 0,
  });
  act(() => {
    image.dispatchEvent(new Event("error"));
  });
}

const still = (image: HTMLImageElement) =>
  image.getAttribute("src")!.split("/").at(-1);
const isShown = (image: HTMLImageElement) =>
  !image.classList.contains("opacity-0");

describe("VideoPoster", () => {
  it("shows the sharpest still once it loads", () => {
    const { image } = render(youtubeThumbnailUrls(VIDEO_ID));
    expect(image().getAttribute("src")).toBe(
      `https://i.ytimg.com/vi/${VIDEO_ID}/maxresdefault.jpg`,
    );
    expect(isShown(image())).toBe(false);

    load(image(), 1280);
    expect(still(image())).toBe("maxresdefault.jpg");
    expect(isShown(image())).toBe(true);
  });

  it("passes over YouTube's missing-size still to the next size", () => {
    const { image } = render(youtubeThumbnailUrls(VIDEO_ID));

    load(image(), 120);
    expect(still(image())).toBe("sddefault.jpg");
    expect(isShown(image())).toBe(false);

    load(image(), 120);
    expect(still(image())).toBe("hqdefault.jpg");
    expect(isShown(image())).toBe(false);

    load(image(), 480);
    expect(still(image())).toBe("hqdefault.jpg");
    expect(isShown(image())).toBe(true);
  });

  it("passes over a still that fails to the next size", () => {
    const { image } = render(youtubeThumbnailUrls(VIDEO_ID));

    fail(image());
    expect(still(image())).toBe("sddefault.jpg");

    load(image(), 640);
    expect(still(image())).toBe("sddefault.jpg");
    expect(isShown(image())).toBe(true);
  });

  it("keeps the last still, and stays black if it fails", () => {
    const small = render(["https://example.com/small.jpg"]);
    load(small.image(), 100);
    expect(still(small.image())).toBe("small.jpg");
    expect(isShown(small.image())).toBe(true);
    unmount();

    const broken = render(["https://example.com/broken.jpg"]);
    fail(broken.image());
    expect(still(broken.image())).toBe("broken.jpg");
    expect(isShown(broken.image())).toBe(false);
  });

  it("starts again at the sharpest still for another video", () => {
    const { image, rerender } = render(youtubeThumbnailUrls(VIDEO_ID));
    load(image(), 120);
    load(image(), 480);

    rerender(youtubeThumbnailUrls(OTHER_VIDEO_ID));
    expect(image().getAttribute("src")).toBe(
      youtubeThumbnailUrls(OTHER_VIDEO_ID)[0],
    );
    expect(isShown(image())).toBe(false);
  });
});
