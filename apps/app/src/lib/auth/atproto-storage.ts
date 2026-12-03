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

export const ATPROTO_PRIVATE_SPACE_UNSUPPORTED_NOTICE =
  "Your PDS doesn't support private spaces yet.";

/** What the permission request is for, by where the data is going. */
export const ATPROTO_STORAGE_PERMISSIONS_NOTICES: Record<
  AtprotoStorageLocation,
  string
> = {
  public:
    "In order to save to your public repository, we need additional permissions.",
  private:
    "In order to save to a private space on your PDS, we need additional permissions.",
};

/** Shown under Move existing data when the data leaves the public repository. */
export const ATPROTO_PUBLIC_COPIES_NOTICE =
  "Other services may already have a copy of what was public.";

/** "42 subscriptions", or wording that needs no count when none is known. */
export function subscriptionCountLabel(count: number | null | undefined) {
  if (count === null || count === undefined) return "Your subscriptions";
  return count === 1 ? "1 subscription" : `${count} subscriptions`;
}
