import { and, count, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { adminProcedure } from "./base";
import { computeRetentionStats, RETENTION_TRACKED_SPAN_MS } from "./retention";
import { feeds, session, user } from "~/server/db/schema";
import { db } from "~/server/db";

// Time range schema for stats
const timeRangeSchema = z.enum(["30d", "1y", "all"]);

function getTimeRangeParams(timeRange: z.infer<typeof timeRangeSchema>) {
  const now = new Date();
  switch (timeRange) {
    case "30d":
      return {
        startDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        groupBy: "%Y-%m-%d",
      };
    case "1y":
      return {
        startDate: new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000),
        groupBy: "%Y-%W",
      };
    case "all":
      return {
        startDate: null,
        groupBy: "%Y-%m",
      };
  }
}

function fillDateGaps(
  results: Array<{ date: string; count: number }>,
  timeRange: z.infer<typeof timeRangeSchema>,
  startDate: Date | null,
): Array<{ date: string; count: number }> {
  if (results.length === 0) return results;

  const existing = new Map(results.map((r) => [r.date, r.count]));
  const now = new Date();
  const keys: string[] = [];

  if (timeRange === "30d") {
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      keys.push(`${yyyy}-${mm}-${dd}`);
    }
  } else if (timeRange === "1y") {
    // Generate week keys matching SQLite strftime("%Y-%W")
    // Walk day-by-day from startDate to now, collect unique week keys
    const start =
      startDate ?? new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    const seen = new Set<string>();
    for (
      let d = new Date(start);
      d <= now;
      d = new Date(d.getTime() + 24 * 60 * 60 * 1000)
    ) {
      const yyyy = d.getFullYear();
      // SQLite %W: week starts Monday, Jan 1 = week 00
      const jan1 = new Date(yyyy, 0, 1);
      const dayOfYear = Math.floor(
        (d.getTime() - jan1.getTime()) / (24 * 60 * 60 * 1000),
      );
      // %W counts Monday-starting weeks; Jan 1 day-of-week: 0=Sun..6=Sat
      const jan1Day = jan1.getDay();
      const mondayOffset = jan1Day === 0 ? 6 : jan1Day - 1;
      const weekNum = Math.floor((dayOfYear + mondayOffset) / 7);
      const key = `${yyyy}-${String(weekNum).padStart(2, "0")}`;
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  } else {
    // "all": months from earliest result to now
    const earliest = results[0]!.date; // already sorted by date, length checked above
    const parts = earliest.split("-").map(Number);
    const startYear = parts[0]!;
    const startMonth = parts[1]!;
    const endYear = now.getFullYear();
    const endMonth = now.getMonth() + 1;
    for (
      let y = startYear, m = startMonth;
      y < endYear || (y === endYear && m <= endMonth);
      m++
    ) {
      if (m > 12) {
        m = 1;
        y++;
      }
      keys.push(`${y}-${String(m).padStart(2, "0")}`);
    }
  }

  return keys.map((key) => ({ date: key, count: existing.get(key) ?? 0 }));
}

// Get sign-up stats grouped by time period
export const getSignupStats = adminProcedure
  .input(z.object({ timeRange: timeRangeSchema }))
  .handler(async ({ input }) => {
    const { startDate, groupBy } = getTimeRangeParams(input.timeRange);

    const dateGroup = sql<string>`strftime(${groupBy}, datetime(${user.createdAt}, 'unixepoch'))`;

    const query = db
      .select({
        date: dateGroup,
        count: count(),
      })
      .from(user);

    const results = startDate
      ? await query
          .where(gte(user.createdAt, startDate))
          .groupBy(dateGroup)
          .orderBy(dateGroup)
          .all()
      : await query.groupBy(dateGroup).orderBy(dateGroup).all();

    const stats = results.map((r) => ({ date: r.date, count: r.count }));
    return {
      stats: fillDateGaps(stats, input.timeRange, startDate),
    };
  });

// Get sign-in stats grouped by time period
export const getSigninStats = adminProcedure
  .input(z.object({ timeRange: timeRangeSchema }))
  .handler(async ({ input }) => {
    const { startDate, groupBy } = getTimeRangeParams(input.timeRange);

    const dateGroup = sql<string>`strftime(${groupBy}, datetime(${session.createdAt}, 'unixepoch'))`;

    // Build where clause - always exclude impersonation sessions
    const whereClause = startDate
      ? and(isNull(session.impersonatedBy), gte(session.createdAt, startDate))
      : isNull(session.impersonatedBy);

    const results = await db
      .select({
        date: dateGroup,
        count: count(),
      })
      .from(session)
      .where(whereClause)
      .groupBy(dateGroup)
      .orderBy(dateGroup)
      .all();

    const stats = results.map((r) => ({ date: r.date, count: r.count }));
    return {
      stats: fillDateGaps(stats, input.timeRange, startDate),
    };
  });

// Get retention by 30-day window since signup (0-12)
export const getRetentionStats = adminProcedure.handler(async () => {
  const [users, sessions] = await Promise.all([
    db.select({ id: user.id, signedUpAt: user.createdAt }).from(user).all(),
    // Impersonation is not the user's own use. Sessions starting after the
    // last shown window cannot touch it.
    db
      .select({
        userId: session.userId,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      })
      .from(session)
      .innerJoin(user, eq(session.userId, user.id))
      .where(
        and(
          isNull(session.impersonatedBy),
          sql`${session.createdAt} < ${user.createdAt} + ${RETENTION_TRACKED_SPAN_MS / 1000}`,
        ),
      )
      .all(),
  ]);

  return { stats: computeRetentionStats({ users, sessions, now: new Date() }) };
});

// Get distribution of feed counts per user (how many users have N feeds)
export const getFeedCountDistribution = adminProcedure.handler(async () => {
  // Count all feeds per user (subquery)
  const allFeedsSq = db
    .select({
      userId: feeds.userId,
      feedCount: count().as("feed_count"),
    })
    .from(feeds)
    .groupBy(feeds.userId)
    .as("user_feeds");

  // Aggregate: how many users have each feed count
  const allFeedCounts = await db
    .select({
      feedCount: allFeedsSq.feedCount,
      userCount: count(),
    })
    .from(allFeedsSq)
    .groupBy(sql`${allFeedsSq.feedCount}`)
    .orderBy(sql`${allFeedsSq.feedCount}`)
    .all();

  // Count active feeds per user (subquery)
  const activeFeedsSq = db
    .select({
      userId: feeds.userId,
      feedCount: count().as("feed_count"),
    })
    .from(feeds)
    .where(eq(feeds.isActive, true))
    .groupBy(feeds.userId)
    .as("active_user_feeds");

  // Aggregate: how many users have each active feed count
  const activeFeedCounts = await db
    .select({
      feedCount: activeFeedsSq.feedCount,
      userCount: count(),
    })
    .from(activeFeedsSq)
    .groupBy(sql`${activeFeedsSq.feedCount}`)
    .orderBy(sql`${activeFeedsSq.feedCount}`)
    .all();

  // Merge into a single array keyed by feedCount
  const allMap = new Map(allFeedCounts.map((r) => [r.feedCount, r.userCount]));
  const activeMap = new Map(
    activeFeedCounts.map((r) => [r.feedCount, r.userCount]),
  );

  const maxFeedCount = Math.max(
    ...allFeedCounts.map((r) => r.feedCount),
    ...activeFeedCounts.map((r) => r.feedCount),
    0,
  );

  const distribution = [];
  for (let i = 1; i <= maxFeedCount; i++) {
    const allUsers = allMap.get(i) ?? 0;
    const activeUsers = activeMap.get(i) ?? 0;
    if (allUsers > 0 || activeUsers > 0) {
      distribution.push({
        feedCount: i,
        allUsers,
        activeUsers,
      });
    }
  }

  return { distribution };
});
