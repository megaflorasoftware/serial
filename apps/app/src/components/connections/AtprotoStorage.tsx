import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  CheckIcon,
  ChevronRightIcon,
  GlobeIcon,
  Loader2Icon,
  LockIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { useConsentRedirect } from "./useConsentRedirect";
import type {
  AtprotoExistingDataChoice,
  AtprotoStorageLocation,
} from "~/lib/auth/atproto-storage";
import type { CardRadioOption } from "~/components/ui/card-radio-group";
import { Button } from "~/components/ui/button";
import { CardRadioGroup } from "~/components/ui/card-radio-group";
import { Label } from "~/components/ui/label";
import {
  ATPROTO_PRIVATE_SPACE_UNSUPPORTED_NOTICE,
  ATPROTO_PUBLIC_COPIES_NOTICE,
  ATPROTO_STORAGE_ACTIVITY,
  ATPROTO_STORAGE_LOCATION_COPY,
  ATPROTO_STORAGE_LOCATIONS,
  ATPROTO_STORAGE_PAUSE_NOTICES,
  otherStorageLocation,
  storageMoveWritesPublicly,
  subscriptionCountLabel,
} from "~/lib/auth/atproto-storage";
import { orpc } from "~/lib/orpc";

/** The storage part of the connection status. */
export type AtprotoStorageStatus = {
  location: AtprotoStorageLocation;
  moving: boolean;
  /** The side of the storage the grant cannot reach, if any. */
  paused: AtprotoStorageLocation | null;
  hasPublicWriteScope: boolean;
  hasPrivateScope: boolean;
};

/** How often the pane asks whether a move has finished. */
export const STORAGE_MOVE_POLL_MS = 3000;

/**
 * The PDS returned from a permission request without the private space, so it
 * has none, whatever the earlier check said. Kept for the page's lifetime so
 * the pane stops offering it.
 */
export const usePrivateSpaceRefusal = create(() => ({ refused: false }));

export function recordPrivateSpaceRefusal() {
  usePrivateSpaceRefusal.setState({ refused: true });
}

/** What only the PDS knows: whether it has spaces, and how much is stored. */
function useAtprotoStorageOverview(
  storage: Pick<AtprotoStorageStatus, "location" | "moving">,
) {
  const options = orpc.atproto.getStorageOverview.queryOptions({
    // A count from the last visit would mislead after a sync.
    staleTime: 0,
    meta: { persist: false },
  });
  const overview = useQuery({
    ...options,
    // A count belongs to one location, and one read during a move is
    // partial, so the end of a move reads it again.
    queryKey: [...options.queryKey, storage.location, storage.moving],
  });
  const refused = usePrivateSpaceRefusal((state) => state.refused);
  return {
    subscriptionCount: overview.data?.subscriptionCount ?? null,
    privateSupported: !refused && (overview.data?.privateSupported ?? true),
  };
}

const LOCATION_ICONS = { public: GlobeIcon, private: LockIcon };

function LocationIcon({ location }: { location: AtprotoStorageLocation }) {
  const Icon = LOCATION_ICONS[location];
  return <Icon className="text-muted-foreground shrink-0" size={16} />;
}

function useStorageAccessRestore() {
  const { redirecting, redirectToConsent } = useConsentRedirect();
  const restore = useMutation(
    orpc.atproto.restoreStorageAccess.mutationOptions({
      onSuccess: (result) => redirectToConsent(result.consentUrl),
      onError: (error) => {
        toast.error(error.message || "Failed to request permissions");
      },
    }),
  );
  return {
    restore: () => restore.mutate(undefined),
    busy: restore.isPending || redirecting,
  };
}

/**
 * Sync is waiting for the private space. Same treatment as the reconnect
 * banner: amber strip, state on the left, the one action on the right.
 */
function StoragePausedBanner({
  paused,
  disabled,
}: {
  paused: AtprotoStorageLocation;
  disabled: boolean;
}) {
  const { restore, busy } = useStorageAccessRestore();
  return (
    <div className="flex items-center justify-between gap-3 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
      <span>{ATPROTO_STORAGE_PAUSE_NOTICES[paused]}</span>
      <Button
        type="button"
        size="sm"
        className="flex shrink-0 items-center gap-1.5"
        onClick={restore}
        disabled={disabled || busy}
      >
        {busy ? (
          <Loader2Icon className="animate-spin" size={14} />
        ) : (
          <RefreshCwIcon size={14} />
        )}
        Restore access
      </Button>
    </div>
  );
}

/**
 * Where the connection keeps its data now. The row only navigates: changing
 * the location happens in its own steps, with its own action, apart from the
 * sync settings' Save.
 */
export function AtprotoStorageRow({
  storage,
  syncEnabled,
  disabled,
  onOpen,
}: {
  storage: AtprotoStorageStatus;
  /** A sync method other than None is saved. */
  syncEnabled: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const { subscriptionCount } = useAtprotoStorageOverview(storage);
  // A move in progress holds the location until it finishes.
  const locked = disabled || storage.moving;
  // Sync that waits for the private space is still what the row is doing.
  // The banner beneath says why it waits.
  const syncWaiting = syncEnabled && storage.paused === "private";
  const activity = storage.moving
    ? ATPROTO_STORAGE_ACTIVITY.moving
    : syncWaiting
      ? ATPROTO_STORAGE_ACTIVITY.syncing
      : null;
  const statusText =
    activity ??
    (subscriptionCount === null
      ? " "
      : subscriptionCountLabel(subscriptionCount));

  return (
    <div className="grid gap-2">
      {/* The row names itself by its location; the label describes it. */}
      <Label id="atproto-data-storage-label">Data storage</Label>
      <div className="overflow-hidden rounded-lg border">
        <button
          type="button"
          aria-describedby="atproto-data-storage-label"
          disabled={locked}
          onClick={onOpen}
          className={clsx(
            "flex w-full items-center justify-between p-4 text-left",
            locked ? "opacity-60" : "hover:bg-muted transition-colors",
          )}
        >
          <span className="flex items-center gap-3">
            <LocationIcon location={storage.location} />
            <span className="flex flex-col">
              <span className="font-medium">
                {ATPROTO_STORAGE_LOCATION_COPY[storage.location].name}
              </span>
              <span className="text-muted-foreground text-sm whitespace-pre">
                {statusText}
              </span>
            </span>
          </span>
          {storage.moving ? (
            <Loader2Icon
              className="text-muted-foreground animate-spin"
              size={20}
            />
          ) : (
            <ChevronRightIcon className="text-muted-foreground" size={20} />
          )}
        </button>
        {storage.paused && (
          <StoragePausedBanner paused={storage.paused} disabled={disabled} />
        )}
      </div>
    </div>
  );
}

function StorageLocationOption({
  location,
  current,
  selected,
  unsupported,
  onSelect,
}: {
  location: AtprotoStorageLocation;
  current: boolean;
  selected: boolean;
  /** The PDS cannot hold this location. */
  unsupported: boolean;
  onSelect: () => void;
}) {
  const copy = ATPROTO_STORAGE_LOCATION_COPY[location];
  return (
    <button
      type="button"
      // Stays focusable, so its helper text is reachable from the keyboard.
      aria-disabled={unsupported}
      aria-pressed={selected}
      onClick={unsupported ? undefined : onSelect}
      className={clsx(
        "flex items-center justify-between gap-3 rounded-lg border p-4 text-left transition-colors",
        unsupported ? "cursor-not-allowed opacity-60" : "hover:bg-muted",
        selected && "border-primary ring-primary/30 ring-1",
      )}
    >
      <span className="flex items-center gap-3">
        <LocationIcon location={location} />
        <span className="flex flex-col">
          <span className="font-medium">{copy.name}</span>
          <span className="text-muted-foreground text-sm">
            {unsupported
              ? ATPROTO_PRIVATE_SPACE_UNSUPPORTED_NOTICE
              : copy.detail}
          </span>
        </span>
      </span>
      {current ? (
        <span className="text-muted-foreground text-xs">Current</span>
      ) : (
        selected && <CheckIcon size={16} />
      )}
    </button>
  );
}

/** Step 1: pick where Serial keeps the data. */
export function AtprotoStorageLocationStep({
  storage,
  onContinue,
}: {
  storage: AtprotoStorageStatus;
  onContinue: () => void;
}) {
  const { privateSupported } = useAtprotoStorageOverview(storage);
  const [selected, setSelected] = useState(storage.location);

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        {ATPROTO_STORAGE_LOCATIONS.map((location) => (
          <StorageLocationOption
            key={location}
            location={location}
            current={location === storage.location}
            selected={location === selected}
            unsupported={
              location === "private" &&
              storage.location !== "private" &&
              !privateSupported
            }
            onSelect={() => setSelected(location)}
          />
        ))}
      </div>
      <Button
        type="button"
        disabled={selected === storage.location || storage.moving}
        onClick={onContinue}
      >
        Continue
      </Button>
    </div>
  );
}

function useStorageLocationChange(onChanged: () => void) {
  const { redirecting, redirectToConsent } = useConsentRedirect();
  const queryClient = useQueryClient();
  const change = useMutation(
    orpc.atproto.changeStorageLocation.mutationOptions({
      onSuccess: async (result) => {
        if (!result.saved) {
          // Nothing changes yet: the consent screen is the confirmation,
          // and the upgrade callback makes the change.
          redirectToConsent(result.consentUrl);
          return;
        }
        await queryClient.invalidateQueries({
          queryKey: orpc.atproto.getConnectionStatus.queryKey(),
        });
        toast.success("Storage location changed");
        onChanged();
      },
      onError: (error) => {
        toast.error(error.message || "Failed to change storage location");
      },
    }),
  );
  return { change: change.mutate, busy: change.isPending || redirecting };
}

const EXISTING_DATA_VERBS = {
  one: {
    move: "moves",
    leave: "leaves",
    copy: "is copied",
    originals: "The original stays",
    stop: "stops",
  },
  many: {
    move: "move",
    leave: "leave",
    copy: "are copied",
    originals: "The originals stay",
    stop: "stop",
  },
};

/** The action says so itself when pressing it requests a permission first. */
const CHANGE_LABELS = {
  change: "Change location",
  consent: "Update Permissions and Change Location",
};

/**
 * Step 2: what happens to the data already saved. Composed like the plan
 * switch confirmation: where the data is going, the choice, then the action.
 * There are two locations, so the change always goes to the other one.
 */
export function AtprotoStorageDataStep({
  storage,
  onChanged,
}: {
  storage: AtprotoStorageStatus;
  onChanged: () => void;
}) {
  const { subscriptionCount } = useAtprotoStorageOverview(storage);
  const { change, busy } = useStorageLocationChange(onChanged);
  const [existingData, setExistingData] =
    useState<AtprotoExistingDataChoice>("move");
  const target = otherStorageLocation(storage.location);
  const to = ATPROTO_STORAGE_LOCATION_COPY[target];
  const from = ATPROTO_STORAGE_LOCATION_COPY[storage.location];
  const subscriptions = subscriptionCountLabel(subscriptionCount);
  const verbs =
    subscriptionCount === 1
      ? EXISTING_DATA_VERBS.one
      : EXISTING_DATA_VERBS.many;
  const moveDetail = `${subscriptions} ${verbs.move} to ${to.phrase} and ${verbs.leave} ${from.phrase}.`;
  const options: Array<CardRadioOption<AtprotoExistingDataChoice>> = [
    {
      value: "move",
      title: "Move existing data",
      description:
        storage.location === "public"
          ? `${moveDetail} ${ATPROTO_PUBLIC_COPIES_NOTICE}`
          : moveDetail,
    },
    {
      value: "copy",
      title: `Keep a copy in ${from.phrase}`,
      description: `${subscriptions} ${verbs.copy} to ${to.phrase}. ${verbs.originals} ${from.visibility} and ${verbs.stop} updating.`,
    },
  ];
  // Either location is one side of every change, so the private space is
  // always needed. Public writes depend on the choice.
  const writesPublicly = storageMoveWritesPublicly(
    target,
    existingData === "copy",
  );
  const needsConsent =
    !storage.hasPrivateScope ||
    (writesPublicly && !storage.hasPublicWriteScope);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-lg border p-4">
        <LocationIcon location={target} />
        <div className="flex-1">
          <h3 className="font-medium">{to.name}</h3>
          <p className="text-muted-foreground text-sm">{to.detail}</p>
        </div>
      </div>
      <CardRadioGroup
        value={existingData}
        onValueChange={setExistingData}
        options={options}
        orientation="vertical"
      />
      <Button
        type="button"
        className="w-full"
        disabled={busy || storage.moving}
        onClick={() => change({ location: target, existingData })}
      >
        {busy ? (
          <Loader2Icon className="animate-spin" size={16} />
        ) : (
          CHANGE_LABELS[needsConsent ? "consent" : "change"]
        )}
      </Button>
    </div>
  );
}
