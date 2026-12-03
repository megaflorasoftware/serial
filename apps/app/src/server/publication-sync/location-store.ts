import { createPrivateSubscriptionStore } from "./private-record-store";
import { createPublicSubscriptionStore } from "./record-store";
import type { SubscriptionRecordStore } from "./record-store";
import type { AtprotoStorageLocation } from "~/lib/auth/atproto-storage";

/**
 * The record store of a storage location. Sync and a move pick their store
 * here and nowhere else, so neither can reach a location the user did not
 * choose.
 */
export function createSubscriptionStore(
  location: AtprotoStorageLocation,
  input: { did: string; authorizeWrite: () => Promise<void> },
): SubscriptionRecordStore {
  return location === "private"
    ? createPrivateSubscriptionStore(input)
    : createPublicSubscriptionStore(input);
}
