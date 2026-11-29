/**
 * Admin retention: the share of users who used Serial in each 30-day
 * retention window after their signup.
 *
 * Activity comes from session lifespans. Better Auth renews a session at
 * most once a day while it is used and expires it SESSION_EXPIRES_IN_SECONDS
 * after its last renewal, so a stored session's renewals are always closer
 * together than that expiry. While the expiry is no longer than a window,
 * every window a session's [createdAt, updatedAt] span touches contains real
 * use. Sign-out and expired-session cleanup delete rows, so the result is a
 * lower bound.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Length of one retention window, shown as a "month" on the chart. */
export const RETENTION_WINDOW_MS = 30 * DAY_MS;

/** Highest window offset the chart shows; offsets run from 0 through this. */
export const LAST_RETENTION_WINDOW = 12;

/** Time after signup that any shown window can cover. */
export const RETENTION_TRACKED_SPAN_MS =
  (LAST_RETENTION_WINDOW + 1) * RETENTION_WINDOW_MS;

/** "Signed up in the last N months" cohorts, measured in windows. */
export const RETENTION_COHORT_WINDOWS = [3, 6, 9] as const;

type CohortWindow = (typeof RETENTION_COHORT_WINDOWS)[number];

export type RetentionUser = { id: string; signedUpAt: Date };

export type RetentionSession = {
  userId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type RetentionPoint = {
  month: number;
  activeUsers: number;
  totalUsers: number;
  retentionRate?: number;
} & Partial<
  Record<`${"retention" | "active" | "total"}${CohortWindow}mo`, number>
>;

type UserActivity = { signedUpAt: Date; activeWindows: ReadonlySet<number> };

type WindowTally = { active: number; eligible: number };

const WINDOW_OFFSETS = Array.from(
  { length: LAST_RETENTION_WINDOW + 1 },
  (_, offset) => offset,
);

function windowAt(signedUpAt: Date, at: Date): number {
  return Math.floor(
    (at.getTime() - signedUpAt.getTime()) / RETENTION_WINDOW_MS,
  );
}

/** A user counts toward a window only once it has fully ended. */
function hasCompletedWindow(user: UserActivity, window: number, now: Date) {
  return window < windowAt(user.signedUpAt, now);
}

function isInCohort(user: UserActivity, cohort: CohortWindow, now: Date) {
  return (
    now.getTime() - user.signedUpAt.getTime() < cohort * RETENTION_WINDOW_MS
  );
}

/** Every shown window the session's lifespan touches. */
function sessionWindows(signedUpAt: Date, session: RetentionSession) {
  const first = windowAt(signedUpAt, session.createdAt);
  const last = windowAt(signedUpAt, session.updatedAt);
  return WINDOW_OFFSETS.filter((offset) => offset >= first && offset <= last);
}

function collectUserActivity(
  users: readonly RetentionUser[],
  sessions: readonly RetentionSession[],
): UserActivity[] {
  const signedUpAtById = new Map(users.map((u) => [u.id, u.signedUpAt]));
  const activeWindowsById = new Map(
    users.map((u) => [u.id, new Set<number>()]),
  );

  for (const session of sessions) {
    const signedUpAt = signedUpAtById.get(session.userId);
    const activeWindows = activeWindowsById.get(session.userId);
    if (!signedUpAt || !activeWindows) continue;
    for (const offset of sessionWindows(signedUpAt, session)) {
      activeWindows.add(offset);
    }
  }

  return users.map((u) => ({
    signedUpAt: u.signedUpAt,
    activeWindows: activeWindowsById.get(u.id) ?? new Set(),
  }));
}

function tallyWindows(users: readonly UserActivity[], now: Date) {
  return WINDOW_OFFSETS.map((offset): WindowTally => {
    const eligible = users.filter((u) => hasCompletedWindow(u, offset, now));
    return {
      eligible: eligible.length,
      active: eligible.filter((u) => u.activeWindows.has(offset)).length,
    };
  });
}

function retentionRate({ active, eligible }: WindowTally) {
  return Math.round((active / eligible) * 1000) / 10;
}

export function computeRetentionStats({
  users,
  sessions,
  now,
}: {
  users: readonly RetentionUser[];
  sessions: readonly RetentionSession[];
  now: Date;
}): RetentionPoint[] {
  const activity = collectUserActivity(users, sessions);
  const allUsers = tallyWindows(activity, now);
  if (!allUsers.some((tally) => tally.eligible > 0)) return [];

  const cohorts = RETENTION_COHORT_WINDOWS.map((cohort) => ({
    cohort,
    tallies: tallyWindows(
      activity.filter((u) => isInCohort(u, cohort, now)),
      now,
    ),
  }));

  return allUsers.map((tally, month) => {
    const point: RetentionPoint = {
      month,
      activeUsers: tally.active,
      totalUsers: tally.eligible,
    };
    if (tally.eligible > 0) point.retentionRate = retentionRate(tally);

    for (const { cohort, tallies } of cohorts) {
      const cohortTally = tallies[month];
      if (!cohortTally || cohortTally.eligible === 0) continue;
      point[`retention${cohort}mo`] = retentionRate(cohortTally);
      point[`active${cohort}mo`] = cohortTally.active;
      point[`total${cohort}mo`] = cohortTally.eligible;
    }

    return point;
  });
}
