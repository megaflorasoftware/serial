import { expect, test } from "@playwright/test";
import { signUp, waitForReactHydration } from "../fixtures/auth";
import { SELF_HOSTED_TURSO_PORT } from "../fixtures/ports";
import { cleanupUser, generateTestEmail } from "../fixtures/seed-db";
import { openSidebar } from "../fixtures/sidebar";
import type { Locator, Page } from "@playwright/test";

const themeColor = (page: Page, mode: "light" | "dark") =>
  page.evaluate((prefix) => {
    const style = getComputedStyle(document.documentElement);
    return ["hue", "sat", "lgt"].map((part) =>
      parseFloat(style.getPropertyValue(`--${prefix}-${part}`)),
    );
  }, mode);

const colorField = (page: Page) => page.getByRole("slider", { name: "Color" });

/** Resolves once the server has stored exactly `hsl`. */
const savedColor = (page: Page, hsl: number[]) =>
  page.waitForResponse(
    (response) =>
      response.url().includes("/api/rpc/userConfig/setThemeHSL") &&
      response.ok() &&
      String(response.request().postDataJSON().json.hsl) === String(hsl),
  );

async function openAppearance(page: Page) {
  await openSidebar(page);
  const appearance = page.getByRole("button", { name: "Appearance" }).first();
  await waitForReactHydration(appearance);
  await appearance.click();
  await expect(colorField(page)).toBeVisible();
}

test.describe("theme color picker", () => {
  test.use({ serviceWorkers: "block" });
  let email: string;
  const saves: unknown[] = [];

  test.beforeEach(async ({ page }) => {
    saves.length = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/rpc/userConfig/setThemeHSL")) {
        saves.push(request.postDataJSON().json);
      }
    });
    email = generateTestEmail();
    await signUp({
      page,
      name: "Test User",
      email,
      password: "testpassword123",
    });
    await page.emulateMedia({ colorScheme: "light" });
  });

  test.afterEach(async () => {
    await cleanupUser(SELF_HOSTED_TURSO_PORT, email);
  });

  test("dragging the color field repaints the page and saves on release", async ({
    page,
  }) => {
    await openAppearance(page);
    const field = (await colorField(page).boundingBox())!;
    const at = (across: number, down: number) =>
      [field.x + field.width * across, field.y + field.height * down] as const;

    await page.mouse.move(...at(0.2, 0.8));
    await page.mouse.down();
    await page.mouse.move(...at(0.5, 0.65), { steps: 5 });
    // The page follows once the drag pauses, before anything is saved.
    await expect
      .poll(() => themeColor(page, "light"))
      .not.toEqual([60, 10, 100]);
    expect(saves).toEqual([]);

    // Past the field's edges the color holds at the edge.
    const released = savedColor(page, [360, 100, 100]);
    await page.mouse.move(field.x + field.width + 80, field.y - 80);
    await page.mouse.up();
    await released;
    expect(saves).toEqual([{ theme: "light", hsl: [360, 100, 100] }]);
    await expect(colorField(page)).toHaveAttribute(
      "aria-valuetext",
      "Hue 360, saturation 100%",
    );

    const stepped = savedColor(page, [359, 100, 100]);
    await colorField(page).press("ArrowLeft");
    await stepped;

    const dimmed = savedColor(page, [359, 100, 99]);
    await page.getByRole("slider", { name: "Brightness" }).press("ArrowLeft");
    await dimmed;
    expect(saves).toHaveLength(3);

    await page.reload();
    await expect.poll(() => themeColor(page, "light")).toEqual([359, 100, 99]);
    expect(await themeColor(page, "dark")).toEqual([60, 10, 15]);
  });

  test("custom sets exact values for the mode that is showing", async ({
    page,
  }) => {
    await openAppearance(page);
    const custom = page.getByRole("button", { name: "Custom" });
    await expect(custom).toHaveAttribute("aria-expanded", "false");
    await custom.click();

    // Custom stays open across a change of mode.
    await page.getByRole("radio", { name: "Toggle dark mode" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(custom).toHaveAttribute("aria-expanded", "true");
    const hue = page.getByRole("spinbutton", { name: "Hue" });
    const saturation = page.getByRole("spinbutton", { name: "Saturation" });
    const lightness = page.getByRole("spinbutton", { name: "Lightness" });
    await expect(hue).toHaveValue("60");

    // Each number saves when its field is left, not while it is typed.
    await hue.fill("220");
    await saturation.fill("40");
    // A dark background stops at 30.
    await lightness.fill("85");
    await expect(lightness).toHaveValue("85");
    const leftSoFar = [
      { theme: "dark", hsl: [220, 10, 15] },
      { theme: "dark", hsl: [220, 40, 15] },
    ];
    await expect.poll(() => saves).toEqual(leftSoFar);

    // Enter saves too, and leaving the field afterwards doesn't save twice.
    await lightness.press("Enter");
    await expect(lightness).toHaveValue("30");
    const entered = [...leftSoFar, { theme: "dark", hsl: [220, 40, 30] }];
    await expect.poll(() => saves).toEqual(entered);

    // An emptied field leaves the page alone.
    await hue.fill("");
    await page.waitForTimeout(200);
    expect(await themeColor(page, "dark")).toEqual([220, 40, 30]);

    // Left empty, it takes back its number, even after a digit was previewed.
    await hue.fill("9");
    await expect.poll(() => themeColor(page, "dark")).toEqual([9, 40, 30]);
    await hue.fill("");
    await hue.blur();
    await expect(hue).toHaveValue("220");
    await expect.poll(() => themeColor(page, "dark")).toEqual([220, 40, 30]);
    expect(saves).toEqual(entered);

    expect(await themeColor(page, "dark")).toEqual([220, 40, 30]);
    expect(await themeColor(page, "light")).toEqual([60, 10, 100]);

    // Each mode's button carries its own color: dark's is the page's now.
    const backgroundOf = (locator: Locator) =>
      locator.evaluate((node) => getComputedStyle(node).backgroundColor);
    const modeColor = (name: string) =>
      backgroundOf(
        page.getByRole("radio", { name }).locator("span[aria-hidden]"),
      );
    const pageColor = await backgroundOf(page.getByRole("menu"));
    expect(await modeColor("Toggle dark mode")).toBe(pageColor);
    expect(await modeColor("Toggle light mode")).toBe("rgb(255, 255, 255)");
    await expect(colorField(page)).toHaveAttribute(
      "aria-valuetext",
      "Hue 220, saturation 40%",
    );

    // Custom is closed again the next time the panel opens.
    await page.keyboard.press("Escape");
    await expect(colorField(page)).toHaveCount(0);
    await openAppearance(page);
    await expect(custom).toHaveAttribute("aria-expanded", "false");
  });
});
