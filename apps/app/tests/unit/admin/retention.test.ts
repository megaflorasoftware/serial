import { describe, expect, it } from "vitest";
import type {
  RetentionSession,
  RetentionUser,
} from "~/server/api/routers/admin/retention";
import {
  computeRetentionStats,
  LAST_RETENTION_WINDOW,
  RETENTION_WINDOW_MS,
} from "~/server/api/routers/admin/retention";
import { SESSION_EXPIRES_IN_SECONDS } from "~/server/auth/session";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-11-29T12:00:00Z");

function daysAgo(days: number) {
  return new Date(NOW.getTime() - days * DAY_MS);
}

function signedUp(id: string, ageDays: number): RetentionUser {
  return { id, signedUpAt: daysAgo(ageDays) };
}

/** A session spanning the given days after the user's signup. */
function usedBetween(
  user: RetentionUser,
  fromDay: number,
  toDay: number,
): RetentionSession {
  const at = (day: number) =>
    new Date(user.signedUpAt.getTime() + day * DAY_MS);
  return { userId: user.id, createdAt: at(fromDay), updatedAt: at(toDay) };
}

function stats(users: RetentionUser[], sessions: RetentionSession[]) {
  return computeRetentionStats({ users, sessions, now: NOW });
}

describe("admin retention", () => {
  it("only infers use from spans when sessions expire within one window", () => {
    expect(SESSION_EXPIRES_IN_SECONDS * 1000).toBeLessThanOrEqual(
      RETENTION_WINDOW_MS,
    );
  });

  it("counts every window a renewed session spans, not just its sign-in", () => {
    const user = signedUp("a", 400);
    const [, ...later] = stats([user], [usedBetween(user, 0, 100)]);

    expect(later.slice(0, 3).map((p) => p.activeUsers)).toEqual([1, 1, 1]);
    expect(later[3]?.activeUsers).toBe(0);
  });

  it("measures months as 30-day windows from signup", () => {
    const user = signedUp("a", 400);
    const points = stats([user], [usedBetween(user, 29, 29)]);

    expect(points[0]?.activeUsers).toBe(1);
    expect(points[1]?.activeUsers).toBe(0);
  });

  it("counts a user toward a window only after it has fully ended", () => {
    const veteran = signedUp("veteran", 400);
    const midWindow = signedUp("mid", 45);
    const points = stats(
      [veteran, midWindow],
      [usedBetween(veteran, 0, 400), usedBetween(midWindow, 0, 45)],
    );

    expect(points[0]).toMatchObject({ totalUsers: 2, activeUsers: 2 });
    expect(points[1]).toMatchObject({
      totalUsers: 1,
      activeUsers: 1,
      retentionRate: 100,
    });
  });

  it("includes users of any age and reaches the last window", () => {
    const old = signedUp("old", 1000);
    const lapsed = signedUp("lapsed", 500);
    const points = stats(
      [old, lapsed],
      [usedBetween(old, 0, 1000), usedBetween(lapsed, 0, 10)],
    );

    expect(points).toHaveLength(LAST_RETENTION_WINDOW + 1);
    expect(points[LAST_RETENTION_WINDOW]).toMatchObject({
      totalUsers: 2,
      activeUsers: 1,
      retentionRate: 50,
    });
  });

  it("counts users who never had a session as inactive", () => {
    const active = signedUp("active", 100);
    const silent = signedUp("silent", 100);
    const [month0] = stats([active, silent], [usedBetween(active, 0, 0)]);

    expect(month0).toMatchObject({
      totalUsers: 2,
      activeUsers: 1,
      retentionRate: 50,
    });
  });

  it("leaves a gap where no user has completed the window", () => {
    const user = signedUp("a", 75);
    const points = stats([user], [usedBetween(user, 0, 75)]);

    expect(points[1]?.retentionRate).toBe(100);
    expect(points[2]).toEqual({ month: 2, activeUsers: 0, totalUsers: 0 });
  });

  it("returns no points until someone completes their first window", () => {
    const user = signedUp("a", 10);
    expect(stats([user], [usedBetween(user, 0, 10)])).toEqual([]);
    expect(stats([], [])).toEqual([]);
  });

  it("limits cohorts to recent signups who completed the window", () => {
    const recent = signedUp("recent", 75);
    const newest = signedUp("newest", 20);
    const older = signedUp("older", 200);
    const points = stats(
      [recent, newest, older],
      [
        usedBetween(recent, 0, 0),
        usedBetween(newest, 0, 20),
        usedBetween(older, 0, 200),
      ],
    );

    expect(points[0]).toMatchObject({
      retention3mo: 100,
      active3mo: 1,
      total3mo: 1,
    });
    expect(points[1]).toMatchObject({
      retention3mo: 0,
      active3mo: 0,
      total3mo: 1,
    });
    expect(points[2]?.retention3mo).toBeUndefined();
    expect(points[0]).toMatchObject({ total6mo: 1, total9mo: 2 });
  });

  it("excludes users exactly at a cohort's age limit", () => {
    const edge = signedUp("edge", 90);
    const older = signedUp("older", 200);
    const points = stats(
      [edge, older],
      [usedBetween(edge, 0, 90), usedBetween(older, 0, 0)],
    );

    expect(points[0]?.retention3mo).toBeUndefined();
    expect(points[0]).toMatchObject({ retention6mo: 100, retention9mo: 100 });
    expect(points[1]).toMatchObject({
      retention6mo: 100,
      retention9mo: 50,
      active9mo: 1,
      total9mo: 2,
    });
  });

  it("counts a session that starts before signup from window 0", () => {
    const user = signedUp("a", 100);
    const points = stats([user], [usedBetween(user, -2, 3)]);

    expect(points).toHaveLength(LAST_RETENTION_WINDOW + 1);
    expect(points[0]).toMatchObject({ activeUsers: 1, totalUsers: 1 });
    expect(points[1]).toMatchObject({ activeUsers: 0, totalUsers: 1 });
  });

  it("ignores sessions for unknown users", () => {
    const user = signedUp("a", 100);
    const [month0] = stats(
      [user],
      [
        usedBetween(user, 0, 0),
        { ...usedBetween(user, 0, 0), userId: "deleted" },
      ],
    );

    expect(month0).toMatchObject({ totalUsers: 1, activeUsers: 1 });
  });
});
