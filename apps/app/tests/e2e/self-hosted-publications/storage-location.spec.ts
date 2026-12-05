import { expect, test } from "@playwright/test";
import { linkUser, openAtmosphere } from "../fixtures/atmosphere";
import {
  readPublicationConnection as connection,
  pdsControl,
  seedLocalPublication,
  seedPublication,
  seedRemoteSubscription,
  SUBSCRIPTION_COLLECTION,
} from "../fixtures/publication-sync";
import type { Page } from "@playwright/test";

/** A subscription another app wrote under its own key, with sync off in Serial. */
async function seedSubscriptions(did: string, names: string[]) {
  for (const name of names) {
    const publication = await seedPublication(did, name);
    await seedRemoteSubscription(did, `other-app-${name}`, publication.uri);
  }
}
const isSubscription = (record: { uri: string }) =>
  record.uri.includes(`/${SUBSCRIPTION_COLLECTION}/`);
async function publicSubscriptions(did: string) {
  const { records } = await pdsControl({ operation: "inspect", repo: did });
  return records.filter(isSubscription);
}
async function privateSubscriptions(did: string) {
  const { privateRecords } = await pdsControl({
    operation: "inspect",
    repo: did,
  });
  return privateRecords.filter(isSubscription);
}
/** The whole permission Serial asks for, as the connection stores it. */
const SPACE_SCOPE = `space:computer.serial.library?collection=${SUBSCRIPTION_COLLECTION}&manage=create`;
/** The action when pressing it sends the user to consent first. */
const CONSENT_CHANGE = "Update Permissions and Change Location";
const storageRow = (page: Page, location: string) =>
  page.getByRole("button", { name: new RegExp(`^${location}`) });
/** The location has changed and every record has arrived. */
async function expectSettled(did: string, location: "public" | "private") {
  await expect
    .poll(
      async () => {
        const row = await connection(did);
        return [row?.storageLocation, row?.storageMove];
      },
      // The move runs in the background, behind whatever the queue holds.
      { timeout: 30_000 },
    )
    .toEqual([location, null]);
}
/** Changes to the private space through consent, moving what is saved. */
async function moveToPrivateSpace(page: Page, did: string) {
  await openAtmosphere(page);
  await storageRow(page, "Public repository").click();
  await storageRow(page, "Private space").click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: CONSENT_CHANGE, exact: true }).click();
  await page.getByRole("link", { name: "Approve", exact: true }).click();
  await expectSettled(did, "private");
}

test("moves subscriptions into a private space after consent, and back with a copy kept", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const did = await linkUser(page);
  await seedSubscriptions(did, ["one", "two"]);

  await openAtmosphere(page);
  await expect(storageRow(page, "Public repository")).toContainText(
    "2 subscriptions",
  );
  await storageRow(page, "Public repository").click();
  await expect(
    page.getByText("Choose where Serial keeps your Atmosphere data"),
  ).toBeVisible();
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeDisabled();
  await storageRow(page, "Private space").click();
  await next.click();
  await expect(
    page.getByText(
      "2 subscriptions move to your private space and leave your public repository.",
    ),
  ).toBeVisible();
  // The identity-only grant covers neither the space nor the public deletes,
  // and the button that asks for them says so.
  await page.getByRole("button", { name: CONSENT_CHANGE, exact: true }).click();
  // Nothing changes until consent comes back.
  await expect(
    page.getByRole("heading", { name: "Authorize Serial" }),
  ).toBeVisible();
  expect((await connection(did))?.storageLocation).toBe("public");
  await page.getByRole("link", { name: "Approve", exact: true }).click();

  // Sync is off, and the data moves all the same.
  await expectSettled(did, "private");
  expect((await connection(did))?.scopes?.split(" ")).toContain(SPACE_SCOPE);
  expect(await publicSubscriptions(did)).toEqual([]);
  expect(await privateSubscriptions(did)).toHaveLength(2);
  await openAtmosphere(page);
  await expect(storageRow(page, "Private space")).toContainText(
    "2 subscriptions",
  );

  // Back to public, keeping a copy: the grant already covers it.
  await storageRow(page, "Private space").click();
  await storageRow(page, "Public repository").click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page
    .getByRole("radio", { name: /Keep a copy in your private space/ })
    .click();
  await page
    .getByRole("button", { name: "Change location", exact: true })
    .click();
  await expectSettled(did, "public");
  await expect(storageRow(page, "Public repository")).toContainText(
    "2 subscriptions",
  );
  expect(await publicSubscriptions(did)).toHaveLength(2);
  expect(await privateSubscriptions(did)).toHaveLength(2);
});

test("exports to the private space and writes nothing to the public repository", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const did = await linkUser(page);
  const userId = (await connection(did))!.userId!;
  const local = await seedPublication(did, "local");
  await seedLocalPublication(userId, local);
  await moveToPrivateSpace(page, did);

  await openAtmosphere(page);
  await page
    .getByRole("radio", { name: "Export to Atmosphere", exact: true })
    .click();
  // The private space is where exports go, and the grant already reaches it.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Settings saved", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await connection(did))?.subscriptionJobResult, {
      timeout: 45_000,
    })
    .toMatchObject({ status: "completed", failed: 0 });

  expect(
    (await privateSubscriptions(did)).map((record) => record.value.publication),
  ).toEqual([local.uri]);
  expect(await publicSubscriptions(did)).toEqual([]);
  const { writes } = await pdsControl({ operation: "inspect", repo: did });
  expect(
    writes.filter((write) => write.uri.startsWith(`at://${did}/`)),
  ).toEqual([]);
});

test("leaves everything in place when consent is denied", async ({ page }) => {
  test.setTimeout(120_000);
  const did = await linkUser(page);
  await seedSubscriptions(did, ["one"]);
  await openAtmosphere(page);
  await storageRow(page, "Public repository").click();
  await storageRow(page, "Private space").click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: CONSENT_CHANGE, exact: true }).click();
  await page.getByRole("link", { name: "Deny", exact: true }).click();
  await expect(storageRow(page, "Public repository")).toBeVisible();
  expect(await connection(did)).toMatchObject({
    storageLocation: "public",
    storageMove: null,
    scopes: "atproto",
  });
  expect(await publicSubscriptions(did)).toHaveLength(1);
});

test("disables Private space with its helper text on a PDS without spaces", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const did = await linkUser(page);
  await pdsControl({ operation: "disable-spaces", repo: did });
  await openAtmosphere(page);
  await storageRow(page, "Public repository").click();
  await expect(storageRow(page, "Private space")).toBeDisabled();
  await expect(storageRow(page, "Private space")).toContainText(
    "Your PDS doesn't support private spaces yet.",
  );
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeDisabled();
});

test("disables Private space once the PDS returns a grant without it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const did = await linkUser(page);
  await openAtmosphere(page);
  await storageRow(page, "Public repository").click();
  await storageRow(page, "Private space").click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // The earlier check passed; the permission request is the real test.
  await pdsControl({ operation: "disable-spaces", repo: did });
  await page.getByRole("button", { name: CONSENT_CHANGE, exact: true }).click();
  await page.getByRole("link", { name: "Approve", exact: true }).click();
  await expect(storageRow(page, "Private space")).toBeDisabled();
  await expect(storageRow(page, "Private space")).toContainText(
    "Your PDS doesn't support private spaces yet.",
  );
  expect((await connection(did))?.storageLocation).toBe("public");
});
