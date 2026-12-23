import { z } from "zod";

/**
 * Where a connection keeps its Atmosphere data on the user's PDS: the public
 * repository, or the one private space Serial creates for the user alone.
 * Shared by the connection row, the storage procedures, the consent-upgrade
 * state, and the Data storage pane. No env access: the pane imports this too.
 */

export const ATPROTO_STORAGE_LOCATIONS = ["public", "private"] as const;

export type AtprotoStorageLocation = (typeof ATPROTO_STORAGE_LOCATIONS)[number];

export const atprotoStorageLocationSchema = z.enum(ATPROTO_STORAGE_LOCATIONS);

/** What happens to the data already saved when the location changes. */
export const ATPROTO_EXISTING_DATA_CHOICES = ["move", "copy"] as const;

export type AtprotoExistingDataChoice =
  (typeof ATPROTO_EXISTING_DATA_CHOICES)[number];

/** What the Data storage pane submits. */
export const atprotoStorageChangeSchema = z.object({
  location: atprotoStorageLocationSchema,
  existingData: z.enum(ATPROTO_EXISTING_DATA_CHOICES),
});

export type AtprotoStorageChange = z.infer<typeof atprotoStorageChangeSchema>;

/**
 * A change of location whose existing data is still on its way. The
 * connection carries it until every record has reached the new location.
 */
export type AtprotoStorageMove = {
  from: AtprotoStorageLocation;
  /** The originals stay behind, and stop updating. */
  keepCopy: boolean;
  /** Passes in a row that failed. It sets the wait before the next one. */
  failures?: number;
};

export const DEFAULT_ATPROTO_STORAGE_LOCATION: AtprotoStorageLocation =
  "public";

/**
 * Whether a connection needs to reach the private space: its data lives
 * there, or is still on its way out of it.
 */
export function usesPrivateStorage(connection: {
  storageLocation: AtprotoStorageLocation;
  storageMove: AtprotoStorageMove | null;
}) {
  return (
    connection.storageLocation === "private" ||
    connection.storageMove?.from === "private"
  );
}

/**
 * Whether carrying data to a location writes to the public repository: the
 * data arrives there, or leaves it for good.
 */
export function storageMoveWritesPublicly(
  to: AtprotoStorageLocation,
  keepCopy: boolean,
) {
  return to === "public" || !keepCopy;
}

/** Whether carrying out a change writes to the public repository. */
export function storageChangeWritesPublicly(change: AtprotoStorageChange) {
  return storageMoveWritesPublicly(
    change.location,
    change.existingData === "copy",
  );
}

/** What a grant lets Serial do with the two storage locations. */
export type AtprotoStorageGrant = {
  reachesPrivateSpace: boolean;
  writesPublicRepository: boolean;
};

/**
 * Whether a grant already covers a change of location. Either location is
 * one side of every change, so the private space is always needed. Public
 * writes depend on what happens to the data already saved.
 */
export function grantCoversStorageChange(
  change: AtprotoStorageChange,
  grant: AtprotoStorageGrant,
) {
  return (
    grant.reachesPrivateSpace &&
    (!storageChangeWritesPublicly(change) || grant.writesPublicRepository)
  );
}

/**
 * The side of a connection's storage its grant cannot reach, if any. Sync and
 * a pending move wait for the user to grant it again, and never use the other
 * location in its place. A connection that only syncs with its public
 * repository is not held here: its writes have their own retries.
 */
export function storagePause(
  connection: {
    storageLocation: AtprotoStorageLocation;
    storageMove: AtprotoStorageMove | null;
  },
  grant: AtprotoStorageGrant,
): AtprotoStorageLocation | null {
  if (usesPrivateStorage(connection) && !grant.reachesPrivateSpace)
    return "private";
  const move = connection.storageMove;
  const moveWritesPublicly =
    !!move &&
    storageMoveWritesPublicly(connection.storageLocation, move.keepCopy);
  return moveWritesPublicly && !grant.writesPublicRepository ? "public" : null;
}

/** There are two locations, so a change always goes to the other one. */
export function otherStorageLocation(
  location: AtprotoStorageLocation,
): AtprotoStorageLocation {
  return location === "public" ? "private" : "public";
}

export const ATPROTO_STORAGE_LOCATION_COPY: Record<
  AtprotoStorageLocation,
  {
    name: string;
    /** How the location reads mid-sentence. */
    phrase: string;
    detail: string;
    /** How records that stay behind are described. */
    visibility: string;
  }
> = {
  public: {
    name: "Public repository",
    phrase: "your public repository",
    detail: "Anyone can see it. Other Atmosphere apps can read it.",
    visibility: "public",
  },
  private: {
    name: "Private space",
    phrase: "your private space",
    detail: "Only you and the apps you approve can see it.",
    visibility: "private",
  },
};

/** The two steps of a change of location, and what each asks. */
export const ATPROTO_STORAGE_STEP_DESCRIPTIONS = {
  location: "Choose where Serial keeps your Atmosphere data",
  data: "Choose what happens to the data already saved",
} as const;

export const ATPROTO_PRIVATE_SPACE_UNSUPPORTED_NOTICE =
  "Your PDS doesn't support private spaces yet.";

/**
 * What the banner says, by the side of the storage the grant cannot reach.
 * It gives the reason only: the row above it already says what is waiting.
 */
export const ATPROTO_STORAGE_PAUSE_NOTICES: Record<
  AtprotoStorageLocation,
  string
> = {
  private: "Serial can't reach your private space.",
  public: "Serial can't write to your public repository.",
};

/** Shown under Move existing data when the data leaves the public repository. */
export const ATPROTO_PUBLIC_COPIES_NOTICE =
  "Other services may already have a copy of what was public.";

/** How often the pane asks whether a move has finished. */
export const ATPROTO_STORAGE_MOVE_POLL_MS = 3000;

/** What the row says is under way, in place of the subscription count. */
export const ATPROTO_STORAGE_ACTIVITY = {
  moving: "Moving...",
  syncing: "Syncing...",
} as const;

/** "42 subscriptions", or wording that needs no count when none is known. */
export function subscriptionCountLabel(count: number | null | undefined) {
  if (count === null || count === undefined) return "Your subscriptions";
  return count === 1 ? "1 subscription" : `${count} subscriptions`;
}
