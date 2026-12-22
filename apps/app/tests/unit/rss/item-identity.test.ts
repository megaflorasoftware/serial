import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createBookmarkTestDatabase } from "../bookmarks/database";
import type { ItemObservation } from "~/server/rss/itemObservation";
import { feedItemAliases, feedItems, feeds, user } from "~/server/db/schema";
import { rssObservation } from "~/server/rss/itemObservation";
import { writeObservedItems } from "~/server/rss/writeItems";

vi.mock("~/lib/semaphore", () => ({
  dbSemaphore: { run: <T>(fn: () => T) => fn() },
}));

let fixture: Awaited<ReturnType<typeof createBookmarkTestDatabase>>;
let feed: typeof feeds.$inferSelect;

beforeEach(async () => {
  fixture = await createBookmarkTestDatabase();
  await fixture.database.insert(user).values({
    id: "reader",
    name: "Reader",
    email: "reader@example.com",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  feed = (
    await fixture.database
      .insert(feeds)
      .values({
        userId: "reader",
        name: "Feed",
        platform: "website",
        imageUrl: "",
      })
      .returning()
  )[0]!;
});

afterEach(() => fixture.cleanup());

function observation(path: string) {
  return rssObservation({
    id: "reused-guid",
    url: `https://example.com/${path}`,
    title: path,
    author: "Author",
    publishedDate: "2026-09-15T12:00:00Z",
  });
}

it.each([true, false])(
  "keeps distinct RSS URLs with the same GUID, same batch=%s",
  async (sameBatch) => {
    if (sameBatch) {
      await writeObservedItems(fixture.database, feed, [
        observation("a"),
        observation("b"),
      ]);
    } else {
      await writeObservedItems(fixture.database, feed, [observation("a")]);
      await writeObservedItems(fixture.database, feed, [observation("b")]);
    }
    const items = await fixture.database.select().from(feedItems);
    expect(items.map((item) => item.url).sort()).toEqual([
      "https://example.com/a",
      "https://example.com/b",
    ]);
  },
);

function documentAt(path: string, key: string): ItemObservation {
  return {
    ...observation(path),
    kind: "atproto",
    key: `at://did:plc:alice/site.standard.document/${key}`,
    title: key,
  };
}

function write(...items: ItemObservation[]) {
  return writeObservedItems(fixture.database, feed, items);
}

it.each(["new", "existing", "same batch"])(
  "keeps a moved document when another claims its old URL (%s)",
  async (scenario) => {
    const first = documentAt("a", "first");
    const moved = documentAt("b", "first");
    const second = documentAt("a", "second");
    const original = (await write(first)).items[0]!;
    const saved = {
      isWatchLater: true,
      isWatchLaterUpdatedAt: new Date("2026-09-15"),
      isWatched: true,
      isWatchedUpdatedAt: new Date("2026-09-16"),
      progress: 75,
    };
    await fixture.database
      .update(feedItems)
      .set(saved)
      .where(eq(feedItems.id, original.id));
    const previous =
      scenario === "existing"
        ? (await write(documentAt("c", "second"))).items[0]
        : undefined;
    let result;
    if (scenario === "same batch") {
      result = await write(moved, second);
    } else {
      await write(moved);
      expect((await write(observation("a"))).items).toMatchObject([
        { id: original.id },
      ]);
      result = await write(second);
    }
    expect(result.removedItemIds).toEqual([]);
    const owner = result.items.find((item) => item.url === second.url)!;
    expect(owner).toBeDefined();
    expect(owner.id).not.toBe(original.id);
    if (scenario === "existing") expect(owner.id).toBe(previous?.id);
    expect((await write(observation("a"))).items).toMatchObject([
      { id: owner.id },
    ]);
    expect(await write(second, observation("a"), moved)).toEqual({
      items: [],
      removedItemIds: [],
    });
    const rows = await fixture.database.select().from(feedItems);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === original.id)).toMatchObject({
      atprotoUri: first.key,
      url: moved.url,
      ...saved,
    });
    expect(rows.find((row) => row.id === owner.id)).toMatchObject({
      atprotoUri: second.key,
      url: second.url,
      isWatchLater: false,
      isWatchLaterUpdatedAt: null,
      isWatched: false,
      isWatchedUpdatedAt: null,
      progress: 0,
    });
  },
);

it.each([true, false])(
  "only falls back to a document's RSS URL while it still owns it, reused=%s",
  async (reused) => {
    const rss = observation("a");
    const first = documentAt("a", "first");
    const original = (await write(first, rss)).items[0]!;
    await write(documentAt("b", "first"));
    if (reused) await write(documentAt("a", "second"));

    const pathless = { ...first, url: first.key };
    expect(await write(pathless)).toMatchObject({
      items: [{ id: original.id, url: reused ? first.key : rss.url }],
      removedItemIds: [],
    });
    expect(await write(pathless)).toEqual({ items: [], removedItemIds: [] });
  },
);

it("ignores an ambiguous historical RSS alias and preserves document state", async () => {
  const document = {
    ...observation("old"),
    kind: "atproto" as const,
    key: "at://did:plc:alice/site.standard.document/post",
  };
  const original = (
    await writeObservedItems(fixture.database, feed, [
      document,
      observation("old"),
    ])
  ).items[0]!;
  await fixture.database
    .update(feedItems)
    .set({
      isWatchLater: true,
      isWatchLaterUpdatedAt: new Date(),
      progress: 75,
    })
    .where(eq(feedItems.id, original.id));
  // Earlier versions/backfills may have created a GUID alias for the document.
  await fixture.database
    .insert(feedItemAliases)
    .values({
      feedId: feed.id,
      locator: "rss:reused-guid",
      itemId: original.id,
    })
    .onConflictDoNothing();
  const other = (
    await writeObservedItems(fixture.database, feed, [observation("new")])
  ).items[0]!;
  const refreshed = await writeObservedItems(fixture.database, feed, [
    observation("new"),
  ]);
  expect(refreshed.removedItemIds).toEqual([]);
  expect(await fixture.database.select().from(feedItems)).toHaveLength(2);
  expect(
    await fixture.database
      .select()
      .from(feedItems)
      .where(eq(feedItems.id, original.id))
      .get(),
  ).toMatchObject({
    atprotoUri: document.key,
    url: document.url,
    isWatchLater: true,
    progress: 75,
  });
  const merged = await writeObservedItems(fixture.database, feed, [
    { ...document, url: other.url },
  ]);
  expect(merged.removedItemIds).toEqual([other.id]);
  expect(await fixture.database.select().from(feedItems)).toMatchObject([
    { id: original.id, url: other.url, isWatchLater: true, progress: 75 },
  ]);
});
