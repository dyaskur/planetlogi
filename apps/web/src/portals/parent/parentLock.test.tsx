// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";

const authMock = vi.hoisted(() => ({
  user: {
    id: "par-1",
    role: "PARENT",
    displayName: "Parent One",
    preferredLocale: "en" as "en" | "id",
    sessionLocked: false,
    reauthExpiresAt: null as string | null,
  } as Record<string, unknown> | null,
  sessionExpired: false,
  lockParentSession: vi.fn(async () => ({ locked: true })),
  reauthenticateParent: vi.fn(async () => ({
    verified: true,
    reauthExpiresAt: "2026-12-30T12:00:00Z",
  })),
  logout: vi.fn(async () => true),
  hydrate: vi.fn(async () => {}),
}));

vi.mock("../../store/authStore", () => {
  const storeState = () => ({
    user: authMock.user,
    hydrated: true,
    hydrationError: false,
    sessionExpired: authMock.sessionExpired,
    logoutError: false,
    hydrate: authMock.hydrate,
    logout: authMock.logout,
    setUser: vi.fn(),
    clearLogoutError: vi.fn(),
  });
  const hook = Object.assign(
    (selector?: (s: Record<string, unknown>) => unknown) => {
      const s = storeState();
      return selector ? selector(s) : s;
    },
    {
      getState: storeState,
      setState: (partial: Record<string, unknown>) => {
        if ("user" in partial) {
          authMock.user = partial.user as Record<string, unknown> | null;
        }
      },
    }
  );
  return {
    apiClient: {
      lockParentSession: authMock.lockParentSession,
      reauthenticateParent: authMock.reauthenticateParent,
    },
    useAuthStore: hook,
    useAccountScope: () => (authMock.user?.id as string | undefined) ?? "guest",
  };
});

import { queryClient } from "../../store/queryClient";
import { ParentLockGate } from "./ParentLockGate";
import { PARENT_LOCK_STORAGE_KEY, lockParentNow, useParentLockStore } from "./parentLock";

describe("ParentLockGate and ParentLockScreen", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    queryClient.clear();
    useParentLockStore.getState().reset();
    authMock.user = {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent One",
      preferredLocale: "en",
      sessionLocked: false,
      reauthExpiresAt: null,
    };
    authMock.sessionExpired = false;
    authMock.lockParentSession.mockClear();
    authMock.reauthenticateParent.mockClear();
    authMock.logout.mockClear();
    authMock.hydrate.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    useParentLockStore.getState().reset();
  });

  async function renderGate(inactivityTimeoutMs = 5000, lng: "en" | "id" = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng,
      fallbackLng: "en",
      defaultNS: "common",
    });
    const rootRoute = createRootRoute({
      component: () => (
        <ParentLockGate locale={lng} inactivityTimeoutMs={inactivityTimeoutMs}>
          <div data-testid="secret">Private Child Data</div>
        </ParentLockGate>
      ),
    });
    const loginRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale/login",
      component: () => <div>Login Target</div>,
    });
    const forgotRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale/forgot-password",
      component: () => <div>Forgot Target</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([loginRoute, forgotRoute]),
      history: createMemoryHistory({ initialEntries: [`/${lng}`] }),
    });
    await router.load();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <I18nextProvider i18n={i18n}>
            <RouterProvider router={router} />
          </I18nextProvider>
        </QueryClientProvider>
      );
    });
  }

  it("locks on manual lock, clears caches, handles wrong password, and unlocks on valid password", async () => {
    queryClient.setQueryData(["parent-overview", "par-1"], { child: "Alya" });
    await renderGate();
    expect(container.textContent).toContain("Private Child Data");

    await act(async () => {
      await lockParentNow("manual");
    });
    expect(authMock.lockParentSession).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(["parent-overview", "par-1"])).toBeUndefined();
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.textContent).toContain(resources.en.portals.parentLock.title);

    // Wrong password shows error and stays locked.
    authMock.reauthenticateParent.mockRejectedValueOnce(new ApiError(401, "invalid password"));
    const input = container.querySelector("#parent-lock-password") as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "wrongpw");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain(resources.en.portals.parentLock.errorInvalidPassword);
    expect(container.textContent).not.toContain("Private Child Data");

    // Valid password unlocks and re-mounts private content.
    authMock.reauthenticateParent.mockResolvedValueOnce({
      verified: true,
      reauthExpiresAt: "2026-12-30T12:00:00Z",
    });
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "correctpw");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(useParentLockStore.getState().locked).toBe(false);
    expect(authMock.hydrate).toHaveBeenCalled();
  });

  it("locks automatically after inactivity timeout and reacts to cross-tab storage lock events", async () => {
    await renderGate(1000, "id");
    expect(container.textContent).toContain("Private Child Data");

    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    expect(authMock.lockParentSession).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(resources.id.portals.parentLock.title);
    expect(container.textContent).not.toContain("Private Child Data");

    // Reset and test cross-tab lock broadcast via storage event.
    useParentLockStore.getState().reset();
    authMock.user = { ...authMock.user!, sessionLocked: false };
    await renderGate(60_000, "en");
    expect(container.textContent).toContain("Private Child Data");

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "locked", userId: "par-1", reason: "manual", ts: Date.now() }),
        })
      );
    });
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.textContent).toContain(resources.en.portals.parentLock.title);
  });

  it("clears caches and re-hydrates on bfcache pageshow restore", async () => {
    queryClient.setQueryData(["parent-overview", "par-1"], { child: "Secret" });
    await renderGate(60_000, "en");

    await act(async () => {
      const ev = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(ev, "persisted", { value: true });
      window.dispatchEvent(ev);
    });
    expect(queryClient.getQueryData(["parent-overview", "par-1"])).toBeUndefined();
    expect(authMock.hydrate).toHaveBeenCalled();
  });
});
