// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://serial.test/" }

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OnboardingSyncSlide } from "~/components/onboarding/OnboardingSyncSlide";
import { AtprotoConnectionPane } from "~/components/connections/AtprotoConnection";
import { ATPROTO_PERMISSIONS_NOTICE } from "~/components/connections/AtprotoSyncSettingsForm";

const {
  saveSettings,
  unlinkAccount,
  connectionStatus,
  storageOverview,
  changeStorageLocation,
  restoreStorageAccess,
  advanceSavedOnboardingStep,
} = vi.hoisted(() => ({
  advanceSavedOnboardingStep: vi.fn(),
  saveSettings: vi.fn(),
  unlinkAccount: vi.fn(),
  connectionStatus: vi.fn(),
  storageOverview: vi.fn(),
  changeStorageLocation: vi.fn(),
  restoreStorageAccess: vi.fn(),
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
      saveSyncSettings: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: saveSettings,
        }),
      },
      unlinkAccount: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: unlinkAccount,
        }),
      },
      reconnectAccount: { mutationOptions: () => ({}) },
      getStorageOverview: {
        queryOptions: (options: Record<string, unknown>) => ({
          ...options,
          queryKey: ["atproto-storage-overview"],
          queryFn: storageOverview,
        }),
      },
      changeStorageLocation: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: changeStorageLocation,
        }),
      },
      restoreStorageAccess: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: restoreStorageAccess,
        }),
      },
    },
  },
}));
vi.mock("~/components/auth/AtprotoHandleField", () => ({
  AtprotoHandleField: () => null,
}));
vi.mock("~/lib/onboarding/store", () => ({
  advanceOnboarding: vi.fn(),
  advanceSavedOnboardingStep,
}));
vi.mock("~/lib/data/publication-sync", () => ({
  refreshPublicationSyncProgress: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const roots: Array<ReturnType<typeof createRoot>> = [];
const clients: QueryClient[] = [];

const connectedStatus = {
  isConnected: true,
  needsReconnect: false,
  isConfigured: true,
  handle: "alice.example",
  hasWriteScope: false,
  syncPreferences: { method: "none", importAsInactive: false },
  storage: {
    location: "public",
    moving: false,
    paused: false,
    hasPublicWriteScope: false,
    hasPrivateScope: false,
  },
};

beforeEach(() => {
  connectionStatus.mockResolvedValue(connectedStatus);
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
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

const onOpenStorage = vi.fn();

async function renderPane(onboarding = false) {
  const container = document.createElement("div");
  const root = createRoot(container);
  roots.push(root);
  const client = new QueryClient();
  clients.push(client);
  await act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        onboarding
          ? createElement(OnboardingSyncSlide, { run: 4, userId: "alice" })
          : createElement(AtprotoConnectionPane, { onOpenStorage }),
      ),
    );
  });
  await act(async () => {
    await vi.waitFor(() =>
      expect(container.querySelector("form")).not.toBeNull(),
    );
  });
  const buttons = Array.from(container.querySelectorAll("button"));
  return {
    container,
    exportOption: buttons.find(
      (button) => button.textContent === "Export to Atmosphere",
    )!,
    disconnect: buttons.find((button) => button.textContent === "Disconnect")!,
    save: container.querySelector<HTMLButtonElement>('button[type="submit"]')!,
  };
}

function submit(container: HTMLElement) {
  container
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function pendingRequest() {
  let reject!: (error: Error) => void;
  const promise = new Promise<never>((_resolve, rejectPromise) => {
    reject = rejectPromise;
  });
  return { promise, reject };
}

it("restores all actions and keeps edits when Back returns from consent via bfcache", async () => {
  saveSettings.mockResolvedValue({ saved: false, consentUrl: "#consent" });
  const { container, exportOption, save, disconnect } = await renderPane();
  act(() => exportOption.click());
  expect(save.disabled).toBe(false);

  await act(async () => {
    submit(container);
    await vi.waitFor(() => expect(window.location.hash).toBe("#consent"));
  });
  expect(saveSettings).toHaveBeenCalledOnce();
  expect(save.disabled).toBe(true);
  expect(disconnect.disabled).toBe(true);

  act(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  expect(save.disabled).toBe(false);
  expect(disconnect.disabled).toBe(false);
  expect(exportOption.disabled).toBe(false);
  expect(exportOption.getAttribute("aria-checked")).toBe("true");
  expect(saveSettings).toHaveBeenCalledOnce();
});

it("enables Save for a saved write method whose grant lost write, and saves it again through consent", async () => {
  const saved = { method: "export", importAsInactive: false };
  connectionStatus.mockResolvedValue({
    ...connectedStatus,
    hasWriteScope: true,
    syncPreferences: saved,
  });
  const granted = await renderPane();
  expect(granted.container.textContent).not.toContain(
    ATPROTO_PERMISSIONS_NOTICE,
  );
  expect(granted.save.disabled).toBe(true);

  connectionStatus.mockResolvedValue({
    ...connectedStatus,
    syncPreferences: saved,
  });
  saveSettings.mockResolvedValue({ saved: false, consentUrl: "#consent" });
  const { container, save } = await renderPane();
  expect(container.textContent).toContain(ATPROTO_PERMISSIONS_NOTICE);
  expect(save.disabled).toBe(false);
  await act(async () => {
    submit(container);
    await vi.waitFor(() => expect(window.location.hash).toBe("#consent"));
  });
  expect(saveSettings).toHaveBeenCalledOnce();
  expect(saveSettings.mock.calls[0]![0]).toEqual(saved);
});

it("locks Disconnect during Save and restores both actions if Save fails", async () => {
  const pending = pendingRequest();
  saveSettings.mockReturnValue(pending.promise);
  const { container, exportOption, save, disconnect } = await renderPane();
  act(() => exportOption.click());
  await act(async () => {
    submit(container);
    await vi.waitFor(() => expect(disconnect.disabled).toBe(true));
  });
  act(() => disconnect.click());
  expect(unlinkAccount).not.toHaveBeenCalled();
  await act(async () => {
    pending.reject(new Error("Save failed"));
    await vi.waitFor(() => expect(save.disabled).toBe(false));
  });
  expect(disconnect.disabled).toBe(false);
  expect(exportOption.getAttribute("aria-checked")).toBe("true");
});

it("locks settings during Disconnect and keeps the draft if Disconnect fails", async () => {
  const pending = pendingRequest();
  unlinkAccount.mockReturnValue(pending.promise);
  const { exportOption, save, disconnect } = await renderPane();
  act(() => exportOption.click());
  await act(async () => {
    disconnect.click();
    await vi.waitFor(() => expect(save.disabled).toBe(true));
  });
  expect(exportOption.disabled).toBe(true);
  act(() => save.click());
  expect(saveSettings).not.toHaveBeenCalled();
  await act(async () => {
    pending.reject(new Error("Disconnect failed"));
    await vi.waitFor(() => expect(save.disabled).toBe(false));
  });
  expect(disconnect.disabled).toBe(false);
  expect(exportOption.getAttribute("aria-checked")).toBe("true");
});

it("shares the connection identity and settings layout during onboarding without Disconnect", async () => {
  const settings = await renderPane();
  const onboarding = await renderPane(true);
  expect(onboarding.container.textContent).toContain("alice.example");
  expect(onboarding.disconnect).toBeUndefined();
  expect(onboarding.save.textContent).toBe("Next");
  expect(onboarding.save.disabled).toBe(false);
  expect(settings.save.textContent).toBe("Save");
  expect(settings.save.disabled).toBe(true);
  expect(
    onboarding.container.querySelector("#atproto-sync-method")?.outerHTML,
  ).toBe(settings.container.querySelector("#atproto-sync-method")?.outerHTML);
});

it("advances onboarding only after Next saves successfully", async () => {
  let resolve!: (result: { saved: true }) => void;
  saveSettings.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { container, save } = await renderPane(true);
  await act(async () => {
    submit(container);
    await vi.waitFor(() => expect(saveSettings).toHaveBeenCalledOnce());
  });
  expect(save.disabled).toBe(true);
  expect(advanceSavedOnboardingStep).not.toHaveBeenCalled();
  await act(async () => {
    resolve({ saved: true });
    await vi.waitFor(() =>
      expect(advanceSavedOnboardingStep).toHaveBeenCalledWith(
        4,
        "atmosphere-sync-setup",
        "next-steps",
      ),
    );
  });
});

it("shows the shared reconnect row and disables Next for expired onboarding credentials", async () => {
  connectionStatus.mockResolvedValue({
    ...connectedStatus,
    needsReconnect: true,
  });
  const { container, save, disconnect } = await renderPane(true);
  expect(container.textContent).toContain("alice.example");
  expect(container.textContent).toContain("Sign-in expired");
  expect(container.textContent).toContain("Reconnect");
  expect(save.disabled).toBe(true);
  expect(disconnect).toBeUndefined();
});
