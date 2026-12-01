import { afterEach, describe, expect, it, vi } from "vitest";
import type { NavigationSnapshot } from "~/server/navigation/snapshot";
import { navigationSnapshotStore } from "~/lib/data/navigation/store";

const mocks = vi.hoisted(() => ({ getNavigationSnapshot: vi.fn() }));

vi.mock("~/lib/orpc", () => ({
  orpcRouterClient: {
    initial: { getNavigationSnapshot: mocks.getNavigationSnapshot },
  },
}));

const SNAPSHOT: NavigationSnapshot = { tags: {}, feeds: {}, viewFeeds: {} };

function recordStatuses() {
  const statuses: string[] = [];
  const unsubscribe = navigationSnapshotStore.subscribe((state) =>
    statuses.push(state.fetchStatus),
  );
  return { statuses, unsubscribe };
}

afterEach(() => {
  navigationSnapshotStore.getState().reset();
  mocks.getNavigationSnapshot.mockReset();
});

describe("navigation snapshot store fetch status", () => {
  it("reports fetching for the first load", async () => {
    mocks.getNavigationSnapshot.mockResolvedValue(SNAPSHOT);
    const { statuses, unsubscribe } = recordStatuses();

    await navigationSnapshotStore.getState().fetch();
    unsubscribe();

    expect(statuses).toEqual(["fetching", "success"]);
  });

  it("stays successful while a loaded snapshot refreshes", async () => {
    mocks.getNavigationSnapshot.mockResolvedValue(SNAPSHOT);
    navigationSnapshotStore.getState().set(SNAPSHOT);
    const { statuses, unsubscribe } = recordStatuses();

    await navigationSnapshotStore.getState().fetch();
    unsubscribe();

    expect(statuses).not.toContain("fetching");
    expect(navigationSnapshotStore.getState().fetchStatus).toBe("success");
  });

  it("keeps a loaded snapshot when a refresh fails", async () => {
    mocks.getNavigationSnapshot.mockRejectedValue(new Error("offline"));
    navigationSnapshotStore.getState().set(SNAPSHOT);

    await expect(navigationSnapshotStore.getState().fetch()).rejects.toThrow();

    expect(navigationSnapshotStore.getState().fetchStatus).toBe("success");
  });

  it("returns to idle when the first load fails", async () => {
    mocks.getNavigationSnapshot.mockRejectedValue(new Error("offline"));

    await expect(navigationSnapshotStore.getState().fetch()).rejects.toThrow();

    expect(navigationSnapshotStore.getState().fetchStatus).toBe("idle");
  });
});
