import { randomBytes } from "node:crypto";
import { expect } from "@playwright/test";
import { signUp } from "./auth";
import { PUBLICATIONS_APP_PORT } from "./ports";
import { readPublicationConnection as connection } from "./publication-sync";
import { openSidebar } from "./sidebar";
import type { Page } from "@playwright/test";

/** Opens Connections on the Atmosphere pane. */
export async function openAtmosphere(page: Page) {
  await page.goto("/");
  await expect(async () => {
    await openSidebar(page);
    await expect(
      page.getByRole("button", { name: "Connections", exact: true }).first(),
    ).toBeInViewport();
  }).toPass({ timeout: 20_000 });
  await page
    .getByRole("button", { name: "Connections", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: /^Atmosphere/ }).click();
  await expect(page.getByText("Connect your Atmosphere account")).toBeVisible();
}

/** Signs up a user and links a fresh fixture DID with the identity-only grant. */
export async function linkUser(page: Page) {
  const suffix = randomBytes(12)
    .toString("hex")
    .replaceAll("0", "a")
    .replaceAll("1", "b")
    .replaceAll("8", "c")
    .replaceAll("9", "d");
  const did = `did:plc:${suffix}`;
  await signUp({
    page,
    name: "Publication Tester",
    email: `${suffix}@example.com`,
    password: "testpassword123",
  });
  await openAtmosphere(page);
  await page.getByLabel("Connect with your Atmosphere handle").fill(did);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByRole("link", { name: "Approve", exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(`127\\.0\\.0\\.1:${PUBLICATIONS_APP_PORT}`),
  );
  await expect
    .poll(async () => (await connection(did))?.scopes)
    .toBe("atproto");
  return did;
}
