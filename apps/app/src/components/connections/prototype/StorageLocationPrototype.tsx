// PROTOTYPE — throwaway. Not production code, never merge.
//
// The "Data storage" row in the Atmosphere connections pane and the subpane
// it opens: pick Public repository or Private space, then say what happens to
// the data already saved. Switch on with `?prototype=storage` on any app
// route (dev builds only); `&state=public|private|unsupported|paused` picks
// the situation. Everything here is stubbed: no requests, no persistence.

import {
  CheckIcon,
  ChevronRightIcon,
  GlobeIcon,
  LockIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ConnectedAccountRow } from "../ConnectedAccountRow";
import type { CardRadioOption } from "~/components/ui/card-radio-group";
import { useDialogStore } from "~/components/feed/dialogStore";
import { Button } from "~/components/ui/button";
import { CardRadioGroup } from "~/components/ui/card-radio-group";
import { Label } from "~/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import {
  ATPROTO_SYNC_METHOD_LABELS,
  ATPROTO_SYNC_METHODS,
} from "~/lib/auth/atproto-sync-settings";

// ---------------------------------------------------------------------------
// Prototype state, kept in the URL so a state is shareable and reload-stable.

const DATA_STATES = [
  { key: "public", name: "Stored publicly" },
  { key: "private", name: "Stored privately" },
  { key: "unsupported", name: "PDS without spaces" },
  { key: "paused", name: "Private space unreachable" },
] as const;
type DataStateKey = (typeof DATA_STATES)[number]["key"];

type LocationId = "public" | "private";

type PrototypeState = {
  active: boolean;
  dataState: DataStateKey;
  storageSubpane: boolean;
  /** Set while the switch-time question is showing: the location picked. */
  moveTo: LocationId | null;
};

const INACTIVE: PrototypeState = {
  active: false,
  dataState: "public",
  storageSubpane: false,
  moveTo: null,
};

function readUrl(): PrototypeState {
  if (typeof window === "undefined" || !import.meta.env.DEV) return INACTIVE;
  const params = new URLSearchParams(window.location.search);
  if (params.get("prototype") !== "storage") return INACTIVE;
  return {
    active: true,
    dataState: DATA_STATES.some((s) => s.key === params.get("state"))
      ? (params.get("state") as DataStateKey)
      : "public",
    storageSubpane: false,
    moveTo: null,
  };
}

let current = readUrl();
const listeners = new Set<() => void>();

function update(patch: Partial<PrototypeState>) {
  current = { ...current, ...patch };
  const params = new URLSearchParams(window.location.search);
  params.set("state", current.dataState);
  window.history.replaceState({}, "", `?${params.toString()}`);
  listeners.forEach((listener) => listener());
}

export function useStoragePrototype() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => INACTIVE,
  );
}

/** Back from whichever prototype-only view is on top. */
export function closePrototypeSubview() {
  update(current.moveTo ? { moveTo: null } : { storageSubpane: false });
}

export function prototypeSubviewHeading(state: PrototypeState) {
  if (state.moveTo) {
    return {
      title: "Data storage",
      description: "Choose what happens to the data already saved",
    };
  }
  if (state.storageSubpane) {
    return {
      title: "Data storage",
      description: "Choose where Serial keeps your Atmosphere data",
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Stub data

type StorageLocation = {
  id: LocationId;
  name: string;
  /** How the location reads mid-sentence. */
  phrase: string;
  detail: string;
};

const LOCATIONS: Record<LocationId, StorageLocation> = {
  public: {
    id: "public",
    name: "Public repository",
    phrase: "your public repository",
    detail: "Anyone can see it. Other Atmosphere apps can read it.",
  },
  private: {
    id: "private",
    name: "Private space",
    phrase: "your private space",
    detail: "Only you and the apps you approve can see it.",
  },
};

const UNSUPPORTED_NOTICE = "Your PDS doesn't support private spaces yet.";
const PERMISSIONS_NOTICE =
  "In order to save to a private space on your PDS, we need additional permissions.";
const SUBSCRIPTION_COUNT = 42;

function savedLocation(dataState: DataStateKey): LocationId {
  return dataState === "private" || dataState === "paused"
    ? "private"
    : "public";
}

function LocationIcon({ id }: { id: LocationId }) {
  const Icon = id === "public" ? GlobeIcon : LockIcon;
  return <Icon className="text-muted-foreground shrink-0" size={16} />;
}

// ---------------------------------------------------------------------------
// The surrounding pane, copied from AtprotoSyncSettingsForm so the row sits
// against the real controls.

function SyncMethodField() {
  const [method, setMethod] = useState("bidirectional");
  return (
    <div className="grid gap-2">
      <Label htmlFor="proto-sync-method">Subscription sync method</Label>
      <ToggleGroup
        id="proto-sync-method"
        type="single"
        value={method}
        onValueChange={(value) => value && setMethod(value)}
        className="flex w-fit flex-wrap justify-start gap-1"
      >
        {ATPROTO_SYNC_METHODS.map((option) => (
          <ToggleGroupItem
            key={option}
            size="sm"
            variant="outline"
            value={option}
          >
            {ATPROTO_SYNC_METHOD_LABELS[option]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function ImportStateField() {
  const [state, setState] = useState("active");
  return (
    <div className="grid gap-2">
      <Label htmlFor="proto-import-state">
        Add imported Atmosphere feeds as
      </Label>
      <ToggleGroup
        id="proto-import-state"
        type="single"
        value={state}
        onValueChange={(value) => value && setState(value)}
        className="flex w-fit flex-wrap justify-start gap-1"
      >
        <ToggleGroupItem size="sm" variant="outline" value="active">
          Active
        </ToggleGroupItem>
        <ToggleGroupItem size="sm" variant="outline" value="inactive">
          Inactive
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The pane: a row showing where the data is now. Changing it happens in the
// subpane, with its own action, apart from Save.

function StorageRow({ dataState }: { dataState: DataStateKey }) {
  const location = LOCATIONS[savedLocation(dataState)];
  return (
    <div className="grid gap-2">
      <Label>Data storage</Label>
      <div className="overflow-hidden rounded-lg border">
        <div
          role="button"
          tabIndex={0}
          onClick={() => update({ storageSubpane: true })}
          className="hover:bg-muted flex cursor-pointer items-center justify-between p-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <LocationIcon id={location.id} />
            <div className="flex flex-col">
              <span className="font-medium">{location.name}</span>
              <span className="text-muted-foreground text-sm">
                {SUBSCRIPTION_COUNT} subscriptions
              </span>
            </div>
          </div>
          <ChevronRightIcon className="text-muted-foreground" size={20} />
        </div>
        {/* Same amber strip as ReconnectBanner: state left, one action right. */}
        {dataState === "paused" && (
          <div className="flex items-center justify-between gap-3 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
            <span>Sync paused. Serial can't reach your private space.</span>
            <Button
              size="sm"
              className="flex shrink-0 items-center gap-1.5"
              onClick={() => update({ dataState: "private" })}
            >
              <RefreshCwIcon size={14} />
              Restore access
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Pane({ dataState }: { dataState: DataStateKey }) {
  return (
    <div className="grid gap-6">
      <ConnectedAccountRow label="ada.bsky.social" onDisconnect={() => {}} />
      <div className="grid gap-6">
        <SyncMethodField />
        <StorageRow dataState={dataState} />
        <ImportStateField />
        <Button type="button">Save</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1: pick the location.

function LocationPicker({ dataState }: { dataState: DataStateKey }) {
  const saved = savedLocation(dataState);
  const unsupported = dataState === "unsupported";
  const [value, setValue] = useState<LocationId>(saved);

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <LocationRow
          location={LOCATIONS.public}
          selected={value === "public"}
          current={saved === "public"}
          onSelect={() => setValue("public")}
        />
        <LocationRow
          location={LOCATIONS.private}
          detail={unsupported ? UNSUPPORTED_NOTICE : undefined}
          disabled={unsupported}
          selected={value === "private"}
          current={saved === "private"}
          onSelect={() => setValue("private")}
        />
      </div>
      <Button
        type="button"
        disabled={value === saved}
        onClick={() => update({ moveTo: value })}
      >
        Continue
      </Button>
    </div>
  );
}

function LocationRow({
  location,
  detail = location.detail,
  disabled = false,
  selected,
  current: isCurrent,
  onSelect,
}: {
  location: StorageLocation;
  detail?: string;
  disabled?: boolean;
  selected: boolean;
  current: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      className={`flex items-center justify-between gap-3 rounded-lg border p-4 text-left transition-colors ${
        disabled ? "cursor-not-allowed opacity-60" : "hover:bg-muted"
      } ${selected ? "border-primary ring-primary/30 ring-1" : ""}`}
    >
      <div className="flex items-center gap-3">
        <LocationIcon id={location.id} />
        <div className="flex flex-col">
          <span className="font-medium">{location.name}</span>
          <span className="text-muted-foreground text-sm">{detail}</span>
        </div>
      </div>
      {isCurrent ? (
        <span className="text-muted-foreground text-xs">Current</span>
      ) : selected ? (
        <CheckIcon size={16} />
      ) : null}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Step 2: the switch-time question, composed like the plan switch
// confirmation (summary box, then card radios, then the action).

function ExistingDataQuestion({ moveTo }: { moveTo: LocationId }) {
  const target = LOCATIONS[moveTo];
  const source = LOCATIONS[moveTo === "public" ? "private" : "public"];
  const [choice, setChoice] = useState("move");
  const options: Array<CardRadioOption<string>> = [
    {
      value: "move",
      title: "Move existing data",
      description: `${SUBSCRIPTION_COUNT} subscriptions move to ${target.phrase} and leave ${source.phrase}.`,
    },
    {
      value: "copy",
      title: `Keep a copy in ${source.phrase}`,
      description:
        moveTo === "private"
          ? `${SUBSCRIPTION_COUNT} subscriptions are copied to ${target.phrase}. The originals stay public and stop updating.`
          : `${SUBSCRIPTION_COUNT} subscriptions are copied to ${target.phrase}. The originals stay private and stop updating.`,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-lg border p-4">
        <LocationIcon id={target.id} />
        <div className="flex-1">
          <h3 className="font-medium">{target.name}</h3>
          <p className="text-muted-foreground text-sm">{target.detail}</p>
        </div>
      </div>
      <CardRadioGroup
        value={choice}
        onValueChange={setChoice}
        options={options}
        orientation="vertical"
      />
      {moveTo === "private" && (
        <p className="text-muted-foreground text-sm">{PERMISSIONS_NOTICE}</p>
      )}
      <Button
        type="button"
        className="w-full"
        onClick={() =>
          update({
            dataState: moveTo === "private" ? "private" : "public",
            moveTo: null,
            storageSubpane: false,
          })
        }
      >
        Change location
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mounting

/** Replaces the Atmosphere subpane body while the prototype is active. */
export function StorageLocationPrototypePane() {
  const { dataState, storageSubpane, moveTo } = useStoragePrototype();
  return (
    <>
      {moveTo && <ExistingDataQuestion moveTo={moveTo} />}
      {/* Kept mounted so Back returns to the same picks. */}
      <div hidden={!!moveTo}>
        {storageSubpane ? (
          <LocationPicker key={dataState} dataState={dataState} />
        ) : (
          <Pane dataState={dataState} />
        )}
      </div>
    </>
  );
}

/** The floating pill cycles through the situations. */
export function StoragePrototypeSwitcher() {
  const { active, dataState } = useStoragePrototype();
  const launchDialog = useDialogStore((store) => store.launchDialog);

  // The prototype lives in the Atmosphere subpane, so open straight onto it.
  useEffect(() => {
    if (active) launchDialog("connections", { connectionsPane: "atproto" });
  }, [active, launchDialog]);

  if (!active) return null;
  const index = DATA_STATES.findIndex((s) => s.key === dataState);
  const next = DATA_STATES[(index + 1) % DATA_STATES.length]!;

  return createPortal(
    <div
      // The dialog is modal: stay clickable and don't count as an outside press.
      onPointerDown={(event) => event.stopPropagation()}
      style={{ pointerEvents: "auto", zIndex: 2147483647 }}
      className="fixed bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-fuchsia-600 px-2 py-1 font-mono text-xs text-white shadow-lg"
    >
      <span className="px-1">Data storage</span>
      <button
        type="button"
        className="rounded-full bg-white/20 px-2 py-0.5"
        onClick={() =>
          update({ dataState: next.key, storageSubpane: false, moveTo: null })
        }
      >
        {DATA_STATES[index]?.name}
      </button>
    </div>,
    document.body,
  );
}
