import { expect, test } from "@playwright/test";
import {
  SELF_HOSTED_APP_PORT,
  SELF_HOSTED_RSS_SERVER_PORT,
  SELF_HOSTED_TURSO_PORT,
} from "../fixtures/ports";
import { cleanupUser, seedArticleData } from "../fixtures/seed-db";
import { signIn, waitForReactHydration } from "../fixtures/auth";
import type { Page } from "@playwright/test";

/**
 * Some shadcn/Radix interactions leave focus on a Link or button. In headless
 * Chrome that focus state can swallow window-level keyboard shortcuts. Reset
 * focus to the body before pressing any global shortcut keys.
 */
async function pressGlobalShortcut(page: Page, key: string) {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.focus();
  });
  await page.waitForTimeout(150);
  await page.keyboard.press(key);
}

/**
 * Presses a keyboard shortcut and retries until the page satisfies the
 * provided check. CI is slow enough that the route's `useShortcut` listener
 * may not be attached when the keypress fires; this re-presses until the
 * expected effect is observed.
 */
async function pressShortcutUntil(
  page: Page,
  key: string,
  check: () => Promise<boolean>,
  options: { timeout?: number } = {},
) {
  const timeout = options.timeout ?? 15000;
  const start = Date.now();
  let lastError: unknown = null;
  while (Date.now() - start < timeout) {
    try {
      await pressGlobalShortcut(page, key);
      if (await check()) return;
    } catch (err) {
      lastError = err;
    }
    await page.waitForTimeout(300);
  }
  throw new Error(
    `pressShortcutUntil("${key}") did not satisfy check within ${timeout}ms${
      lastError ? `: ${String(lastError)}` : ""
    }`,
  );
}

async function pressShortcutForUrl(page: Page, key: string, pattern: RegExp) {
  await pressShortcutUntil(page, key, () =>
    Promise.resolve(pattern.test(page.url())),
  );
  await expect(page).toHaveURL(pattern);
}

async function pressShortcutForDialog(
  page: Page,
  key: string,
  dialogTitle: string,
) {
  const dialog = page.locator('[role="dialog"]').filter({
    hasText: dialogTitle,
  });
  await pressShortcutUntil(page, key, async () => {
    return (await dialog.count()) > 0;
  });
  await expect(dialog).toBeVisible({ timeout: 5000 });
}

test.describe("manage feeds/views/tags tabs", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  let testEmail: string;

  test.afterEach(async () => {
    if (testEmail) {
      await cleanupUser(SELF_HOSTED_TURSO_PORT, testEmail);
    }
  });

  test("tabs navigate between /feeds, /views, /tags via click and 1/2/3 keys", async ({
    page,
  }) => {
    test.setTimeout(30000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    // Start at /feeds
    await page.goto("/feeds");
    const feedsTab = page.getByRole("tab", { name: /feeds/i });
    const viewsTab = page.getByRole("tab", { name: /views/i });
    const tagsTab = page.getByRole("tab", { name: /tags/i });
    await expect(feedsTab).toBeVisible({ timeout: 10000 });
    await expect(feedsTab).toHaveAttribute("data-state", "active");
    await expect(
      page.getByRole("link", { name: "Bulk Import" }),
    ).toHaveAttribute("href", "/import");

    // Click navigates to /views
    await viewsTab.click();
    await expect(page).toHaveURL(/\/views$/);
    await expect(viewsTab).toHaveAttribute("data-state", "active");

    // Click navigates to /tags
    await tagsTab.click();
    await expect(page).toHaveURL(/\/tags$/);
    await expect(tagsTab).toHaveAttribute("data-state", "active");

    // Press "1" to go to /feeds
    await pressShortcutForUrl(page, "1", /\/feeds$/);

    // Press "2" to go to /views
    await pressShortcutForUrl(page, "2", /\/views$/);

    // Press "3" to go to /tags
    await pressShortcutForUrl(page, "3", /\/tags$/);
  });

  test("create, edit, and bulk delete views via /views", async ({ page }) => {
    test.setTimeout(30000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    await page.goto("/views");
    await expect(
      page.getByRole("tab", { name: /views/i, selected: true }),
    ).toBeVisible({ timeout: 10000 });

    const dialog = page.locator('[role="dialog"]');

    // Use the "a" keyboard shortcut to open the Add View dialog
    await pressShortcutForDialog(page, "a", "Add View");

    await dialog
      .locator('input[placeholder="My View"]')
      .pressSequentially("Bulk View A", { delay: 30 });
    await dialog.getByRole("button", { name: /add view/i }).click();
    await expect(page.getByText("View added!")).toBeVisible({ timeout: 10000 });

    // Add a second view
    await pressShortcutForDialog(page, "a", "Add View");
    await dialog
      .locator('input[placeholder="My View"]')
      .pressSequentially("Bulk View B", { delay: 30 });
    await dialog.getByRole("button", { name: /add view/i }).click();
    await expect(page.getByText("View added!")).toBeVisible({ timeout: 10000 });

    // Both views should be visible in the list (scope to inner main, the
    // sidebar also lists them)
    const mainContent = page.locator("main main");
    await expect(
      mainContent.getByText("Bulk View A", { exact: true }),
    ).toBeVisible({ timeout: 5000 });
    await expect(
      mainContent.getByText("Bulk View B", { exact: true }),
    ).toBeVisible({ timeout: 5000 });

    // Edit single view via pencil button
    await mainContent.getByRole("button", { name: "Edit Bulk View A" }).click();
    await expect(
      page.locator('[role="dialog"]').getByRole("heading", {
        name: "Edit View",
      }),
    ).toBeVisible({ timeout: 5000 });
    // Close the dialog
    await page.keyboard.press("Escape");

    await mainContent
      .getByRole("button", { name: "Select All", exact: true })
      .click();

    // Open bulk edit dialog with "e"
    await pressShortcutForDialog(page, "e", "Edit Views");
    // Cancel
    await page
      .locator('[role="dialog"]')
      .getByRole("button", { name: /cancel/i })
      .click();
    await expect(
      page.locator('[role="dialog"]').getByRole("heading", {
        name: "Edit Views",
      }),
    ).toBeHidden({ timeout: 5000 });

    // Selection is preserved after cancel — press "d" to delete
    await pressShortcutForDialog(page, "d", "Delete Views");
    const deleteDialog = page.locator('[role="dialog"]').filter({
      hasText: "Delete Views",
    });
    await deleteDialog.getByRole("button", { name: /^delete$/i }).click();
    await expect(page.getByText(/deleted .* view/i)).toBeVisible({
      timeout: 10000,
    });

    // Both views should be gone from the main list
    await expect(
      mainContent.getByText("Bulk View A", { exact: true }),
    ).toHaveCount(0, { timeout: 10000 });
    await expect(
      mainContent.getByText("Bulk View B", { exact: true }),
    ).toHaveCount(0, { timeout: 10000 });
  });

  test("create tag with feed assignment via dialog and verify on /feeds", async ({
    page,
  }) => {
    test.setTimeout(30000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    await page.goto("/tags");
    await expect(
      page.getByRole("tab", { name: /tags/i, selected: true }),
    ).toBeVisible({ timeout: 10000 });

    // Use the "a" keyboard shortcut to open the Add Tag dialog
    await pressShortcutForDialog(page, "a", "Add Tag");

    const dialog = page.locator('[role="dialog"]');

    await dialog
      .locator('input[placeholder="My Tag"]')
      .pressSequentially("Tag With Feed", { delay: 30 });

    // Open the Feeds combobox
    const feedsLabel = dialog.getByText("Feeds", { exact: true });
    await expect(feedsLabel).toBeVisible({ timeout: 3000 });
    const feedsPlusBtn = feedsLabel.locator("..").locator("button").first();
    await feedsPlusBtn.click();
    await page.waitForTimeout(500);

    const feedOption = page.getByRole("option").first();
    await expect(feedOption).toBeVisible({ timeout: 3000 });
    await feedOption.click({ force: true });
    await page.waitForTimeout(300);

    // Close the popover
    await dialog.getByRole("heading", { name: "Add Tag" }).click();

    await dialog.getByRole("button", { name: /add tag/i }).click();
    await expect(page.getByText("Tag created!")).toBeVisible({
      timeout: 10000,
    });

    // The tag row should now show the assigned feed badge ("Test Blog")
    await expect(
      page.locator("[data-management-selection-row]").filter({
        hasText: "Tag With Feed",
      }),
    ).toBeVisible({ timeout: 5000 });

    // Navigate to /feeds and verify the tag chip on the feed row
    await pressShortcutForUrl(page, "1", /\/feeds$/);

    await expect(
      page.locator("main").locator('[data-slot="badge"]').filter({
        hasText: "Tag With Feed",
      }),
    ).toBeVisible({ timeout: 10000 });
  });

  test("search on /feeds, /views, /tags matches attached entities", async ({
    page,
  }) => {
    test.setTimeout(30000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    const dialog = page.locator('[role="dialog"]');

    // Create a tag "Alpha Tag" attached to the seeded "Test Blog" feed
    await page.goto("/tags");
    await expect(
      page.getByRole("tab", { name: /tags/i, selected: true }),
    ).toBeVisible({ timeout: 10000 });
    await pressShortcutForDialog(page, "a", "Add Tag");
    await dialog
      .locator('input[placeholder="My Tag"]')
      .pressSequentially("Alpha Tag", { delay: 30 });
    const tagFeedsLabel = dialog.getByText("Feeds", { exact: true });
    await expect(tagFeedsLabel).toBeVisible({ timeout: 3000 });
    await tagFeedsLabel.locator("..").locator("button").first().click();
    await page.waitForTimeout(500);
    const tagFeedOption = page.getByRole("option").first();
    await expect(tagFeedOption).toBeVisible({ timeout: 3000 });
    await tagFeedOption.click({ force: true });
    await page.waitForTimeout(300);
    await dialog.getByRole("heading", { name: "Add Tag" }).click();
    await dialog.getByRole("button", { name: /add tag/i }).click();
    await expect(page.getByText("Tag created!")).toBeVisible({
      timeout: 10000,
    });

    // Create a view "Beta View" attached to the seeded "Test Blog" feed
    await pressShortcutForUrl(page, "2", /\/views$/);
    await pressShortcutForDialog(page, "a", "Add View");
    await dialog
      .locator('input[placeholder="My View"]')
      .pressSequentially("Beta View", { delay: 30 });
    const viewFeedsLabel = dialog.getByText("Feeds", { exact: true });
    await expect(viewFeedsLabel).toBeVisible({ timeout: 3000 });
    await viewFeedsLabel.locator("..").locator("button").first().click();
    await page.waitForTimeout(500);
    const viewFeedOption = page.getByRole("option").first();
    await expect(viewFeedOption).toBeVisible({ timeout: 3000 });
    await viewFeedOption.click({ force: true });
    await page.waitForTimeout(300);
    await dialog.getByRole("heading", { name: "Add View" }).click();
    await dialog.getByRole("button", { name: /add view/i }).click();
    await expect(page.getByText("View added!")).toBeVisible({ timeout: 10000 });

    const mainContent = page.locator("main main");

    // /feeds: search by the attached tag's name surfaces "Test Blog"
    await pressShortcutForUrl(page, "1", /\/feeds$/);
    const feedsSearch = page.getByPlaceholder("Search feeds...");
    await expect(feedsSearch).toBeVisible({ timeout: 10000 });
    await feedsSearch.fill("Alpha");
    await expect(
      mainContent.getByText("Test Blog", { exact: true }),
    ).toBeVisible({ timeout: 5000 });

    // /feeds: search by the attached view's name surfaces "Test Blog"
    await feedsSearch.fill("Beta");
    await expect(
      mainContent.getByText("Test Blog", { exact: true }),
    ).toBeVisible({ timeout: 5000 });

    // /feeds: query matching nothing hides all feeds
    await feedsSearch.fill("zzz_no_match");
    await expect(
      mainContent.getByText("Test Blog", { exact: true }),
    ).toHaveCount(0, { timeout: 5000 });

    // /views: search by the attached feed's name surfaces "Beta View"
    await pressShortcutForUrl(page, "2", /\/views$/);
    const viewsSearch = page.getByPlaceholder("Search views...");
    await expect(viewsSearch).toBeVisible({ timeout: 10000 });
    await viewsSearch.fill("Test Blog");
    await expect(
      mainContent.getByText("Beta View", { exact: true }),
    ).toBeVisible({ timeout: 5000 });

    // /tags: search by the attached feed's name surfaces "Alpha Tag"
    await pressShortcutForUrl(page, "3", /\/tags$/);
    const tagsSearch = page.getByPlaceholder("Search tags...");
    await expect(tagsSearch).toBeVisible({ timeout: 10000 });
    await tagsSearch.fill("Test Blog");
    await expect(
      mainContent.getByText("Alpha Tag", { exact: true }),
    ).toBeVisible({ timeout: 5000 });
  });

  test("bulk assign feeds to multiple tags from /tags", async ({ page }) => {
    test.setTimeout(30000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    await page.goto("/tags");
    await expect(
      page.getByRole("tab", { name: /tags/i, selected: true }),
    ).toBeVisible({ timeout: 10000 });

    // Create two tags (without feeds) using the "a" shortcut
    const dialog = page.locator('[role="dialog"]');

    for (const tagName of ["Tag Alpha", "Tag Beta"]) {
      await pressShortcutForDialog(page, "a", "Add Tag");
      await dialog
        .locator('input[placeholder="My Tag"]')
        .pressSequentially(tagName, { delay: 30 });
      await dialog.getByRole("button", { name: /add tag/i }).click();
      await expect(page.getByText("Tag created!")).toBeVisible({
        timeout: 10000,
      });
      await expect(
        page
          .locator("main main")
          .locator("[data-management-selection-row]")
          .filter({ hasText: tagName }),
      ).toBeVisible({ timeout: 10000 });
    }

    await page
      .locator("main main")
      .getByRole("button", { name: "Select All", exact: true })
      .click();

    // Open Assign Feeds bulk dialog with "e"
    await pressShortcutForDialog(page, "e", "Assign Feeds");
    const assignDialog = page.locator('[role="dialog"]').filter({
      hasText: "Assign Feeds",
    });

    // Open feeds combobox in the assign dialog
    const feedsLabel = assignDialog.getByText("Feeds", { exact: true });
    const feedsPlusBtn = feedsLabel.locator("..").locator("button").first();
    await feedsPlusBtn.click();
    await page.waitForTimeout(500);

    const feedOption = page.getByRole("option").first();
    await expect(feedOption).toBeVisible({ timeout: 3000 });
    await feedOption.click({ force: true });
    await page.waitForTimeout(300);

    // Close popover and submit
    await assignDialog.getByRole("heading", { name: "Assign Feeds" }).click();
    await assignDialog.getByRole("button", { name: /^assign$/i }).click();
    await expect(page.getByText(/assigned feeds to/i)).toBeVisible({
      timeout: 10000,
    });

    // Both tag rows should now show the feed name as a badge
    const alphaRow = page
      .locator("[data-management-selection-row]")
      .filter({ hasText: "Tag Alpha" });
    const betaRow = page
      .locator("[data-management-selection-row]")
      .filter({ hasText: "Tag Beta" });
    await expect(alphaRow.locator('[data-slot="badge"]')).toBeVisible({
      timeout: 5000,
    });
    await expect(betaRow.locator('[data-slot="badge"]')).toBeVisible({
      timeout: 5000,
    });

    // Verify on /feeds: the feed row should show both tag chips
    await pressShortcutForUrl(page, "1", /\/feeds$/);
    await expect(
      page.locator("main").locator('[data-slot="badge"]').filter({
        hasText: "Tag Alpha",
      }),
    ).toBeVisible({ timeout: 10000 });
    await expect(
      page.locator("main").locator('[data-slot="badge"]').filter({
        hasText: "Tag Beta",
      }),
    ).toBeVisible({ timeout: 10000 });
  });
});

test.describe("manage lists at phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  let testEmail: string;

  test.afterEach(async () => {
    if (testEmail) {
      await cleanupUser(SELF_HOSTED_TURSO_PORT, testEmail);
    }
  });

  test("a row opens its details sheet and the checkbox selects", async ({
    page,
  }) => {
    test.setTimeout(60000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    const list = page.locator("main main");
    const details = page.getByRole("dialog");

    await page.goto("/feeds");
    const feedRow = list.getByRole("button", {
      name: "Test Blog",
      exact: true,
    });
    await expect(feedRow).toBeVisible({ timeout: 10000 });
    await waitForReactHydration(feedRow);
    // The row summarises its attachments; the badges and switch stay hidden.
    await expect(list.getByText("1 view", { exact: true })).toBeVisible();
    await expect(list.getByRole("switch")).toBeHidden();

    // Pressing the row opens the details sheet without selecting the feed.
    await feedRow.click();
    await expect(
      details.getByRole("heading", { name: "Test Blog" }),
    ).toBeVisible({ timeout: 5000 });
    await expect(
      details.locator('[data-slot="badge"]').filter({ hasText: "All" }),
    ).toBeVisible();
    await expect(details.getByText("No tags", { exact: true })).toBeVisible();
    await expect(list.getByText("1 selected")).toBeHidden();

    // The active switch lives in the sheet; the row then reads "Inactive".
    await expect(details.getByRole("switch")).toBeChecked();
    await details.getByRole("switch").click();
    await expect(details.getByRole("switch")).not.toBeChecked();
    await expect(details.getByText("Inactive · 1 view")).toBeVisible();
    await expect(list.getByText("Inactive", { exact: true })).toBeVisible();

    // Edit hands over to the existing feed dialog.
    await details.getByRole("button", { name: "Edit" }).click();
    await expect(
      details.getByRole("heading", { name: "Edit Feed", exact: true }),
    ).toBeVisible({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden({ timeout: 5000 });

    // The checkbox selects, and the bulk bar carries the count and Deselect All.
    await list.getByRole("checkbox", { name: "Select feed Test Blog" }).click();
    await expect(list.getByText("1 selected")).toBeVisible();
    await list.getByRole("button", { name: "Deselect All" }).click();
    await expect(list.getByText("1 selected")).toBeHidden();

    // Views rows behave the same way.
    await page.goto("/views");
    const viewRow = list.getByRole("button", { name: "View details for All" });
    await expect(viewRow).toBeVisible({ timeout: 10000 });
    await waitForReactHydration(viewRow);
    await expect(list.getByText("1 feed", { exact: true })).toBeVisible();
    await viewRow.click();
    await expect(details.getByRole("heading", { name: "All" })).toBeVisible({
      timeout: 5000,
    });
    await expect(
      details.locator('[data-slot="badge"]').filter({ hasText: "Test Blog" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden({ timeout: 5000 });

    // So do Tags rows; a tag with nothing attached shows its empty states.
    await page.goto("/tags");
    await expect(
      page.getByRole("tab", { name: /tags/i, selected: true }),
    ).toBeVisible({ timeout: 10000 });
    await pressShortcutForDialog(page, "a", "Add Tag");
    await details
      .locator('input[placeholder="My Tag"]')
      .pressSequentially("Phone Tag", { delay: 30 });
    await details.getByRole("button", { name: /add tag/i }).click();
    await expect(page.getByText("Tag created!")).toBeVisible({
      timeout: 10000,
    });
    await expect(details).toBeHidden({ timeout: 5000 });

    const tagRow = list.getByRole("button", {
      name: "View details for Phone Tag",
    });
    await expect(tagRow).toBeVisible({ timeout: 10000 });
    await tagRow.click();
    await expect(
      details.getByRole("heading", { name: "Phone Tag" }),
    ).toBeVisible({ timeout: 5000 });
    await expect(details.getByText("No feeds or views")).toBeVisible();
    await details.getByRole("button", { name: "Edit" }).click();
    await expect(
      details.getByRole("heading", { name: "Edit Tag", exact: true }),
    ).toBeVisible({ timeout: 5000 });
  });
});

test.describe("manage lists at desktop width", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  let testEmail: string;

  test.afterEach(async () => {
    if (testEmail) {
      await cleanupUser(SELF_HOSTED_TURSO_PORT, testEmail);
    }
  });

  test("pressing a row selects it and opens no details", async ({ page }) => {
    test.setTimeout(30000);

    const { email, password } = await seedArticleData(
      SELF_HOSTED_TURSO_PORT,
      SELF_HOSTED_APP_PORT,
      SELF_HOSTED_RSS_SERVER_PORT,
    );
    testEmail = email;

    await signIn({ page, email, password });
    await expect(page.locator("article").first()).toBeVisible({
      timeout: 30000,
    });

    const list = page.locator("main main");

    await page.goto("/feeds");
    const feedRow = list.getByRole("button", {
      name: "Test Blog",
      exact: true,
    });
    await expect(feedRow).toBeVisible({ timeout: 10000 });
    await waitForReactHydration(feedRow);
    // Badges and the active switch stay on the row; there is no summary.
    await expect(list.getByRole("switch")).toBeVisible();
    await expect(list.getByText("1 view", { exact: true })).toBeHidden();

    await feedRow.click();
    await expect(
      list.getByRole("checkbox", { name: "Select feed Test Blog" }),
    ).toBeChecked();
    await expect(
      list.getByRole("button", { name: /Delete \(1\)/ }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.goto("/views");
    const viewRow = list.getByRole("button", { name: "Select view All" });
    await expect(viewRow).toBeVisible({ timeout: 10000 });
    await waitForReactHydration(viewRow);
    await viewRow.click();
    await expect(viewRow).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("dialog")).toBeHidden();
  });
});
