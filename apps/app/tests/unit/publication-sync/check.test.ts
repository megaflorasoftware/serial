import { describe, expect, it, vi } from "vitest";
import type {
  SubscriptionRemote,
  SyncCheckRow,
} from "~/server/publication-sync/check";
import { checkPublicationSync } from "~/server/publication-sync/check";

const SPACE_SCOPE =
  "space:computer.serial.library?collection=site.standard.graph.subscription&manage=create";

function row(overrides: Partial<SyncCheckRow> = {}): SyncCheckRow {
  return {
    id: "connection",
    userId: "user",
    did: "did:plc:abcdefghijklmnopqrstuvwx",
    status: "active",
    hasSession: true,
    importSubscriptions: true,
    exportSubscriptions: true,
    scopes: "atproto include:site.standard.authSocial",
    storageLocation: "public",
    storageMove: null,
    subscriptionRepoRev: "rev",
    subscriptionListingDigest: null,
    subscriptionRetryAt: null,
    ...overrides,
  };
}
function remote(rev: string | null = "rev"): SubscriptionRemote {
  return {
    latestRev: vi.fn(async () => rev),
    list: vi.fn(async () => ({ records: [], invalidRecordUris: [] })),
  };
}

describe("publication sync check and storage location", () => {
  it("syncs a private location only while the grant reaches the space", async () => {
    const reachable = remote();
    expect(
      await checkPublicationSync(
        row({
          storageLocation: "private",
          scopes: `atproto ${SPACE_SCOPE}`,
        }),
        reachable,
      ),
    ).toEqual({ state: "current" });
    const unreachable = remote();
    // The grant lost the space: sync waits, and never asks the public
    // repository in its place.
    expect(
      await checkPublicationSync(
        row({ storageLocation: "private" }),
        unreachable,
      ),
    ).toEqual({ state: "disabled" });
    expect(unreachable.latestRev).not.toHaveBeenCalled();
  });

  it("reports a pending move before anything else, whichever directions are on", async () => {
    const moving = row({
      storageLocation: "private",
      scopes: `atproto include:site.standard.authSocial ${SPACE_SCOPE}`,
      storageMove: { from: "public", keepCopy: false },
      importSubscriptions: false,
      exportSubscriptions: false,
    });
    const asked = remote();
    expect(await checkPublicationSync(moving, asked)).toEqual({
      state: "moving",
    });
    expect(asked.latestRev).not.toHaveBeenCalled();
  });

  it("holds a move whose old location the grant cannot read", async () => {
    expect(
      await checkPublicationSync(
        row({
          storageLocation: "public",
          storageMove: { from: "private", keepCopy: false },
        }),
        remote(),
      ),
    ).toEqual({ state: "disabled" });
  });

  it("holds a move that must write publicly until the grant allows it", async () => {
    const leavingPublic = row({
      storageLocation: "private",
      scopes: `atproto ${SPACE_SCOPE}`,
      storageMove: { from: "public", keepCopy: false },
    });
    // The originals cannot be deleted without public write.
    expect(await checkPublicationSync(leavingPublic, remote())).toEqual({
      state: "disabled",
    });
    // Keeping a copy writes nothing publicly, so the same grant is enough.
    expect(
      await checkPublicationSync(
        { ...leavingPublic, storageMove: { from: "public", keepCopy: true } },
        remote(),
      ),
    ).toEqual({ state: "moving" });
  });

  it("leaves a connection with sync off and nothing to move alone", async () => {
    expect(
      await checkPublicationSync(
        row({ importSubscriptions: false, exportSubscriptions: false }),
        remote(),
      ),
    ).toEqual({ state: "disabled" });
    expect(
      await checkPublicationSync(row({ hasSession: false }), remote()),
    ).toEqual({ state: "disabled" });
  });
});
