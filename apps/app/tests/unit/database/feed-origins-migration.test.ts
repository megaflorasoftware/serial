import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyJournalRange,
  FEATURE_TAG,
  MIGRATIONS_DIRECTORY,
  POST_MIGRATIONS_DIRECTORY,
  readJournal,
  statements,
} from "./migration-journal";

async function columnNames(
  client: ReturnType<typeof createClient>,
  table: string,
) {
  return (await client.execute(`PRAGMA table_info(${table})`)).rows.map(
    (row) => row.name,
  );
}

// Unrelated migrations that came after the feature's. A publication
// subscriptions backfill belongs in FEATURE_TAG, never in this list.
const LATER_MIGRATIONS = ["0050_lumpy_black_queen", "0051_useful_vulcan"];

describe("publication subscriptions migration", () => {
  const cleanupDirectories: string[] = [];

  afterEach(() => {
    for (const directory of cleanupDirectories.splice(0)) {
      rmSync(directory, { recursive: true });
    }
  });

  function openFreshClient() {
    const directory = mkdtempSync(join(tmpdir(), "serial-feed-origins-"));
    cleanupDirectories.push(directory);
    return createClient({ url: `file:${directory}/database.sqlite` });
  }

  it("keeps one migration and final snapshot without separate backfills", () => {
    const journal = readJournal();
    expect(
      journal.entries
        .filter(({ idx }) => idx >= 49)
        .map(({ idx, tag }) => ({ idx, tag })),
    ).toEqual([
      { idx: 49, tag: FEATURE_TAG },
      ...LATER_MIGRATIONS.map((tag, offset) => ({ idx: 50 + offset, tag })),
    ]);
    expect(
      readdirSync(POST_MIGRATIONS_DIRECTORY).filter(
        (name) => Number(name.slice(0, 4)) >= 49,
      ),
    ).toEqual([]);
    expect(
      readdirSync(`${MIGRATIONS_DIRECTORY}/meta`).filter(
        (name) =>
          name.endsWith("_snapshot.json") && Number(name.slice(0, 4)) >= 49,
      ),
    ).toEqual(
      [FEATURE_TAG, ...LATER_MIGRATIONS].map(
        (tag) => `${tag.slice(0, 4)}_snapshot.json`,
      ),
    );
    const snapshot = JSON.parse(
      readFileSync(`${MIGRATIONS_DIRECTORY}/meta/0049_snapshot.json`, "utf8"),
    ) as { prevId: string };
    const previous = JSON.parse(
      readFileSync(`${MIGRATIONS_DIRECTORY}/meta/0048_snapshot.json`, "utf8"),
    ) as { id: string };
    expect(snapshot.prevId).toBe(previous.id);
  });

  it("moves legacy fetch state onto one RSS origin per feed and drops the columns", async () => {
    const client = openFreshClient();
    const journal = readJournal();
    const createIndex = journal.entries.find(
      ({ tag }) => tag === FEATURE_TAG,
    )!.idx;

    try {
      await applyJournalRange(client, journal.entries, 0, createIndex - 1, {
        withPostMigrations: true,
      });

      const now = 1_700_000_000;
      await client.execute({
        sql: `INSERT INTO serial_user
          (id, name, email, email_verified, created_at, updated_at)
          VALUES ('legacy-user', 'Legacy User', 'legacy@example.com', 1, ?, ?)`,
        args: [now, now],
      });
      await client.execute({
        sql: `INSERT INTO serial_feed
          (id, user_id, name, url, image_url, platform, open_location,
           created_at, updated_at, last_fetched_at, next_fetch_at, is_active,
           etag, last_modified_header)
          VALUES
          (1, 'legacy-user', 'Fetched', 'https://example.com/a.xml', 'https://example.com/a.png',
           'website', 'serial', ?, ?, ?, ?, 1, '"etag-a"', 'Mon, 01 Jan 2024 00:00:00 GMT'),
          (2, 'legacy-user', 'Never fetched', 'https://example.com/b.xml', '',
           'youtube', 'serial', ?, ?, NULL, NULL, 0, NULL, NULL),
          (3, 'legacy-user', 'Duplicate', 'https://example.com/a.xml', '',
           'website', 'serial', ?, ?, NULL, NULL, 1, NULL, NULL),
          (4, 'legacy-user', '', '', '',
           'website', 'serial', ?, ?, NULL, ?, 0, NULL, NULL)`,
        args: [
          now,
          now,
          now - 60,
          now + 3600,
          now,
          now,
          now,
          now,
          now,
          now,
          now + 3600,
        ],
      });

      await client.execute(`INSERT INTO serial_atproto_connections
        (id, user_id, did, created_at, updated_at)
        VALUES ('connection', 'legacy-user', 'did:plc:legacy', ${now}, ${now})`);
      for (const [id, feedId, content] of [
        ["body", 1, "<p>Article</p>"],
        ["empty", 1, ""],
        ["whitespace", 3, " "],
        ["video", 2, "Video description"],
      ] as const) {
        await client.execute({
          sql: `INSERT INTO serial_feed_item
            (id, feed_id, content_id, title, author, url, content, posted_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'Author', ?, ?, ?, ?, ?)`,
          args: [
            id,
            feedId,
            id,
            id,
            `https://example.com/${id}`,
            content,
            now,
            now,
            now,
          ],
        });
      }
      await client.execute(
        "UPDATE serial_feed_item SET thumbnail = 'https://example.com/retained.png', is_watched = 1, is_watch_later = 1, progress = 42",
      );
      const readerStateBefore = (
        await client.execute(
          "SELECT id, thumbnail, is_watched, is_watch_later, progress FROM serial_feed_item ORDER BY id",
        )
      ).rows;
      const beforeMigration = Math.floor(Date.now() / 1000);

      await applyJournalRange(
        client,
        journal.entries,
        createIndex,
        createIndex,
        {
          withPostMigrations: true,
        },
      );

      const origins = (
        await client.execute(
          `SELECT feed_id, user_id, kind, locator, etag, last_modified_header,
                  last_fetched_at, next_fetch_at, source_name, source_image_url
           FROM serial_feed_origin JOIN serial_feed_origin_rss ON origin_id = id ORDER BY feed_id`,
        )
      ).rows;
      expect(origins).toHaveLength(4);
      expect(origins[0]).toMatchObject({
        feed_id: 1,
        user_id: "legacy-user",
        kind: "rss",
        locator: "https://example.com/a.xml",
        etag: null,
        last_modified_header: null,
        last_fetched_at: now - 60,
        next_fetch_at: now + 3600,
        source_name: "Fetched",
        source_image_url: "https://example.com/a.png",
      });
      expect(origins[1]).toMatchObject({
        feed_id: 2,
        kind: "rss",
        locator: "https://example.com/b.xml",
        etag: null,
        last_fetched_at: null,
        next_fetch_at: null,
      });
      // Legacy duplicate URLs per user survive the backfill untouched.
      expect(origins[2]).toMatchObject({
        feed_id: 3,
        locator: "https://example.com/a.xml",
      });
      // An active Feed with no legacy schedule becomes due at once.
      expect(Number(origins[2]!.next_fetch_at)).toBeGreaterThanOrEqual(
        beforeMigration,
      );
      expect(Number(origins[2]!.next_fetch_at)).toBeLessThanOrEqual(
        Math.floor(Date.now() / 1000),
      );

      // An inactive Feed is unscheduled even when it carried a legacy time.
      expect(origins[3]).toMatchObject({
        feed_id: 4,
        locator: "",
        source_name: "",
        next_fetch_at: null,
      });
      const legacyFeeds = (
        await client.execute(
          "SELECT id, name, name_edited_at, site_url, is_active, created_at, updated_at FROM serial_feed ORDER BY id",
        )
      ).rows;
      for (const feed of legacyFeeds.slice(0, 3)) {
        expect(Number(feed.name_edited_at)).toBeGreaterThanOrEqual(
          beforeMigration,
        );
        expect(Number(feed.name_edited_at)).toBeLessThanOrEqual(
          Math.floor(Date.now() / 1000),
        );
        expect(feed).toMatchObject({
          site_url: null,
          created_at: now,
          updated_at: now,
        });
      }
      expect(legacyFeeds[1]).toMatchObject({
        name: "Never fetched",
        is_active: 0,
      });
      expect(legacyFeeds[3]).toMatchObject({
        name: "",
        name_edited_at: null,
        is_active: 0,
      });
      // No item is rewritten for the new columns: body_source stays NULL on
      // every row from before the migration, whatever its content.
      expect(
        (
          await client.execute(
            "SELECT id, body_source, source_kind, atproto_uri, tags FROM serial_feed_item ORDER BY id",
          )
        ).rows,
      ).toEqual([
        {
          id: "body",
          body_source: null,
          source_kind: "rss",
          atproto_uri: null,
          tags: "[]",
        },
        {
          id: "empty",
          body_source: null,
          source_kind: "rss",
          atproto_uri: null,
          tags: "[]",
        },
        {
          id: "video",
          body_source: null,
          source_kind: "rss",
          atproto_uri: null,
          tags: "[]",
        },
        {
          id: "whitespace",
          body_source: null,
          source_kind: "rss",
          atproto_uri: null,
          tags: "[]",
        },
      ]);
      expect(await columnNames(client, "serial_feed_item_page_image")).toEqual(
        [],
      );
      expect(
        (
          await client.execute(
            "SELECT id, thumbnail, is_watched, is_watch_later, progress FROM serial_feed_item ORDER BY id",
          )
        ).rows,
      ).toEqual(readerStateBefore);
      expect(
        (
          await client.execute(
            "SELECT onboarding_complete, onboarding_step FROM serial_user",
          )
        ).rows,
      ).toEqual([{ onboarding_complete: 1, onboarding_step: null }]);
      expect(
        (
          await client.execute(
            "SELECT import_subscriptions, export_subscriptions, import_as_inactive, sync_settings_version, subscription_backfill_started FROM serial_atproto_connections",
          )
        ).rows,
      ).toEqual([
        {
          import_subscriptions: 0,
          export_subscriptions: 0,
          import_as_inactive: 0,
          sync_settings_version: 0,
          subscription_backfill_started: 0,
        },
      ]);
      // New accounts and Feeds retain their ordinary defaults after the upgrade.
      await client.execute(`INSERT INTO serial_user (id, name, email, email_verified, created_at, updated_at)
        VALUES ('new', 'New', 'new@example.com', 0, ${now}, ${now})`);
      expect(
        (
          await client.execute(
            "SELECT onboarding_complete, onboarding_step FROM serial_user WHERE id = 'new'",
          )
        ).rows,
      ).toEqual([{ onboarding_complete: 0, onboarding_step: null }]);
      await client.execute(`INSERT INTO serial_feed (user_id, name, platform, created_at, updated_at)
        VALUES ('new', 'New feed', 'website', ${now}, ${now})`);
      expect(
        (
          await client.execute(
            "SELECT name_edited_at FROM serial_feed WHERE user_id = 'new'",
          )
        ).rows,
      ).toEqual([{ name_edited_at: null }]);
      await client.execute(`INSERT INTO serial_atproto_subscription_mirror
        (connection_id, publication_uri, record_uri, feed_id, provenance, created_at, updated_at)
        VALUES ('connection', 'at://publication', 'at://subscription', 1, 'serial', ${now}, ${now})`);

      const feedColumns = await columnNames(client, "serial_feed");
      for (const dropped of [
        "url",
        "etag",
        "last_modified_header",
        "last_fetched_at",
        "next_fetch_at",
      ]) {
        expect(feedColumns).not.toContain(dropped);
      }
      expect(feedColumns).toContain("is_active");

      // Feed children cascade, while the mirror retains its deletion bookkeeping.
      await client.execute("DELETE FROM serial_feed WHERE id = 1");
      expect(
        (
          await client.execute(
            "SELECT count(*) AS value FROM serial_feed_origin WHERE feed_id = 1",
          )
        ).rows[0]?.value,
      ).toBe(0);
      expect(
        (
          await client.execute(
            "SELECT feed_id, import_state, import_retry_at, import_failures FROM serial_atproto_subscription_mirror",
          )
        ).rows,
      ).toEqual([
        {
          feed_id: 1,
          import_state: null,
          import_retry_at: null,
          import_failures: 0,
        },
      ]);
      expect(
        (
          await client.execute(
            "SELECT origin_id FROM serial_feed_origin_rss WHERE origin_id = 1",
          )
        ).rows,
      ).toEqual([]);
      expect((await client.execute("PRAGMA foreign_key_check")).rows).toEqual(
        [],
      );
    } finally {
      client.close();
    }
  });

  it("rolls back schema and data together if the migration fails", async () => {
    const client = openFreshClient();
    try {
      await applyJournalRange(client, readJournal().entries, 0, 48, {
        withPostMigrations: true,
      });
      await client.execute(`INSERT INTO serial_user
        (id, name, email, email_verified, created_at, updated_at)
        VALUES ('legacy', 'Legacy', 'legacy@example.com', 0, 1, 1)`);
      const migration = statements(
        readFileSync(`${MIGRATIONS_DIRECTORY}/${FEATURE_TAG}.sql`, "utf8"),
      );
      await expect(
        client.batch(
          [...migration, "INSERT INTO missing_table VALUES (1)"],
          "write",
        ),
      ).rejects.toThrow("missing_table");
      expect(await columnNames(client, "serial_feed")).toContain("url");
      expect(await columnNames(client, "serial_user")).not.toContain(
        "onboarding_complete",
      );
      expect(await columnNames(client, "serial_feed_origin")).toEqual([]);
      await client.batch(migration, "write");
      expect(
        (await client.execute("SELECT onboarding_complete FROM serial_user"))
          .rows,
      ).toEqual([{ onboarding_complete: 1 }]);
    } finally {
      client.close();
    }
  });

  it("applies the complete chain to a fresh database", async () => {
    const client = openFreshClient();
    const journal = readJournal();
    try {
      await applyJournalRange(
        client,
        journal.entries,
        0,
        journal.entries.at(-1)!.idx,
        { withPostMigrations: true },
      );
      expect(await columnNames(client, "serial_feed_origin")).toEqual(
        expect.arrayContaining(["feed_id", "kind", "locator", "next_fetch_at"]),
      );
      const indexes = (
        await client.execute("PRAGMA index_list(serial_feed_origin)")
      ).rows.map((row) => row.name);
      expect(indexes).toEqual(
        expect.arrayContaining([
          "feed_origin_feed_id_kind_unique",
          "feed_origin_user_id_kind_locator_idx",
          "feed_origin_due_idx",
        ]),
      );
      // The due index holds scheduled origins only.
      const dueIndex = await client.execute(
        "SELECT sql FROM sqlite_master WHERE name = 'feed_origin_due_idx'",
      );
      expect(String(dueIndex.rows[0]?.sql)).toMatch(
        /\(`user_id`,`next_fetch_at`,`feed_id`\) WHERE .*next_fetch_at.* is not null/i,
      );
      // Feed item lookups by override URL and by document hold only the rows
      // that have one; text items and RSS items add no NULL entries.
      const itemIndexes = await client.execute(
        `SELECT name, sql FROM sqlite_master
         WHERE name IN ('feed_item_feed_normalized_url_idx', 'feed_item_feed_atproto_uri_unique')
         ORDER BY name`,
      );
      expect(itemIndexes.rows.map((row) => String(row.sql))).toEqual([
        expect.stringMatching(
          /^CREATE UNIQUE INDEX .*\(`feed_id`,`atproto_uri`\) WHERE .*atproto_uri.* is not null$/i,
        ),
        expect.stringMatching(
          /^CREATE INDEX .*\(`feed_id`,`normalized_url`\) WHERE .*normalized_url.* is not null$/i,
        ),
      ]);
      // A lookup that names the column with bound values still seeks through
      // the partial index: the comparison itself rules out NULL.
      for (const [sql, indexName] of [
        [
          "SELECT id FROM serial_feed_item WHERE feed_id = ? AND normalized_url IN (?, ?, ?)",
          "feed_item_feed_normalized_url_idx",
        ],
        [
          "SELECT id FROM serial_feed_item WHERE feed_id = ? AND atproto_uri IN (?, ?, ?)",
          "feed_item_feed_atproto_uri_unique",
        ],
      ] as const) {
        const plan = await client.execute({
          sql: `EXPLAIN QUERY PLAN ${sql}`,
          args: Array.from(sql.matchAll(/\?/g), () => "lookup"),
        });
        expect(plan.rows.map((row) => String(row.detail))).toEqual([
          expect.stringContaining(`USING INDEX ${indexName} (feed_id=? AND `),
        ]);
      }
      // The mirror's primary key already leads with the connection, so every
      // read, the unlink delete and the connection cascade seek through it.
      expect(
        (
          await client.execute(
            "PRAGMA index_list(serial_atproto_subscription_mirror)",
          )
        ).rows.map((row) => row.name),
      ).toEqual(["sqlite_autoindex_serial_atproto_subscription_mirror_1"]);
      for (const sql of [
        "SELECT * FROM serial_atproto_subscription_mirror WHERE connection_id = ? AND visibility = ?",
        "DELETE FROM serial_atproto_subscription_mirror WHERE connection_id = ?",
      ]) {
        const plan = await client.execute({
          sql: `EXPLAIN QUERY PLAN ${sql}`,
          args: Array.from(sql.matchAll(/\?/g), () => "lookup"),
        });
        expect(plan.rows.map((row) => String(row.detail)).join("\n")).toMatch(
          /USING (COVERING )?INDEX sqlite_autoindex_serial_atproto_subscription_mirror_1 \(connection_id=\?/,
        );
      }
    } finally {
      client.close();
    }
  });
});
