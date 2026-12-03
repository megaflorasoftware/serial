import {
  AtprotoConnectionListItem,
  AtprotoConnectionPane,
  AtprotoStorageSteps,
} from "./connections/AtprotoConnection";
import {
  InstapaperConnectionListItem,
  InstapaperConnectionPane,
} from "./connections/InstapaperConnection";
import { ControlledResponsiveDialog } from "./ui/responsive-dropdown";
import type { ConnectionsPane } from "~/components/feed/dialogStore";
import { useDialogStore } from "~/components/feed/dialogStore";

/**
 * Every connection is a status row in the list that navigates to its own
 * subpane; the subpane owns connecting, disconnecting, and any settings.
 * The active pane lives in the dialog store so a return from an OAuth
 * round trip can land directly on it.
 */
function ConnectionsList({
  onSelectService,
}: {
  onSelectService: (service: ConnectionsPane) => void;
}) {
  return (
    <div className="grid gap-2">
      <AtprotoConnectionListItem onSelect={() => onSelectService("atproto")} />
      <InstapaperConnectionListItem
        onSelect={() => onSelectService("instapaper")}
      />
    </div>
  );
}

const VIEWS: Record<
  ConnectionsPane,
  { title: string; description: string; back: ConnectionsPane | null }
> = {
  list: {
    title: "Connections",
    description: "Manage your connected services",
    back: null,
  },
  instapaper: {
    title: "Instapaper",
    description: "Connect your Instapaper account",
    back: "list",
  },
  atproto: {
    title: "Atmosphere",
    description: "Connect your Atmosphere account",
    back: "list",
  },
  "atproto-storage": {
    title: "Data storage",
    description: "Choose where Serial keeps your Atmosphere data",
    back: "atproto",
  },
  "atproto-storage-data": {
    title: "Data storage",
    description: "Choose what happens to the data already saved",
    back: "atproto-storage",
  },
};

export function ConnectionsDialog() {
  const dialog = useDialogStore((store) => store.dialog);
  const pane = useDialogStore((store) => store.connectionsPane);
  const launchDialog = useDialogStore((store) => store.launchDialog);
  const onDialogOpenChange = useDialogStore((store) => store.onOpenChange);

  const setView = (next: ConnectionsPane) => {
    launchDialog("connections", { connectionsPane: next });
  };
  const view = VIEWS[pane];
  const { back } = view;

  return (
    <ControlledResponsiveDialog
      open={dialog === "connections"}
      onOpenChange={onDialogOpenChange}
      title={view.title}
      description={view.description}
      onBack={back ? () => setView(back) : undefined}
    >
      {pane === "list" && <ConnectionsList onSelectService={setView} />}
      {pane === "instapaper" && (
        <InstapaperConnectionPane onConnected={() => setView("list")} />
      )}
      {pane === "atproto" && (
        <AtprotoConnectionPane
          onOpenStorage={() => setView("atproto-storage")}
        />
      )}
      {pane === "atproto-storage" && (
        <AtprotoStorageSteps
          step="location"
          onContinue={() => setView("atproto-storage-data")}
          onChanged={() => setView("atproto")}
        />
      )}
      {pane === "atproto-storage-data" && (
        <AtprotoStorageSteps
          step="data"
          onContinue={() => setView("atproto-storage-data")}
          onChanged={() => setView("atproto")}
        />
      )}
    </ControlledResponsiveDialog>
  );
}
