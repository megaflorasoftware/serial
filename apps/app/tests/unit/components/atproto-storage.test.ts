// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://serial.test/" }

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AtprotoStorageStep } from "~/components/connections/AtprotoConnection";
import {
  AtprotoConnectionPane,
  AtprotoStorageDataPane,
  AtprotoStorageLocationPane,
} from "~/components/connections/AtprotoConnection";
import {
  recordPrivateSpaceRefusal,
  usePrivateSpaceRefusal,
} from "~/components/connections/usePrivateSpaceRefusal";

const {
  connectionStatus,
  storageOverview,
  changeStorageLocation,
  restoreStorageAccess,
  mutation,
} = vi.hoisted(() => ({
  connectionStatus: vi.fn(),
  storageOverview: vi.fn(),
  changeStorageLocation: vi.fn(),
  restoreStorageAccess: vi.fn(),
  mutation: (mutationFn: unknown) => ({
    mutationOptions: (options: Record<string, unknown>) => ({
      ...options,
      mutationFn,
    }),
  }),
}));
vi.mock("~/lib/orpc", () => ({
  orpc: {
    atproto: {
      getSyncStatus: { queryKey: () => ["atproto-sync-status"] },
      getConnectionStatus: {
        queryOptions: () => ({
          queryKey: ["atproto-status"],
          queryFn: connectionStatus,
        }),
        queryKey: () => ["atproto-status"],
      },
      getStorageOverview: {
        queryOptions: (options: Record<string, unknown>) => ({
          ...options,
          queryKey: ["atproto-storage-overview"],
          queryFn: storageOverview,
        }),
      },
      saveSyncSettings: mutation(vi.fn()),
      unlinkAccount: mutation(vi.fn()),
      reconnectAccount: { mutationOptions: () => ({}) },
      changeStorageLocation: mutation(changeStorageLocation),
      restoreStorageAccess: mutation(restoreStorageAccess),
    },
  },
}));
vi.mock("~/components/auth/AtprotoHandleField", () => ({
  AtprotoHandleField: () => null,
}));
vi.mock("~/lib/data/publication-sync", () => ({
  refreshPublicationSyncProgress: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const roots: Array<ReturnType<typeof createRoot>> = [];
const clients: QueryClient[] = [];

const storage: {
  location: string;
  moving: boolean;
  paused: string | null;
  hasPublicWriteScope: boolean;
  hasPrivateScope: boolean;
} = {
  location: "public",
  moving: false,
  paused: null,
  hasPublicWriteScope: true,
  hasPrivateScope: true,
};
function connected(overrides: Partial<typeof storage> = {}, method = "none") {
  connectionStatus.mockResolvedValue({
    isConnected: true,
    needsReconnect: false,
    isConfigured: true,
    handle: "alice.example",
    hasWriteScope: true,
    syncPreferences: { method, importAsInactive: false },
    storage: { ...storage, ...overrides },
  });
}

beforeEach(() => {
  connected();
  storageOverview.mockResolvedValue({
    privateSupported: true,
    subscriptionCount: 42,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const client of clients.splice(0)) client.clear();
  usePrivateSpaceRefusal.setState({ refused: false });
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

async function render(element: ReturnType<typeof createElement>, text: string) {
  const container = document.createElement("div");
  const root = createRoot(container);
  roots.push(root);
  const client = new QueryClient();
  clients.push(client);
  await act(() => {
    root.render(createElement(QueryClientProvider, { client }, element));
  });
  await act(async () => {
    await vi.waitFor(() => expect(container.textContent).toContain(text));
  });
  return container;
}
const buttonNamed = (container: HTMLElement, name: string) =>
  Array.from(container.querySelectorAll("button")).find((button) =>
    button.textContent.includes(name),
  )!;
const renderPane = (text: string, onOpenStorage = vi.fn()) =>
  render(createElement(AtprotoConnectionPane, { onOpenStorage }), text);
function renderStep(step: AtprotoStorageStep, text: string) {
  const onContinue = vi.fn();
  const onChanged = vi.fn();
  return render(
    step === "location"
      ? createElement(AtprotoStorageLocationPane, { onContinue })
      : createElement(AtprotoStorageDataPane, { onChanged }),
    text,
  ).then((container) => ({ container, onContinue, onChanged }));
}

it("shows where the data is and how much, and opens its own steps", async () => {
  const onOpenStorage = vi.fn();
  const container = await renderPane("42 subscriptions", onOpenStorage);
  const row = buttonNamed(container, "Public repository");
  // The row belongs to the settings form but is not its Save.
  expect(row.type).toBe("button");
  act(() => row.click());
  expect(onOpenStorage).toHaveBeenCalledTimes(1);
});

it("locks the row while the data is still moving", async () => {
  connected({ location: "private", moving: true });
  const container = await renderPane("Moving...");
  expect(buttonNamed(container, "Private space").disabled).toBe(true);
});

it("pauses behind a banner whose one action asks for the permission again", async () => {
  connected({
    location: "private",
    paused: "private",
    hasPrivateScope: false,
  });
  restoreStorageAccess.mockResolvedValue({
    saved: false,
    consentUrl: "#consent",
  });
  const container = await renderPane("Serial can't reach your private space.");
  // Sync is off here, so the row has nothing under way to name.
  expect(container.textContent).not.toContain("Syncing...");
  await act(async () => {
    buttonNamed(container, "Restore access").click();
    await vi.waitFor(() => expect(window.location.hash).toBe("#consent"));
  });
});

it("names waiting sync on the row and leaves the reason to the banner", async () => {
  connected(
    { location: "private", paused: "private", hasPrivateScope: false },
    "bidirectional",
  );
  const container = await renderPane("Syncing...");
  expect(container.textContent).toContain(
    "Serial can't reach your private space.",
  );
  // Unlike a move, waiting sync does not hold the location.
  expect(buttonNamed(container, "Private space").disabled).toBe(false);
});

it("says which side a stalled move is waiting for, and keeps the row locked", async () => {
  connected({
    location: "private",
    moving: true,
    paused: "public",
    hasPublicWriteScope: false,
  });
  const container = await renderPane(
    "Serial can't write to your public repository.",
  );
  // The row says what is waiting and the banner says why, once each.
  expect(container.textContent).toContain("Moving...");
  expect(container.textContent).not.toContain("paused");
  expect(buttonNamed(container, "Private space").disabled).toBe(true);
  expect(buttonNamed(container, "Restore access").disabled).toBe(false);
});

it("continues only once the other location is picked", async () => {
  const { container, onContinue } = await renderStep("location", "Current");
  const next = buttonNamed(container, "Continue");
  expect(next.disabled).toBe(true);
  act(() => buttonNamed(container, "Private space").click());
  expect(next.disabled).toBe(false);
  act(() => next.click());
  expect(onContinue).toHaveBeenCalledTimes(1);
});

it("offers no change once the connection reaches the picked location by itself", async () => {
  const { container } = await renderStep("location", "Current");
  act(() => buttonNamed(container, "Private space").click());
  expect(buttonNamed(container, "Continue").disabled).toBe(false);
  // Another tab made the same change.
  connected({ location: "private" });
  await act(() => clients.at(-1)!.invalidateQueries());
  await vi.waitFor(() =>
    expect(buttonNamed(container, "Continue").disabled).toBe(true),
  );
});

it("disables Private space with its helper text when the PDS has no spaces", async () => {
  storageOverview.mockResolvedValue({
    privateSupported: false,
    subscriptionCount: 42,
  });
  const { container } = await renderStep(
    "location",
    "Your PDS doesn't support private spaces yet.",
  );
  const option = buttonNamed(container, "Private space");
  expect(option.getAttribute("aria-disabled")).toBe("true");
  // Still focusable, and pressing it picks nothing.
  act(() => option.click());
  expect(buttonNamed(container, "Continue").disabled).toBe(true);
  expect(container.textContent).not.toContain("Only you and the apps");
});

it("keeps Private space disabled after the PDS returned a grant without it", async () => {
  recordPrivateSpaceRefusal();
  const { container } = await renderStep(
    "location",
    "Your PDS doesn't support private spaces yet.",
  );
  const option = buttonNamed(container, "Private space");
  expect(option.getAttribute("aria-disabled")).toBe("true");
  // Still focusable, and pressing it picks nothing.
  act(() => option.click());
  expect(buttonNamed(container, "Continue").disabled).toBe(true);
});

it("moves existing data by default and reports the change", async () => {
  changeStorageLocation.mockResolvedValue({ saved: true, consentUrl: null });
  const { container, onChanged } = await renderStep(
    "data",
    "42 subscriptions move to your private space and leave your public repository.",
  );
  // Leaving the public repository cannot recall what others already copied.
  expect(container.textContent).toContain(
    "Other services may already have a copy of what was public.",
  );
  expect(buttonNamed(container, "Change location").textContent).toBe(
    "Change location",
  );
  await act(async () => {
    buttonNamed(container, "Change location").click();
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });
  expect(changeStorageLocation.mock.calls[0]?.[0]).toEqual({
    location: "private",
    existingData: "move",
  });
});

it("asks the same question on the way back, and says when consent is needed", async () => {
  connected({ location: "private", hasPublicWriteScope: false });
  changeStorageLocation.mockResolvedValue({
    saved: false,
    consentUrl: "#consent",
  });
  const { container, onChanged } = await renderStep(
    "data",
    "Keep a copy in your private space",
  );
  expect(container.textContent).not.toContain("may already have a copy");
  await act(async () => {
    buttonNamed(container, "Update Permissions and Change Location").click();
    await vi.waitFor(() => expect(window.location.hash).toBe("#consent"));
  });
  // Nothing changed yet: the consent screen is the confirmation.
  expect(onChanged).not.toHaveBeenCalled();
  expect(changeStorageLocation.mock.calls[0]?.[0]).toEqual({
    location: "public",
    existingData: "move",
  });
});
