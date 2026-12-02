import { expect, test } from "@playwright/test";
import { signIn, waitForReactHydration } from "../fixtures/auth";
import { openSidebar } from "../fixtures/sidebar";
import {
  SELF_HOSTED_APP_PORT,
  SELF_HOSTED_TURSO_PORT,
} from "../fixtures/ports";
import {
  cleanupUser,
  seedReaderArticle,
  seedYouTubeVideoData,
  setFeedItemOrientation,
} from "../fixtures/seed-db";
import type { Locator, Page } from "@playwright/test";

const paragraph = (n: number) =>
  `<p>Paragraph ${n}: Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.</p>`;
const articleHtml = [
  "<h2>Introduction</h2>",
  paragraph(1),
  paragraph(2),
  '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" width="560" height="315"></iframe>',
  "<h2>Background</h2>",
  ...Array.from({ length: 12 }, (_, i) => paragraph(i + 3)),
  "<h2>Conclusion</h2>",
  paragraph(15),
].join("\n");

const header = (page: Page) => page.locator("header");
const headerButton = (page: Page, name: string) =>
  header(page).getByRole("button", { name, exact: true });
const pane = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });
const tableOfContents = (page: Page) =>
  page.getByRole("complementary", { name: "Table of contents" });
const tabNames = (container: Locator) =>
  container.getByRole("tab").allInnerTexts();
// The pane fades and slides in; measure it once that has finished.
const settleMotion = (element: Locator) =>
  element.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );
const readerColumnWidth = (page: Page) =>
  page
    .locator("[data-reader-source]")
    .locator("..")
    .evaluate((column) => parseFloat(getComputedStyle(column).maxWidth));

// The video page's own column: the player's nearest ancestor with a Page
// Width.
const playerColumnWidth = (page: Page) =>
  page
    .locator("[data-video-player]")
    .first()
    .evaluate((player) => {
      let column = player.parentElement;
      while (column && !column.style.maxWidth) column = column.parentElement;
      return column ? parseFloat(getComputedStyle(column).maxWidth) : NaN;
    });

test.describe("reader left panes", () => {
  test.use({ serviceWorkers: "block" });
  let email: string;
  test.afterEach(async () => {
    if (email) await cleanupUser(SELF_HOSTED_TURSO_PORT, email);
  });

  async function signInAndOpen(
    page: Page,
    fixture: { email: string; password: string },
    path: string,
    ready: Locator,
  ) {
    email = fixture.email;
    await signIn({ page, email, password: fixture.password });
    await page.goto(path);
    await expect(ready).toBeVisible();
    await waitForReactHydration(headerButton(page, "Appearance"));
  }

  async function openArticle(page: Page) {
    const fixture = await seedReaderArticle(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      "full",
      articleHtml,
    );
    await signInAndOpen(
      page,
      fixture,
      `/read/${fixture.contentId}`,
      page.getByText("Paragraph 1:"),
    );
  }

  async function openVideo(page: Page, orientation: "horizontal" | "vertical") {
    const fixture = await seedYouTubeVideoData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
    );
    await setFeedItemOrientation(
      SELF_HOSTED_TURSO_PORT,
      fixture.feedItemId,
      orientation,
    );
    await signInAndOpen(
      page,
      fixture,
      `/watch/${fixture.feedItemId}`,
      page.locator("[data-video-player]"),
    );
  }

  test("orders the header Home, Appearance, Settings and Copy URL, Open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);

    const leftButtons = header(page)
      .locator("> span")
      .first()
      .getByRole("button");
    await expect(leftButtons).toHaveCount(3);
    await expect(leftButtons.nth(0)).toHaveAccessibleName("Home");
    await expect(leftButtons.nth(1)).toHaveAccessibleName("Appearance");
    await expect(leftButtons.nth(2)).toHaveAccessibleName("Settings");
    const rightButtons = header(page)
      .locator("> span")
      .last()
      .getByRole("button");
    await expect(rightButtons).toHaveCount(2);
    await expect(rightButtons.nth(0)).toHaveAccessibleName("Copy URL");
    await expect(rightButtons.nth(1)).toHaveAccessibleName(/Website/);
    await expect(
      header(page).getByRole("button", { name: /Menu|Zoom/ }),
    ).toHaveCount(0);
  });

  test("a header button over an article video takes the click", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);
    // The widest page puts the video under every header button.
    for (let step = 0; step < 6; step++) await page.keyboard.press("=");

    const scroller = page.locator('[data-slot="sidebar-inset"]');
    const target = await scroller.evaluate((element) => {
      const video = document.querySelector("[data-article-video-embed]")!;
      return (
        element.scrollTop +
        video.getBoundingClientRect().top -
        element.getBoundingClientRect().top +
        150
      );
    });
    // Arrive by scrolling up so the header stays shown over the video.
    await scroller.evaluate((element, top) => {
      element.scrollTop = top + 200;
    }, target);
    await expect(header(page)).toHaveClass(/-translate-y-full/);
    await scroller.evaluate((element, top) => {
      element.scrollTop = top;
    }, target);
    await expect(header(page)).not.toHaveClass(/-translate-y-full/);

    // Every enabled header button over the video receives the pointer.
    const buttonsOverVideo = await page.evaluate(() => {
      const video = document
        .querySelector("[data-article-video-embed]")!
        .getBoundingClientRect();
      return Array.from(
        document.querySelectorAll<HTMLButtonElement>("header button"),
      )
        .filter((button) => !button.disabled)
        .map((button) => {
          const box = button.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          return {
            name: button.getAttribute("aria-label") ?? button.textContent,
            overVideo:
              x > video.left &&
              x < video.right &&
              y > video.top &&
              y < video.bottom,
            takesPointer: button.contains(document.elementFromPoint(x, y)),
          };
        })
        .filter((button) => button.overVideo);
    });
    expect(buttonsOverVideo.length).toBeGreaterThan(0);
    expect(buttonsOverVideo.filter((button) => !button.takesPointer)).toEqual(
      [],
    );

    await headerButton(page, "Settings").click();
    await expect(pane(page, "Settings")).toBeVisible();
  });

  test("Settings and Appearance share the table of contents slot", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);
    await expect(tableOfContents(page)).toBeAttached();

    // Read partway down, then scroll back up to bring the header back, as
    // a reader reaching for Appearance would.
    const scroller = page.locator('[data-slot="sidebar-inset"]');
    await scroller.evaluate((element) => {
      element.scrollTop = 900;
    });
    await expect(header(page)).toHaveClass(/-translate-y-full/);
    await scroller.evaluate((element) => {
      element.scrollTop = 800;
    });
    await expect(header(page)).not.toHaveClass(/-translate-y-full/);

    await headerButton(page, "Appearance").click();
    const appearance = pane(page, "Appearance");
    await expect(appearance).toBeVisible();
    await expect(headerButton(page, "Appearance")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(tableOfContents(page)).toHaveCount(0);
    expect(await tabNames(appearance)).toEqual(["Design", "Articles"]);
    await expect(appearance.getByRole("tab", { selected: true })).toHaveText(
      "Articles",
    );

    // A larger font grows the article above the reading position, which
    // scrolls the page; the pane stays where it was.
    await settleMotion(appearance);
    const before = await appearance.boundingBox();
    const larger = appearance.getByRole("button", { name: "Larger text" });
    for (let step = 0; step < 3; step++) await larger.click();
    await expect.poll(() => appearance.boundingBox()).toEqual(before);
    const smaller = appearance.getByRole("button", { name: "Smaller text" });
    for (let step = 0; step < 3; step++) await smaller.click();

    await page.keyboard.press(",");
    const settings = pane(page, "Settings");
    await expect(settings).toBeVisible();
    await expect(appearance).toHaveCount(0);
    await expect(headerButton(page, "Appearance")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(settings.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Delete" })).toHaveCount(
      0,
    );

    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await expect(tableOfContents(page)).toBeAttached();

    await page.keyboard.press(",");
    await settings.getByRole("button", { name: "Save" }).click();
    await expect(settings).toHaveCount(0);

    // Its own button toggles it; anywhere else outside closes it.
    await page.keyboard.press("p");
    await expect(appearance).toBeVisible();
    await headerButton(page, "Appearance").click();
    await expect(appearance).toHaveCount(0);
    await headerButton(page, "Appearance").click();
    await expect(appearance).toBeVisible();
    await page.getByText("Paragraph 8:").click();
    await expect(appearance).toHaveCount(0);
  });

  test("Page Width widens the article, shows its shortcuts, and is saved", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);
    const defaultWidth = await readerColumnWidth(page);

    await headerButton(page, "Appearance").click();
    const appearance = pane(page, "Appearance");
    const saved = page.waitForResponse(
      (response) => response.url().includes("setPageWidth") && response.ok(),
    );
    await appearance.getByRole("button", { name: "Wider page" }).click();
    await saved;
    await expect
      .poll(() => readerColumnWidth(page))
      .toBeGreaterThan(defaultWidth);
    const widened = await readerColumnWidth(page);

    // Inline shortcuts badge the open page's Page Width buttons.
    await page.keyboard.press("?");
    await expect(appearance.locator("kbd")).toHaveText(["-", "+"]);
    await page.keyboard.press("?");

    await page.reload();
    await expect(page.getByText("Paragraph 1:")).toBeVisible();
    expect(await readerColumnWidth(page)).toBe(widened);
  });

  test("phones keep the Edit Feed sheet and the Appearance drawer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openArticle(page);

    await headerButton(page, "Settings").click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText("Edit Feed")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Delete" })).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await headerButton(page, "Appearance").click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("tab", { name: "Design" })).toBeVisible();
    expect(await tabNames(drawer)).toEqual(["Design", "Articles"]);
    await expect(
      drawer.getByRole("button", { name: "Wider page" }),
    ).toBeHidden();
  });

  for (const [orientation, tab] of [
    ["horizontal", "Videos"],
    ["vertical", "Shorts"],
  ] as const) {
    test(`a ${orientation} video's Appearance shows Design and ${tab}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openVideo(page, orientation);

      await headerButton(page, "Appearance").click();
      const appearance = pane(page, "Appearance");
      await expect(appearance).toBeVisible();
      expect(await tabNames(appearance)).toEqual(["Design", tab]);
      await expect(appearance.getByRole("tab", { selected: true })).toHaveText(
        tab,
      );
      await expect(
        appearance.getByRole("button", { name: "Wider page" }),
      ).toBeVisible();

      const before = await playerColumnWidth(page);
      await page.keyboard.press("=");
      await expect.poll(() => playerColumnWidth(page)).toBeGreaterThan(before);
    });
  }

  test("the sidebar's Appearance shows Design, Videos and Articles", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);
    await page.goto("/");
    await openSidebar(page);
    await page
      .locator('[data-slot="sidebar"][data-side="left"]')
      .getByRole("button", { name: "Appearance" })
      .click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("tab", { name: "Design" })).toBeVisible();
    expect(await tabNames(menu)).toEqual(["Design", "Videos", "Articles"]);
  });
});
