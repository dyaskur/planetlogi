// @vitest-environment jsdom
import { act, useSyncExternalStore } from "react";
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
  hydrationError: false,
  hydrated: true,
  hydrateVerified: true,
  sessionExpired: false,
  lockParentSession: vi.fn(async () => ({ locked: true })),
  reauthenticateParent: vi.fn(async () => ({
    verified: true,
    reauthExpiresAt: "2026-12-30T12:00:00Z",
  })),
  logout: vi.fn(async () => true),
  hydrate: vi.fn(async () => {}),
}));

vi.mock("../../store/signOutMarker", () => ({
  followUser: () => {},
  openedBeforeSignOut: () => false,
  recordSignOut: () => {},
  startVisit: () => {},
}));

vi.mock("../../store/authStore", () => {
  const listeners = new Set<() => void>();
  let snapshotCache: { ref: Record<string, unknown> | null; snap: Record<string, unknown> } | null = null;
  const storeState = () => {
    const next = {
      user: authMock.user,
      hydrated: authMock.hydrated,
      hydrationError: authMock.hydrationError,
      hydrateVerified: authMock.hydrateVerified,
      sessionExpired: authMock.sessionExpired,
      logoutError: false,
      hydrate: authMock.hydrate,
      logout: authMock.logout,
      setUser: (user: Record<string, unknown> | null) => {
        authMock.user = user;
        authMock.hydrated = true;
        authMock.hydrationError = false;
        authMock.hydrateVerified = true;
        authMock.sessionExpired = false;
        for (const cb of listeners) cb();
      },
      clearLogoutError: vi.fn(),
    };
    if (
      snapshotCache &&
      snapshotCache.ref === authMock.user &&
      snapshotCache.snap.hydrated === next.hydrated &&
      snapshotCache.snap.hydrationError === next.hydrationError &&
      snapshotCache.snap.hydrateVerified === next.hydrateVerified &&
      snapshotCache.snap.sessionExpired === next.sessionExpired
    ) {
      return snapshotCache.snap;
    }
    snapshotCache = { ref: authMock.user, snap: next };
    return next;
  };
  const hook = Object.assign(
    (selector?: (s: Record<string, unknown>) => unknown) => {
      const s = useSyncExternalStore(
        (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        storeState
      );
      return selector ? selector(s) : s;
    },
    {
      getState: storeState,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      setState: (partial: Record<string, unknown>) => {
        if ("user" in partial) {
          authMock.user = partial.user as Record<string, unknown> | null;
        }
        if ("hydrated" in partial) authMock.hydrated = Boolean(partial.hydrated);
        if ("hydrationError" in partial) authMock.hydrationError = Boolean(partial.hydrationError);
        if ("hydrateVerified" in partial) authMock.hydrateVerified = Boolean(partial.hydrateVerified);
        if ("sessionExpired" in partial) authMock.sessionExpired = Boolean(partial.sessionExpired);
        for (const cb of listeners) cb();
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
import {
  PARENT_LOCK_STORAGE_KEY,
  PARENT_PENDING_LOCK_STORAGE_KEY,
  clearPendingParentLock,
  lockParentNow,
  readPendingParentLock,
  unlockParentWithPassword,
  useParentLockStore,
  useParentSessionGuard,
} from "./parentLock";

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
    authMock.hydrationError = false;
    authMock.hydrated = true;
    authMock.hydrateVerified = true;
    authMock.sessionExpired = false;
    authMock.lockParentSession.mockClear();
    authMock.reauthenticateParent.mockClear();
    authMock.logout.mockClear();
    authMock.hydrate.mockClear();
    authMock.hydrate.mockImplementation(async () => {});
    clearPendingParentLock();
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

  it("hides protected content on persisted bfcache restore while hydrate is pending or fails", async () => {
    queryClient.setQueryData(["parent-overview", "par-1"], { child: "Secret" });
    let resolveHydrate!: () => void;
    authMock.hydrate.mockImplementationOnce(
      () =>
        new Promise<void>((res) => {
          resolveHydrate = res;
        })
    );
    await renderGate(60_000, "en");
    expect(container.textContent).toContain("Private Child Data");

    await act(async () => {
      const ev = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(ev, "persisted", { value: true });
      window.dispatchEvent(ev);
    });
    expect(queryClient.getQueryData(["parent-overview", "par-1"])).toBeUndefined();
    expect(container.textContent).not.toContain("Private Child Data");
    expect(authMock.hydrate).toHaveBeenCalledTimes(1);

    // Failed hydration (even with hydrated=true, hydrationError=false like real transient 503)
    // keeps private content hidden and shows retry card.
    authMock.hydrationError = false;
    authMock.hydrateVerified = false;
    await act(async () => {
      resolveHydrate();
    });
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();

    // Successful retry restores content.
    authMock.hydrate.mockImplementationOnce(async () => {
      authMock.hydrationError = false;
      authMock.hydrated = true;
      authMock.hydrateVerified = true;
    });
    const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.common.sessionRetry)
    );
    expect(retryBtn).toBeDefined();
    await act(async () => {
      retryBtn!.click();
    });
    expect(container.textContent).toContain("Private Child Data");
  });

  it("persists failed server locks across reloads and retries when mounted/online", async () => {
    authMock.lockParentSession.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await lockParentNow("manual");
    });
    expect(readPendingParentLock("par-1")).not.toBeNull();
    expect(window.localStorage.getItem(PARENT_PENDING_LOCK_STORAGE_KEY)).toContain("par-1");

    // Simulate reload: in-memory lock reset and server still reports sessionLocked=false.
    useParentLockStore.getState().reset();
    authMock.user = { ...authMock.user!, sessionLocked: false };
    authMock.lockParentSession.mockResolvedValueOnce({ locked: true });
    await renderGate(60_000, "en");
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.textContent).toContain(resources.en.portals.parentLock.title);
    expect(authMock.lockParentSession).toHaveBeenCalledTimes(2);
    expect(readPendingParentLock("par-1")).toBeNull();
  });

  it("sends a new server lock when an older lock response is still pending after an unlock", async () => {
    let resolveFirst!: (v: { locked: boolean }) => void;
    let rejectSecond!: (e: Error) => void;
    authMock.lockParentSession
      .mockImplementationOnce(() => new Promise((res) => (resolveFirst = res)))
      .mockImplementationOnce(() => new Promise((_, rej) => (rejectSecond = rej)));

    const first = lockParentNow("manual");
    await unlockParentWithPassword("pw");
    const second = lockParentNow("manual");
    expect(authMock.lockParentSession).toHaveBeenCalledTimes(2);

    // The older response must not clear the newer lock's record, which is all a reload would see.
    resolveFirst({ locked: true });
    await first;
    expect(readPendingParentLock("par-1")).not.toBeNull();
    rejectSecond(new Error("offline"));
    await second;
    expect(readPendingParentLock("par-1")).not.toBeNull();
  });

  it("reconciles server snapshot before unlocking on cross-tab unlock broadcast", async () => {
    authMock.user = { ...authMock.user!, sessionLocked: true };
    let resolveHydrate!: () => void;
    authMock.hydrate.mockImplementationOnce(
      () =>
        new Promise<void>((res) => {
          resolveHydrate = res;
        })
    );
    await renderGate(60_000, "en");
    expect(container.textContent).not.toContain("Private Child Data");

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "unlocked", userId: "par-1", ts: Date.now() }),
        })
      );
    });
    expect(container.textContent).not.toContain("Private Child Data");

    authMock.user = { ...authMock.user!, sessionLocked: false };
    await act(async () => {
      resolveHydrate();
    });
    expect(useParentLockStore.getState().locked).toBe(false);
    expect(container.textContent).toContain("Private Child Data");
  });

  it("ignores a late unlock response after switching to another parent account", async () => {
    let resolveUnlock!: (v: { verified: boolean; reauthExpiresAt: string }) => void;
    authMock.reauthenticateParent.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveUnlock = res;
        })
    );
    const unlockPromise = unlockParentWithPassword("parent-a-pw");
    authMock.user = {
      id: "par-2",
      role: "PARENT",
      displayName: "Parent Two",
      preferredLocale: "en",
      sessionLocked: true,
      reauthExpiresAt: null,
    };
    useParentLockStore.getState().lock("manual", "par-2");
    resolveUnlock({ verified: true, reauthExpiresAt: "2026-12-30T12:00:00Z" });
    const res = await unlockPromise;
    expect(res.applied).toBe(false);
    expect(useParentLockStore.getState().locked).toBe(true);
    expect(authMock.user.sessionLocked).toBe(true);
  });

  it("still calls server lock when browser localStorage throws", async () => {
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    try {
      await act(async () => {
        await lockParentNow("manual");
      });
      expect(authMock.lockParentSession).toHaveBeenCalledTimes(1);
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });

  it("keeps locked when cross-tab unlock hydrate finishes unverified", async () => {
    authMock.user = { ...authMock.user!, sessionLocked: false };
    useParentLockStore.getState().lock("manual", "par-1");
    authMock.hydrate.mockImplementationOnce(async () => {
      authMock.hydrateVerified = false;
      authMock.hydrationError = false;
    });
    await renderGate(60_000, "en");
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "unlocked", userId: "par-1", ts: Date.now() }),
        })
      );
    });
    expect(useParentLockStore.getState().locked).toBe(true);
    expect(container.textContent).not.toContain("Private Child Data");
  });

  it("clears caches and signs out sibling tab on signed_out broadcast", async () => {
    queryClient.setQueryData(["parent-overview", "par-1"], { child: "Alya" });
    await renderGate(60_000, "en");
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "signed_out", userId: "par-1", ts: Date.now() }),
        })
      );
    });
    expect(queryClient.getQueryData(["parent-overview", "par-1"])).toBeUndefined();
    expect(authMock.user).toBeNull();
    expect(container.textContent).not.toContain("Private Child Data");
  });

  it("ignores a delayed cross-tab unlock hydrate when a newer lock arrives", async () => {
    authMock.user = { ...authMock.user!, sessionLocked: true };
    let resolveHydrate!: () => void;
    authMock.hydrate.mockImplementationOnce(
      () =>
        new Promise<void>((res) => {
          resolveHydrate = res;
        })
    );
    await renderGate(60_000, "en");
    expect(container.textContent).not.toContain("Private Child Data");

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "unlocked", userId: "par-1", ts: Date.now() }),
        })
      );
    });
    // Newer lock arrives while the unlock verification hydrate is still pending.
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "locked", userId: "par-1", reason: "manual", ts: Date.now() }),
        })
      );
    });

    authMock.user = { ...authMock.user!, sessionLocked: false };
    authMock.hydrateVerified = true;
    authMock.hydrationError = false;
    await act(async () => {
      resolveHydrate();
    });
    expect(useParentLockStore.getState().locked).toBe(true);
    expect(container.textContent).not.toContain("Private Child Data");
  });

  it("keeps failed bfcache restore verification closed across newly mounted route gates", async () => {
    authMock.hydrate.mockImplementationOnce(async () => {
      authMock.hydrateVerified = false;
      authMock.hydrationError = false;
    });
    await renderGate(60_000, "en");
    expect(container.textContent).toContain("Private Child Data");

    await act(async () => {
      const ev = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(ev, "persisted", { value: true });
      window.dispatchEvent(ev);
    });
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();

    // Simulate navigating to another protected route that mounts a fresh ParentLockGate.
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await renderGate(60_000, "en");
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();

    // Retry succeeds and reopens protected content.
    authMock.hydrate.mockImplementationOnce(async () => {
      authMock.hydrated = true;
      authMock.hydrateVerified = true;
      authMock.hydrationError = false;
    });
    const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.common.sessionRetry)
    );
    await act(async () => {
      retryBtn!.click();
    });
    expect(container.textContent).toContain("Private Child Data");
  });

  it("invokes onSignedOut callback from SessionExpiredModal on logout and different-account login only when successful", async () => {
    const { SessionExpiredModal } = await import("../../components/auth/SessionExpiredModal");
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
      defaultNS: "common",
    });
    const onSignedOut = vi.fn();
    authMock.sessionExpired = true;
    authMock.logout.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const rootRoute = createRootRoute({
      component: () => (
        <SessionExpiredModal locale="en" portalMode="parent" onSignedOut={onSignedOut} />
      ),
    });
    const loginRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale/login",
      component: () => <div>Login Target</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([loginRoute]),
      history: createMemoryHistory({ initialEntries: ["/en"] }),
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

    const loginInsteadBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.auth.sessionExpiredGoToLogin)
    )!;
    await act(async () => {
      loginInsteadBtn.click();
    });
    expect(onSignedOut).not.toHaveBeenCalled();

    await act(async () => {
      loginInsteadBtn.click();
    });
    expect(onSignedOut).toHaveBeenCalledWith("par-1");
  });

  it("handles sibling lock broadcasts on unprotected parent-shell routes via useParentSessionGuard", async () => {
    function GuardOnlyPage() {
      useParentSessionGuard(60_000);
      return <div>Help Page</div>;
    }
    queryClient.setQueryData(["profile-children", "par-1"], [{ studentId: "child-1" }]);
    await act(async () => {
      root.render(<GuardOnlyPage />);
    });
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "locked", userId: "par-1", reason: "manual", ts: Date.now() }),
        })
      );
    });
    expect(queryClient.getQueryData(["profile-children", "par-1"])).toBeUndefined();
    expect(useParentLockStore.getState().locked).toBe(true);
    expect(authMock.user?.sessionLocked).toBe(true);

    // Navigating back to a protected route shows lock screen immediately.
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
      defaultNS: "common",
    });
    const rootRoute = createRootRoute({
      component: () => (
        <ParentLockGate locale="en" trackInactivity={false}>
          <div data-testid="secret">Private Child Data</div>
        </ParentLockGate>
      ),
    });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ["/en"] }),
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
    expect(container.textContent).not.toContain("Private Child Data");
    expect(container.textContent).toContain(resources.en.portals.parentLock.title);
  });

  it("clears ParentLockScreen password and visibility state when parent account switches", async () => {
    authMock.user = { ...authMock.user!, id: "par-1", sessionLocked: true };
    await renderGate(60_000, "en");
    const inputA = container.querySelector("#parent-lock-password") as HTMLInputElement;
    const toggleBtnA = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.auth.showPassword)
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        inputA,
        "ParentASecret!"
      );
      inputA.dispatchEvent(new Event("input", { bubbles: true }));
      toggleBtnA.click();
    });
    expect(inputA.value).toBe("ParentASecret!");
    expect(inputA.type).toBe("text");

    await act(async () => {
      authMock.user = {
        id: "par-2",
        role: "PARENT",
        displayName: "Parent Two",
        preferredLocale: "en",
        sessionLocked: true,
        reauthExpiresAt: null,
      };
      useParentLockStore.getState().lock("manual", "par-2");
    });
    // Notify the auth store subscriber via the mocked setState helper.
    const { useAuthStore } = await import("../../store/authStore");
    await act(async () => {
      useAuthStore.setState({ user: authMock.user as never });
    });

    const inputB = container.querySelector("#parent-lock-password") as HTMLInputElement;
    expect(inputB.value).toBe("");
    expect(inputB.type).toBe("password");
  });

  it("clears SessionExpiredModal credentials when account changes or modal reopens", async () => {
    const { SessionExpiredModal } = await import("../../components/auth/SessionExpiredModal");
    const { useAuthStore } = await import("../../store/authStore");
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
      defaultNS: "common",
    });
    authMock.sessionExpired = true;
    const rootRoute = createRootRoute({
      component: () => <SessionExpiredModal locale="en" portalMode="parent" />,
    });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ["/en"] }),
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

    const idInput = container.querySelector("#relogin-identifier") as HTMLInputElement;
    const pwInput = container.querySelector("#relogin-password") as HTMLInputElement;
    const toggleBtn = container.querySelector(
      `button[aria-label="${resources.en.auth.showPassword}"]`
    ) as HTMLButtonElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        idInput,
        "parent-a@example.com"
      );
      idInput.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        pwInput,
        "ParentASecret!"
      );
      pwInput.dispatchEvent(new Event("input", { bubbles: true }));
      toggleBtn.click();
    });
    expect(idInput.value).toBe("parent-a@example.com");
    expect(pwInput.value).toBe("ParentASecret!");
    expect(pwInput.type).toBe("text");

    await act(async () => {
      useAuthStore.setState({
        user: {
          id: "par-2",
          role: "PARENT",
          displayName: "Parent Two",
          preferredLocale: "en",
          timezone: "Asia/Jakarta",
          sessionLocked: false,
          reauthExpiresAt: null,
        },
        sessionExpired: true,
      });
    });
    const idInputB = container.querySelector("#relogin-identifier") as HTMLInputElement;
    const pwInputB = container.querySelector("#relogin-password") as HTMLInputElement;
    expect(idInputB.value).toBe("");
    expect(pwInputB.value).toBe("");
    expect(pwInputB.type).toBe("password");
  });

  it("skips hydrate after a sibling signed_out discards an in-flight unlock response", async () => {
    authMock.user = { ...authMock.user!, sessionLocked: true };
    let resolveUnlock!: (v: { verified: boolean; reauthExpiresAt: string }) => void;
    authMock.reauthenticateParent.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveUnlock = res;
        })
    );
    await renderGate(60_000, "en");
    const input = container.querySelector("#parent-lock-password") as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "parent-a-pw"
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    // Sibling logout arrives before /reauthenticate resolves.
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "signed_out", userId: "par-1", ts: Date.now() }),
        })
      );
    });
    expect(authMock.user).toBeNull();
    authMock.hydrate.mockClear();

    await act(async () => {
      resolveUnlock({ verified: true, reauthExpiresAt: "2026-12-30T12:00:00Z" });
    });
    expect(authMock.hydrate).not.toHaveBeenCalled();
    expect(authMock.user).toBeNull();
  });

  it("clears revealed password on same-account sibling lock in ParentLockScreen and SessionExpiredModal", async () => {
    const { SessionExpiredModal } = await import("../../components/auth/SessionExpiredModal");
    authMock.user = { ...authMock.user!, id: "par-1", sessionLocked: true };
    await renderGate(60_000, "en");
    const lockInput = container.querySelector("#parent-lock-password") as HTMLInputElement;
    const lockToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.auth.showPassword)
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        lockInput,
        "RevealedSecret!"
      );
      lockInput.dispatchEvent(new Event("input", { bubbles: true }));
      lockToggle.click();
    });
    expect(lockInput.type).toBe("text");
    expect(lockInput.value).toBe("RevealedSecret!");

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PARENT_LOCK_STORAGE_KEY,
          newValue: JSON.stringify({ type: "locked", userId: "par-1", reason: "manual", ts: Date.now() }),
        })
      );
    });
    const lockInputAfter = container.querySelector("#parent-lock-password") as HTMLInputElement;
    expect(lockInputAfter.value).toBe("");
    expect(lockInputAfter.type).toBe("password");

    // Also verify SessionExpiredModal clears revealed password when lockVersion (resetKey) increments.
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
      defaultNS: "common",
    });
    authMock.sessionExpired = true;
    function Wrapper() {
      const lockVersion = useParentLockStore((s) => s.lockVersion);
      return <SessionExpiredModal locale="en" portalMode="parent" resetKey={lockVersion} />;
    }
    const rootRoute = createRootRoute({ component: Wrapper });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ["/en"] }),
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
    const reloginPw = container.querySelector("#relogin-password") as HTMLInputElement;
    const reloginToggle = container.querySelector(
      `button[aria-label="${resources.en.auth.showPassword}"]`
    ) as HTMLButtonElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        reloginPw,
        "RevealedExpiry!"
      );
      reloginPw.dispatchEvent(new Event("input", { bubbles: true }));
      reloginToggle.click();
    });
    expect(reloginPw.type).toBe("text");
    await act(async () => {
      useParentLockStore.getState().lock("manual", "par-1");
    });
    const reloginPwAfter = container.querySelector("#relogin-password") as HTMLInputElement;
    expect(reloginPwAfter.value).toBe("");
    expect(reloginPwAfter.type).toBe("password");
  });

  it("does not restore user when SessionExpiredModal login resolves after sibling signed_out", async () => {
    const { SessionExpiredModal } = await import("../../components/auth/SessionExpiredModal");
    const { apiClient, useAuthStore } = await import("../../store/authStore");
    let resolveLogin!: (v: { user: Record<string, unknown> }) => void;
    const apiLogoutSpy = vi.fn(async () => ({ ok: true }));
    apiClient.logout = apiLogoutSpy as never;
    apiClient.login = vi.fn(
      () =>
        new Promise((res) => {
          resolveLogin = res;
        })
    ) as never;

    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
      defaultNS: "common",
    });
    authMock.sessionExpired = true;
    const rootRoute = createRootRoute({
      component: () => <SessionExpiredModal locale="en" portalMode="parent" />,
    });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ["/en"] }),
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

    const idInput = container.querySelector("#relogin-identifier") as HTMLInputElement;
    const pwInput = container.querySelector("#relogin-password") as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        idInput,
        "parent-a@example.com"
      );
      idInput.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        pwInput,
        "parent-a-pw"
      );
      pwInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    // Sibling logout clears user before login resolves.
    await act(async () => {
      useAuthStore.getState().setUser(null);
    });
    await act(async () => {
      resolveLogin({
        user: {
          id: "par-1",
          role: "PARENT",
          displayName: "Parent One",
          preferredLocale: "en",
          timezone: "Asia/Jakarta",
        },
      });
    });
    expect(authMock.user).toBeNull();
    expect(apiLogoutSpy).toHaveBeenCalledTimes(1);
  });
});
