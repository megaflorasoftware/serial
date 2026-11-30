// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://serial.test/" }

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { getDefaultStore } from "jotai";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Onboarding } from "~/components/onboarding/Onboarding";
import { connectionStateAtom } from "~/lib/data/atoms";
import {
  markDataSubscriptionConnected,
  markDataSubscriptionFailed,
} from "~/lib/data/subscriptionConnection";
import { savedOnboardingStep } from "~/lib/onboarding/progress";
import { stopOnboarding, useOnboarding } from "~/lib/onboarding/store";

const mocks = vi.hoisted(() => ({
  progress: vi.fn(),
  saveProgress: vi.fn(() => Promise.resolve()),
}));

vi.mock("~/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "user-1" } } }) },
}));
vi.mock("~/lib/orpc", () => ({
  orpc: {
    onboarding: {
      getProgress: {
        queryOptions: () => ({
          queryKey: ["onboarding-progress"],
          queryFn: mocks.progress,
        }),
        queryKey: () => ["onboarding-progress"],
      },
    },
    userConfig: { setThemePair: { mutationOptions: () => ({}) } },
  },
  orpcRouterClient: { onboarding: { saveProgress: mocks.saveProgress } },
}));
vi.mock("~/components/ui/sidebar", () => ({
  useSidebar: () => ({
    isMobile: false,
    open: false,
    openLeftMobile: false,
    setOpenLeftMobile: () => undefined,
  }),
}));
vi.mock("~/components/onboarding/Guidance", () => ({
  Guidance: () => createElement("div", { "data-testid": "guidance" }),
}));
vi.mock("~/components/ui/responsive-dropdown", () => ({
  ControlledResponsiveDialog: ({ open }: { open: boolean }) =>
    open ? createElement("div", { "data-testid": "onboarding-dialog" }) : null,
}));
vi.mock("~/components/onboarding/OnboardingSyncSlide", () => ({
  OnboardingSyncSlide: () => null,
}));
vi.mock("~/components/onboarding/WelcomeDrawing", () => ({
  WelcomeDrawing: () => null,
}));
vi.mock("~/components/color-theme/ColorModeToggleGroup", () => ({
  ColorModeToggleGroup: () => null,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const roots: Array<ReturnType<typeof createRoot>> = [];
const clients: QueryClient[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const client of clients.splice(0)) client.clear();
  getDefaultStore().set(connectionStateAtom, "unknown");
  stopOnboarding();
  vi.clearAllMocks();
});

/** The `_app` layout: Onboarding renders beside the route outlet. */
function renderApp() {
  const rootRoute = createRootRoute({
    component: () =>
      createElement(
        "div",
        null,
        createElement(Onboarding),
        createElement(Outlet),
      ),
  });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: "/" }),
    createRoute({ getParentRoute: () => rootRoute, path: "/read/$id" }),
    createRoute({ getParentRoute: () => rootRoute, path: "/feeds" }),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(RouterProvider, { router }),
      ),
    ),
  );
  return { router, container };
}

async function settle() {
  for (let i = 0; i < 5; i += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

it("opens the reader offline for a completed account", async () => {
  mocks.progress.mockResolvedValue({ complete: true, step: null });
  act(() => markDataSubscriptionConnected());
  const { router } = renderApp();
  await settle();
  act(() => markDataSubscriptionFailed({ isOnline: false, isVisible: true }));
  await act(() =>
    router.navigate({ to: "/read/$id", params: { id: "item-1" } }),
  );
  await settle();

  expect(router.state.location.pathname).toBe("/read/item-1");
});

const guidance = (container: HTMLElement) =>
  container.querySelector('[data-testid="guidance"]');

/** Onboarding guides on `/`, then the user opens a retained article offline. */
async function openReaderOfflineMidOnboarding() {
  mocks.progress.mockResolvedValue({
    complete: false,
    step: savedOnboardingStep("add-feed"),
  });
  act(() => markDataSubscriptionConnected());
  const app = renderApp();
  await settle();

  // Onboarding loaded online in this session and is guiding on `/`.
  expect(useOnboarding.getState().step).toBe("add-feed");
  expect(guidance(app.container)).not.toBeNull();

  // The browser goes offline: the `offline` listener in useDataSubscription.
  act(() => markDataSubscriptionFailed({ isOnline: false, isVisible: true }));
  await settle();
  expect(guidance(app.container)).toBeNull();

  // Tapping a retained item while disconnected navigates to the reader
  // (useFeedItemActions.openItem / ItemDisplay offlineHref).
  await act(() =>
    app.router.navigate({ to: "/read/$id", params: { id: "item-1" } }),
  );
  await settle();
  return app;
}

it("lets an offline mid-onboarding user open a retained article in the reader", async () => {
  const { router } = await openReaderOfflineMidOnboarding();

  expect(router.state.location.pathname).toBe("/read/item-1");
});

it("keeps the reader open without guidance when the connection returns", async () => {
  const { router, container } = await openReaderOfflineMidOnboarding();

  act(() => markDataSubscriptionConnected());
  await settle();

  expect(router.state.location.pathname).toBe("/read/item-1");
  expect(guidance(container)).toBeNull();
  expect(
    container.querySelector('[data-testid="onboarding-dialog"]'),
  ).toBeNull();
});

it("resumes onboarding on the main page at the next navigation made online", async () => {
  const { router, container } = await openReaderOfflineMidOnboarding();
  act(() => markDataSubscriptionConnected());
  await settle();

  await act(() => router.navigate({ to: "/feeds" }));
  await settle();

  expect(router.state.location.pathname).toBe("/");
  expect(guidance(container)).not.toBeNull();
});
