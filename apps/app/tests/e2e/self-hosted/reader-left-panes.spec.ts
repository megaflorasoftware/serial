import { expect, test } from "@playwright/test";
import { signIn, waitForReactHydration } from "../fixtures/auth";
import {
  SELF_HOSTED_APP_PORT,
  SELF_HOSTED_TURSO_PORT,
} from "../fixtures/ports";
import {
  cleanupUser,
  seedReaderArticle,
  seedYouTubeVideoData,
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
  page.getByRole("complementary", { name, exact: true });
const tabNames = (container: Locator) =>
  container.getByRole("tab").allInnerTexts();

test.describe("reader left panes", () => {
  test.use({ serviceWorkers: "block" });
  let email: string;
  test.afterEach(async () => {
    if (email) await cleanupUser(SELF_HOSTED_TURSO_PORT, email);
  });

  async function openArticle(page: Page) {
    const fixture = await seedReaderArticle(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      "full",
      articleHtml,
    );
    email = fixture.email;
    await signIn({ page, email, password: fixture.password });
    await page.goto(`/read/${fixture.contentId}`);
    await expect(page.getByText("Paragraph 1:")).toBeVisible();
  }

  test("orders the header Home, Settings, Appearance and zoom, Copy URL, Open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);

    const [left, right] = [
      header(page).locator("> span").first(),
      header(page).locator("> span").last(),
    ];
    const leftButtons = left.getByRole("button");
    await expect(leftButtons).toHaveCount(3);
    await expect(leftButtons.nth(0)).toHaveAccessibleName("Home");
    await expect(leftButtons.nth(1)).toHaveAccessibleName("Settings");
    await expect(leftButtons.nth(2)).toHaveAccessibleName("Appearance");
    await expect(
      header(page).getByRole("button", { name: "Menu" }),
    ).toHaveCount(0);
    const rightButtons = right.getByRole("button");
    await expect(rightButtons).toHaveCount(4);
    await expect(rightButtons.nth(0)).toHaveAccessibleName("Zoom out");
    await expect(rightButtons.nth(1)).toHaveAccessibleName("Zoom in");
    await expect(rightButtons.nth(2)).toHaveAccessibleName("Copy URL");
    await expect(rightButtons.nth(3)).toHaveAccessibleName(/Website/);
  });

  test("a header button over an article video takes the click", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openArticle(page);
    // The widest column puts the video under every header button.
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
    const tableOfContents = pane(page, "Table of contents");
    await expect(tableOfContents).toBeAttached();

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
    await expect(tableOfContents).toHaveCount(0);
    expect(await tabNames(appearance)).toEqual(["Design", "Articles"]);
    await expect(appearance.getByRole("tab", { selected: true })).toHaveText(
      "Articles",
    );

    // A larger font grows the article above the reading position, which
    // scrolls the page; the pane stays where it was.
    const before = await appearance.boundingBox();
    const fontSize = appearance
      .getByText("Font Size")
      .locator("..")
      .getByRole("button");
    for (let step = 0; step < 3; step++) await fontSize.last().click();
    await expect.poll(() => appearance.boundingBox()).toEqual(before);
    await expect(appearance).toBeVisible();
    for (let step = 0; step < 3; step++) await fontSize.first().click();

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
    await expect(tableOfContents).toBeAttached();

    await page.keyboard.press(",");
    await settings.getByRole("button", { name: "Save" }).click();
    await expect(settings).toHaveCount(0);

    await page.keyboard.press("p");
    await expect(appearance).toBeVisible();
    await headerButton(page, "Appearance").click();
    await expect(appearance).toHaveCount(0);
  });

  test("phones keep the Edit Feed sheet, without Delete", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openArticle(page);
    await expect(headerButton(page, "Zoom in")).toBeHidden();

    await headerButton(page, "Settings").click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText("Edit Feed")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await expect(pane(page, "Settings")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await headerButton(page, "Appearance").click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("tab", { name: "Design" })).toBeVisible();
    expect(await tabNames(drawer)).toEqual(["Design", "Articles"]);
  });

  test("a video page's Appearance shows Design and Videos", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await seedYouTubeVideoData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
    );
    email = fixture.email;
    await signIn({ page, email, password: fixture.password });
    await page.goto(`/watch/${fixture.feedItemId}`);
    await expect(page.locator("[data-video-player]")).toBeVisible();
    await waitForReactHydration(headerButton(page, "Appearance"));

    await headerButton(page, "Appearance").click();
    const appearance = pane(page, "Appearance");
    await expect(appearance).toBeVisible();
    expect(await tabNames(appearance)).toEqual(["Design", "Videos"]);
    await expect(appearance.getByRole("tab", { selected: true })).toHaveText(
      "Videos",
    );
  });
});
