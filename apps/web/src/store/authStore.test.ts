import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryObserver } from "@tanstack/react-query";
import { ApiError, createApiClient, type Principal } from "@planetlogi/api-client";
import {
  apiClient,
  clearAccountScopedQueries,
  configureWebSessionPolicy,
  currentSessionGeneration,
  getWebSessionPolicy,
  resolveWebApiBase,
  useAuthStore,
} from "./authStore";
import { queryClient } from "./queryClient";

const demoStudent: Principal = {
  id: "stu-1",
  role: "STUDENT",
  displayName: "Raka",
  grade: 1,
  preferredLocale: "id",
  timezone: "Asia/Jakarta",
};

function observeQuery(queryKey: readonly unknown[]) {
  const observer = new QueryObserver(queryClient, {
    queryKey,
    queryFn: () => Promise.resolve(null),
    enabled: false,
  });
  return observer.subscribe(() => {});
}

describe("useAuthStore session resilience", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    configureWebSessionPolicy({});
    useAuthStore.setState({
      user: null,
      hydrated: false,
      hydrationError: false,
      sessionExpired: false,
      logoutError: false,
    });
  });

  it("advances the session generation when the account changes", () => {
    const before = currentSessionGeneration();
    useAuthStore.getState().setUser(demoStudent);
    expect(currentSessionGeneration()).toBeGreaterThan(before);
  });

  it("preserves a known session when me() fails with a transport error", async () => {
    useAuthStore.getState().setUser(demoStudent);
    vi.spyOn(apiClient, "me").mockRejectedValue(new TypeError("Failed to fetch"));

    await useAuthStore.getState().hydrate();

    expect(useAuthStore.getState().user?.id).toBe("stu-1");
    expect(useAuthStore.getState().hydrated).toBe(true);
  });

  it("keeps initial hydration unknown on offline failure, and clears user only on 401/403", async () => {
    vi.spyOn(apiClient, "me").mockRejectedValue(new TypeError("Failed to fetch"));
    await useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().hydrated).toBe(false);
    expect(useAuthStore.getState().hydrationError).toBe(true);

    vi.spyOn(apiClient, "me").mockRejectedValue(new ApiError(401, "unauthenticated"));
    vi.spyOn(apiClient, "refresh").mockRejectedValue(new ApiError(401, "expired"));
    await useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().hydrated).toBe(true);
    expect(useAuthStore.getState().hydrationError).toBe(false);
  });

  it("does not clear a newer setUser() when an older pending logout settles", async () => {
    let resolveLogout!: () => void;
    vi.spyOn(apiClient, "logout").mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveLogout = () => resolve({ ok: true });
        })
    );

    const logoutPromise = useAuthStore.getState().logout();
    useAuthStore.getState().setUser(demoStudent);
    resolveLogout();
    await logoutPromise;

    expect(useAuthStore.getState().user?.id).toBe("stu-1");
  });

  it("clears session even if a background hydrate() starts while logout() is pending", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let resolveLogout!: () => void;
    vi.spyOn(apiClient, "logout").mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveLogout = () => resolve({ ok: true });
        })
    );
    vi.spyOn(apiClient, "me").mockRejectedValue(new TypeError("Failed to fetch"));

    const logoutPromise = useAuthStore.getState().logout();
    await useAuthStore.getState().hydrate();
    resolveLogout();
    await logoutPromise;

    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().hydrated).toBe(true);
    expect(useAuthStore.getState().hydrationError).toBe(false);
  });

  it("ignores a late hydrate() response that settles after logout() completes", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let resolveMe!: (value: { user: Principal }) => void;
    vi.spyOn(apiClient, "me").mockImplementation(
      () =>
        new Promise<{ user: Principal }>((resolve) => {
          resolveMe = resolve;
        })
    );
    vi.spyOn(apiClient, "logout").mockResolvedValue({ ok: true });

    const hydratePromise = useAuthStore.getState().hydrate();
    await useAuthStore.getState().logout();
    resolveMe({ user: demoStudent });
    await hydratePromise;

    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().hydrated).toBe(true);
  });

  it("auto-refreshes once via single-flight lock when parallel requests hit 401 and retries both", async () => {
    let refreshCalls = 0;
    let orbitAttempts = 0;
    let streakAttempts = 0;
    const refreshedUsers: Principal[] = [];
    const expiredSpy = vi.fn();

    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        await refreshGate;
        return new Response(JSON.stringify({ user: demoStudent }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/daily-orbit/today")) {
        orbitAttempts += 1;
        if (orbitAttempts === 1) {
          return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
        }
        return new Response(JSON.stringify({ localDate: "2026-12-23", isOpen: true, slots: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/streak")) {
        streakAttempts += 1;
        if (streakAttempts === 1) {
          return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
        }
        return new Response(JSON.stringify({ currentStreak: 4 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const client = createApiClient("", {
      onSessionRefreshed: (u) => refreshedUsers.push(u),
      onSessionExpired: expiredSpy,
    });

    const p1 = client.getDailyOrbitToday("id", 1);
    const p2 = client.getStreakStatus();
    await vi.waitFor(() => expect(refreshCalls).toBe(1));
    releaseRefresh();

    const [orbit, streak] = await Promise.all([p1, p2]);
    expect(orbit.isOpen).toBe(true);
    expect(streak.currentStreak).toBe(4);
    expect(refreshCalls).toBe(1);
    expect(orbitAttempts).toBe(2);
    expect(streakAttempts).toBe(2);
    expect(refreshedUsers).toEqual([demoStudent]);
    expect(expiredSpy).not.toHaveBeenCalled();
  });

  it("signals session expiry without looping when refresh also returns 401", async () => {
    let refreshCalls = 0;
    const expiredSpy = vi.fn();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ detail: "invalid refresh" }), { status: 401 });
      }
      return new Response(JSON.stringify({ detail: "unauthenticated" }), { status: 401 });
    });

    const client = createApiClient("", { onSessionExpired: expiredSpy });
    await expect(client.getDailyOrbitToday("id", 1)).rejects.toBeInstanceOf(ApiError);
    expect(refreshCalls).toBe(1);
    expect(expiredSpy).toHaveBeenCalledTimes(1);
  });

  it("propagates transient refresh network errors without triggering sessionExpired", async () => {
    const expiredSpy = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify({ detail: "unauthenticated" }), { status: 401 });
    });

    const client = createApiClient("", { onSessionExpired: expiredSpy });
    await expect(client.getDailyOrbitToday("id", 1)).rejects.toBeInstanceOf(TypeError);
    expect(expiredSpy).not.toHaveBeenCalled();
  });

  it("keeps mounted user intact when active session expires and ignores stale callbacks after logout", async () => {
    useAuthStore.getState().setUser(demoStudent);
    useAuthStore.getState().markSessionExpired();
    expect(useAuthStore.getState().sessionExpired).toBe(true);
    expect(useAuthStore.getState().user?.id).toBe("stu-1");

    // Re-login clears sessionExpired
    useAuthStore.getState().setUser(demoStudent);
    expect(useAuthStore.getState().sessionExpired).toBe(false);

    // Explicit logout suppresses stale 401/refresh callbacks from before logout
    let resolve401!: () => void;
    let streakCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/logout")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ user: demoStudent }), { status: 200 });
      }
      streakCalls += 1;
      if (streakCalls === 1) {
        await new Promise<void>((resolve) => {
          resolve401 = resolve;
        });
      }
      return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
    });

    const pendingReq = apiClient.getStreakStatus().catch(() => null);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await useAuthStore.getState().logout();
    resolve401();
    await pendingReq;

    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });

  it("does not run hydrate fallback refresh after failed logout and preserves session until retry succeeds", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let rejectMe!: (err: unknown) => void;
    const refreshSpy = vi.spyOn(apiClient, "refresh").mockResolvedValue({ user: demoStudent });
    vi.spyOn(apiClient, "me").mockImplementation(
      () =>
        new Promise<{ user: Principal }>((_, reject) => {
          rejectMe = reject;
        })
    );
    const logoutSpy = vi
      .spyOn(apiClient, "logout")
      .mockRejectedValueOnce(new TypeError("Offline"))
      .mockResolvedValueOnce({ ok: true });

    const hydratePromise = useAuthStore.getState().hydrate();
    const firstLogout = await useAuthStore.getState().logout();
    rejectMe(new ApiError(401, "expired"));
    await hydratePromise;

    expect(firstLogout).toBe(false);
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(useAuthStore.getState().logoutError).toBe(true);
    expect(useAuthStore.getState().user?.id).toBe("stu-1");

    const retryLogout = await useAuthStore.getState().logout();
    expect(retryLogout).toBe(true);
    expect(logoutSpy).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState().logoutError).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("advances authEpoch and skips replaying write when refresh returns a different account", async () => {
    const otherStudent: Principal = {
      id: "stu-2",
      role: "STUDENT",
      displayName: "Maya",
      grade: 4,
      preferredLocale: "en",
      timezone: "UTC",
    };
    useAuthStore.getState().setUser(demoStudent);

    let submitCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ user: otherStudent }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/daily-orbit/submit")) {
        submitCalls += 1;
        return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(apiClient.submitDailyOrbit(1, { answer: "42" }, "id", 1)).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(submitCalls).toBe(1);
    expect(useAuthStore.getState().user?.id).toBe("stu-2");
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });

  it("invalidates delayed protected-request refresh started while logout is pending", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let resolveLogout!: (res: Response) => void;
    let resolveStreak!: (res: Response) => void;
    let refreshCalls = 0;

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/logout")) {
        return new Promise<Response>((resolve) => {
          resolveLogout = resolve;
        });
      }
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ user: demoStudent }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      return new Promise<Response>((resolve) => {
        resolveStreak = resolve;
      });
    });

    const logoutPromise = useAuthStore.getState().logout();
    // Start a protected request WHILE logout is in flight so it captures the mid-logout authEpoch.
    const delayedReq = apiClient.getStreakStatus().catch((e) => e);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));

    resolveLogout(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const ok = await logoutPromise;
    expect(ok).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();

    // Now the delayed protected request fails with 401 — authEpoch was bumped on logout finish.
    resolveStreak(new Response(JSON.stringify({ detail: "expired" }), { status: 401 }));
    await delayedReq;

    expect(refreshCalls).toBe(0);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });

  it("aborts in-flight refresh when logout() or login() is called", async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveRefresh!: (res: Response) => void;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        capturedSignal = init?.signal as AbortSignal | undefined;
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      if (url.endsWith("/api/v1/auth/logout")) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ detail: "expired" }), { status: 401 }));
    });

    const refreshedSpy = vi.fn();
    const expiredSpy = vi.fn();
    const client = createApiClient("", {
      onSessionRefreshed: refreshedSpy,
      onSessionExpired: expiredSpy,
    });

    const reqPromise = client.getStreakStatus().catch((e) => e);
    await vi.waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);

    await client.logout();
    expect(capturedSignal?.aborted).toBe(true);

    resolveRefresh(
      new Response(JSON.stringify({ user: demoStudent }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const err = await reqPromise;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).sessionExpired).toBe(false);
    expect(refreshedSpy).not.toHaveBeenCalled();
    expect(expiredSpy).not.toHaveBeenCalled();
  });

  it("sets ApiError.sessionExpired only on confirmed 401/403 refresh failure, not 503", async () => {
    const expiredSpy = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ detail: "db unavailable" }), { status: 503 });
      }
      return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
    });

    const client = createApiClient("", { onSessionExpired: expiredSpy });
    const err = await client.getDailyOrbitToday("id", 1).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).sessionExpired).toBe(false);
    expect(expiredSpy).not.toHaveBeenCalled();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ detail: "revoked" }), { status: 401 });
      }
      return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
    });
    const confirmedErr = await client.getDailyOrbitToday("id", 1).catch((e) => e);
    expect(confirmedErr).toBeInstanceOf(ApiError);
    expect((confirmedErr as ApiError).sessionExpired).toBe(true);
    expect(expiredSpy).toHaveBeenCalledTimes(1);
  });

  it("does not trigger automatic refresh on 401 after explicit logout completes", async () => {
    useAuthStore.getState().setUser(demoStudent);
    vi.spyOn(apiClient, "logout").mockResolvedValue({ ok: true });
    await useAuthStore.getState().logout();

    let refreshCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ user: demoStudent }), { status: 200 });
      }
      if (url.includes("/api/v1/daily-orbit/today")) {
        return new Response(JSON.stringify({ detail: "unauthenticated" }), { status: 401 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(apiClient.getDailyOrbitToday("en", 1)).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(refreshCalls).toBe(0);
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });

  it("fails closed on 503 logout revocation failure, blocks refresh, and completes on retry after recovery", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let logoutAttempts = 0;
    let refreshCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/logout")) {
        logoutAttempts += 1;
        if (logoutAttempts === 1) {
          return new Response(
            JSON.stringify({ detail: "unable to revoke session; please try again" }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ user: demoStudent }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/daily-orbit/today")) {
        return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const firstAttempt = await useAuthStore.getState().logout();
    expect(firstAttempt).toBe(false);
    expect(useAuthStore.getState().user?.id).toBe("stu-1");
    expect(useAuthStore.getState().logoutError).toBe(true);

    // Background refresh stays blocked while logout revocation has failed.
    await expect(apiClient.getDailyOrbitToday("en", 1)).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(refreshCalls).toBe(0);

    // Once Redis recovers, retry completes logout and clears local state.
    const retryAttempt = await useAuthStore.getState().logout();
    expect(retryAttempt).toBe(true);
    expect(logoutAttempts).toBe(2);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().logoutError).toBe(false);
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });


  it("purges subscription, invoice, and children caches on logout", async () => {
    const parentA: Principal = {
      id: "parent-a",
      role: "PARENT",
      displayName: "Parent A",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    };
    useAuthStore.getState().setUser(parentA);
    queryClient.setQueryData(["billing-subscription", "parent-a", "en"], {
      planCode: "GALAXY_PREMIUM_ANNUAL",
      invoices: [{ id: "inv-parent-a" }],
    });
    queryClient.setQueryData(["profile-children", "parent-a"], [{ studentId: "child-a" }]);
    queryClient.setQueryData(["parent-overview", "parent-a", "child-a", "en"], { streakDays: 4 });
    vi.spyOn(apiClient, "logout").mockResolvedValue({ ok: true });

    const ok = await useAuthStore.getState().logout();

    expect(ok).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();
    expect(queryClient.getQueryData(["billing-subscription", "parent-a", "en"])).toBeUndefined();
    expect(queryClient.getQueryData(["profile-children", "parent-a"])).toBeUndefined();
    expect(queryClient.getQueryData(["parent-overview", "parent-a", "child-a", "en"])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it("purges Parent A subscription and children caches on same-browser switch to Parent B", () => {
    const parentA: Principal = {
      id: "parent-a",
      role: "PARENT",
      displayName: "Parent A",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    };
    const parentB: Principal = {
      id: "parent-b",
      role: "PARENT",
      displayName: "Parent B",
      preferredLocale: "id",
      timezone: "Asia/Jakarta",
    };
    useAuthStore.getState().setUser(parentA);
    queryClient.setQueryData(["billing-subscription", "parent-a", "en"], {
      planCode: "GALAXY_PREMIUM_ANNUAL",
      invoices: [{ id: "inv-parent-a" }],
    });
    queryClient.setQueryData(["profile-children", "parent-a"], [{ studentId: "child-a" }]);
    queryClient.setQueryData(["assignment-detail", "parent-a", "asg-1", "en"], { assignmentId: "asg-1" });
    queryClient.setQueryData(["daily-orbit-today", "parent-a", "en", 1], { isOpen: true });
    const stopAssignment = observeQuery(["assignment-detail", "parent-a", "asg-1", "en"]);

    useAuthStore.getState().setUser(parentB);
    stopAssignment();

    expect(useAuthStore.getState().user?.id).toBe("parent-b");
    expect(queryClient.getQueryData(["billing-subscription", "parent-a", "en"])).toBeUndefined();
    expect(queryClient.getQueryData(["profile-children", "parent-a"])).toBeUndefined();
    expect(queryClient.getQueryData(["assignment-detail", "parent-a", "asg-1", "en"])).toBeUndefined();
    expect(queryClient.getQueryData(["daily-orbit-today", "parent-a", "en", 1])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);

    queryClient.setQueryData(["billing-subscription", "parent-b", "id"], {
      planCode: "FREE_EXPLORER",
      invoices: [],
    });
    useAuthStore.getState().setUser(parentA);
    expect(queryClient.getQueryData(["billing-subscription", "parent-b", "id"])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it("keeps only active-observed assignment-detail on session expiry and clears sensitive caches even when observed", () => {
    const parentA: Principal = {
      id: "parent-a",
      role: "PARENT",
      displayName: "Parent A",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    };
    useAuthStore.getState().setUser(parentA);
    queryClient.setQueryData(["assignment-detail", "parent-a", "asg-active", "en"], {
      assignmentId: "asg-active",
    });
    queryClient.setQueryData(["assignment-detail", "parent-a", "asg-idle", "en"], {
      assignmentId: "asg-idle",
    });
    queryClient.setQueryData(["billing-subscription", "parent-a", "en"], {
      planCode: "GALAXY_PREMIUM_ANNUAL",
      invoices: [{ id: "inv-parent-a" }],
    });
    queryClient.setQueryData(["subscription", "parent-a"], { planCode: "GALAXY_PREMIUM_ANNUAL" });
    queryClient.setQueryData(["profile-children", "parent-a"], [{ studentId: "child-a" }]);
    queryClient.setQueryData(["daily-orbit-today", "parent-a", "en", 1], { isOpen: true });

    const stopActiveAssignment = observeQuery(["assignment-detail", "parent-a", "asg-active", "en"]);
    const stopBilling = observeQuery(["billing-subscription", "parent-a", "en"]);
    const stopSubscription = observeQuery(["subscription", "parent-a"]);
    const stopChildren = observeQuery(["profile-children", "parent-a"]);

    try {
      useAuthStore.getState().markSessionExpired();

      expect(useAuthStore.getState().sessionExpired).toBe(true);
      expect(useAuthStore.getState().user?.id).toBe("parent-a");
      expect(queryClient.getQueryData(["assignment-detail", "parent-a", "asg-active", "en"])).toEqual({
        assignmentId: "asg-active",
      });
      expect(queryClient.getQueryData(["assignment-detail", "parent-a", "asg-idle", "en"])).toBeUndefined();
      expect(queryClient.getQueryData(["billing-subscription", "parent-a", "en"])).toBeUndefined();
      expect(queryClient.getQueryData(["subscription", "parent-a"])).toBeUndefined();
      expect(queryClient.getQueryData(["profile-children", "parent-a"])).toBeUndefined();
      expect(queryClient.getQueryData(["daily-orbit-today", "parent-a", "en", 1])).toEqual({ isOpen: true });
    } finally {
      stopActiveAssignment();
      stopBilling();
      stopSubscription();
      stopChildren();
    }
  });

  it("is idempotent when markSessionExpired is called repeatedly", () => {
    useAuthStore.getState().setUser(demoStudent);
    queryClient.setQueryData(["billing-subscription", "stu-1", "en"], { planCode: "FREE_EXPLORER" });
    const removeQueriesSpy = vi.spyOn(queryClient, "removeQueries");
    const stateListener = vi.fn();
    const unsubscribe = useAuthStore.subscribe(stateListener);

    try {
      useAuthStore.getState().markSessionExpired();
      expect(useAuthStore.getState().sessionExpired).toBe(true);
      expect(removeQueriesSpy).toHaveBeenCalledTimes(1);
      expect(stateListener).toHaveBeenCalledTimes(1);

      useAuthStore.getState().markSessionExpired();
      useAuthStore.getState().markSessionExpired();

      expect(removeQueriesSpy).toHaveBeenCalledTimes(1);
      expect(stateListener).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().sessionExpired).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it("sets sessionExpired before clearing caches during hydrate refresh expiry", async () => {
    useAuthStore.getState().setUser(demoStudent);
    queryClient.setQueryData(["billing-subscription", "stu-1", "en"], { planCode: "FREE_EXPLORER" });
    vi.spyOn(apiClient, "me").mockRejectedValue(new ApiError(401, "expired"));
    vi.spyOn(apiClient, "refresh").mockRejectedValue(new ApiError(401, "expired"));
    let expiredDuringRemoval: boolean | undefined;
    const originalRemoveQueries = queryClient.removeQueries.bind(queryClient);
    vi.spyOn(queryClient, "removeQueries").mockImplementation((...args) => {
      expiredDuringRemoval = useAuthStore.getState().sessionExpired;
      return originalRemoveQueries(...args);
    });

    await useAuthStore.getState().hydrate();

    expect(expiredDuringRemoval).toBe(true);
    expect(useAuthStore.getState().sessionExpired).toBe(true);
    expect(useAuthStore.getState().user?.id).toBe("stu-1");
    expect(queryClient.getQueryData(["billing-subscription", "stu-1", "en"])).toBeUndefined();
  });

  it("clears active Training sessions on confirmed session expiry", () => {
    const key = ["training-active-session", "stu-1", "en"] as const;
    useAuthStore.getState().setUser(demoStudent);
    queryClient.setQueryData(key, { sessionId: "private-session" });
    const stop = observeQuery(key);
    try {
      useAuthStore.getState().markSessionExpired();
      expect(queryClient.getQueryData(key)).toBeUndefined();
    } finally {
      stop();
    }
  });

  it("clears print report-card queries on confirmed session expiry", () => {
    const studentCardKey = [
      "reports",
      "student-report-card",
      "parent-a",
      "ALL",
      0,
      "child-a",
      "en",
    ] as const;
    const classCardKey = [
      "reports",
      "class-report-card",
      "teacher-a",
      "cls-3a",
      "en",
    ] as const;
    useAuthStore.getState().setUser(demoStudent);
    queryClient.setQueryData(studentCardKey, { studentName: "Child A" });
    queryClient.setQueryData(classCardKey, { className: "3-Alpha" });
    const stopStudent = observeQuery(studentCardKey);
    const stopClass = observeQuery(classCardKey);

    try {
      useAuthStore.getState().markSessionExpired();

      expect(useAuthStore.getState().sessionExpired).toBe(true);
      expect(queryClient.getQueryData(studentCardKey)).toBeUndefined();
      expect(queryClient.getQueryData(classCardKey)).toBeUndefined();
    } finally {
      stopStudent();
      stopClass();
    }
  });

  it("restarts an in-flight mounted query when hydration completes instead of leaving it stuck", async () => {
    let attempts = 0;
    let resolveFirst!: (value: string) => void;
    let resolveSecond!: (value: string) => void;
    const firstFetch = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const secondFetch = new Promise<string>((resolve) => {
      resolveSecond = resolve;
    });
    const queryKey = ["hydration-in-flight-query"];
    const observer = new QueryObserver(queryClient, {
      queryKey,
      staleTime: 0,
      queryFn: () => {
        attempts += 1;
        return attempts === 1 ? firstFetch : secondFetch;
      },
    });
    const unsubscribe = observer.subscribe(() => {});

    try {
      expect(attempts).toBe(1);
      expect(observer.getCurrentResult().fetchStatus).toBe("fetching");

      vi.spyOn(apiClient, "me").mockResolvedValue({ user: demoStudent });
      await useAuthStore.getState().hydrate();

      await vi.waitFor(() => expect(attempts).toBe(2));
      expect(observer.getCurrentResult().data).toBeUndefined();

      resolveFirst("stale-account-data");
      resolveSecond("fresh-session-data");
      await vi.waitFor(() =>
        expect(observer.getCurrentResult()).toMatchObject({
          status: "success",
          data: "fresh-session-data",
        })
      );
    } finally {
      unsubscribe();
      queryClient.removeQueries({ queryKey });
    }
  });

  it("clears a mounted query's cached data immediately when switching accounts", async () => {
    let calls = 0;
    let resolveRefetch!: (value: string) => void;
    const queryKey = ["active-account-data"];
    const observer = new QueryObserver(queryClient, {
      queryKey,
      staleTime: 0,
      queryFn: () => {
        calls += 1;
        if (calls === 1) return Promise.resolve("account-a-data");
        return new Promise<string>((resolve) => {
          resolveRefetch = resolve;
        });
      },
    });
    const unsubscribe = observer.subscribe(() => {});

    try {
      await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe("account-a-data"));

      useAuthStore.getState().setUser(demoStudent);

      expect(queryClient.getQueryData(queryKey)).toBeUndefined();
      expect(observer.getCurrentResult().data).toBeUndefined();
      await vi.waitFor(() => expect(calls).toBe(2));
      resolveRefetch("account-b-data");
      await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe("account-b-data"));
    } finally {
      unsubscribe();
      queryClient.removeQueries({ queryKey });
    }
  });
});

describe("web session policy expiry eviction", () => {
  beforeEach(() => {
    queryClient.clear();
    configureWebSessionPolicy({});
  });

  afterEach(() => {
    queryClient.clear();
    configureWebSessionPolicy({});
  });

  it("defaults to combined web policy preserving observed assignment-detail", () => {
    expect(getWebSessionPolicy()).toEqual({
      portal: "all",
      preserveObservedAssignmentDetailOnExpiry: true,
      clearAllQueriesOnExpiry: false,
    });
  });

  it("student policy preserves actively observed assignment-detail but clears private queries", () => {
    configureWebSessionPolicy({
      portal: "student",
      preserveObservedAssignmentDetailOnExpiry: true,
      clearAllQueriesOnExpiry: false,
    });

    queryClient.setQueryData(["parent-overview", "u1"], { secret: true });
    queryClient.setQueryData(["assignment-detail", "u1", "a1", "en"], { id: "a1" });
    queryClient.setQueryData(["public-catalog"], { plans: [] });
    const observer = new QueryObserver(queryClient, {
      queryKey: ["assignment-detail", "u1", "a1", "en"],
      enabled: false,
    });
    const unsubscribe = observer.subscribe(() => {});

    try {
      clearAccountScopedQueries();
      expect(queryClient.getQueryData(["parent-overview", "u1"])).toBeUndefined();
      expect(queryClient.getQueryData(["assignment-detail", "u1", "a1", "en"])).toEqual({ id: "a1" });
      expect(queryClient.getQueryData(["public-catalog"])).toEqual({ plans: [] });
    } finally {
      unsubscribe();
    }
  });

  it.each(["parent", "teacher", "public"] as const)(
    "%s policy clears all cached queries on expiry",
    (portal) => {
      configureWebSessionPolicy({
        portal,
        preserveObservedAssignmentDetailOnExpiry: false,
        clearAllQueriesOnExpiry: true,
      });

      queryClient.setQueryData(["parent-overview", "u1"], { secret: true });
      queryClient.setQueryData(["assignment-detail", "u1", "a1", "en"], { id: "a1" });
      queryClient.setQueryData(["public-catalog"], { plans: [] });
      const observer = new QueryObserver(queryClient, {
        queryKey: ["assignment-detail", "u1", "a1", "en"],
        enabled: false,
      });
      const unsubscribe = observer.subscribe(() => {});

      try {
        clearAccountScopedQueries();
        expect(queryClient.getQueryData(["parent-overview", "u1"])).toBeUndefined();
        expect(queryClient.getQueryData(["assignment-detail", "u1", "a1", "en"])).toBeUndefined();
        expect(queryClient.getQueryData(["public-catalog"])).toBeUndefined();
      } finally {
        unsubscribe();
      }
    }
  );
});

describe("resolveWebApiBase portal proxy isolation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("preserves VITE_API_BASE_URL for combined web and falls back by runtime", () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    expect(
      resolveWebApiBase({ portal: "all", rawApiBaseUrl: "https://api.yaskur.net", isBrowser: true })
    ).toBe("https://api.yaskur.net");
    expect(resolveWebApiBase({ portal: "all", rawApiBaseUrl: undefined, isBrowser: true })).toBe("");
    expect(resolveWebApiBase({ portal: "all", rawApiBaseUrl: undefined, isBrowser: false })).toBe(
      "http://localhost:8080"
    );
    expect(resolveWebApiBase({ portal: "all", isBrowser: true })).toBe("");
    expect(resolveWebApiBase({ portal: "all", isBrowser: false })).toBe("http://localhost:8080");
    expect(resolveWebApiBase({ portal: "all", rawApiBaseUrl: "", isBrowser: false })).toBe(
      "http://localhost:8080"
    );
  });

  it.each(["public", "student", "parent", "teacher"] as const)(
    "ignores shared rawApiBaseUrl for isolated %s portal",
    (portal) => {
      expect(
        resolveWebApiBase({ portal, rawApiBaseUrl: "https://api.yaskur.net", isBrowser: true })
      ).toBe("");
      expect(
        resolveWebApiBase({ portal, rawApiBaseUrl: "https://api.yaskur.net", isBrowser: false })
      ).toBe("http://localhost:8080");
    }
  );

  it("uses relative /api URL when VITE_PORTAL=student even with VITE_API_BASE_URL set", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_PORTAL", "student");
    vi.stubEnv("VITE_API_BASE_URL", "https://api.yaskur.net");
    vi.stubGlobal("window", {});
    const isolatedStore = await import("./authStore");
    expect(isolatedStore.resolveApiUrl("/api/v1/auth/me")).toBe("/api/v1/auth/me");

    vi.resetModules();
    vi.unstubAllGlobals();
    const isolatedNodeStore = await import("./authStore");
    expect(isolatedNodeStore.resolveApiUrl("/api/v1/auth/me")).toBe(
      "http://localhost:8080/api/v1/auth/me"
    );
  });

  it("keeps VITE_API_BASE_URL when VITE_PORTAL is unset (combined web)", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_PORTAL", "");
    vi.stubEnv("VITE_API_BASE_URL", "https://api.yaskur.net");
    vi.stubGlobal("window", {});
    const combinedStore = await import("./authStore");
    expect(combinedStore.resolveApiUrl("/api/v1/auth/me")).toBe(
      "https://api.yaskur.net/api/v1/auth/me"
    );
  });
});

describe("reauthenticateParent expired-access recovery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function makeJsonRes(status: number, body: unknown) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("does not refresh or expire session on invalid password 401", async () => {
    const fetchMock = vi.fn(async () => makeJsonRes(401, { detail: "invalid password" }));
    vi.stubGlobal("fetch", fetchMock);
    const onSessionExpired = vi.fn();
    const client = createApiClient("", { onSessionExpired });

    await expect(client.reauthenticateParent("wrong")).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("refreshes once and unlocks on unauthenticated 401 with valid refresh token", async () => {
    let reauthCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/auth/reauthenticate") {
        reauthCalls += 1;
        return reauthCalls === 1
          ? makeJsonRes(401, { detail: "unauthenticated" })
          : makeJsonRes(200, { verified: true, reauthExpiresAt: "2026-12-30T12:00:00Z" });
      }
      if (url === "/api/v1/auth/refresh") {
        return makeJsonRes(200, {
          user: { ...demoStudent, id: "par-1", role: "PARENT", sessionLocked: true },
        });
      }
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const onSessionExpired = vi.fn();
    const client = createApiClient("", { onSessionExpired });

    const res = await client.reauthenticateParent("parentpw");
    expect(res.verified).toBe(true);
    expect(reauthCalls).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("refreshes once and preserves invalid password error on retry without expiring session", async () => {
    let reauthCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/auth/reauthenticate") {
        reauthCalls += 1;
        return reauthCalls === 1
          ? makeJsonRes(401, { detail: "unauthenticated" })
          : makeJsonRes(401, { detail: "invalid password" });
      }
      if (url === "/api/v1/auth/refresh") {
        return makeJsonRes(200, {
          user: { ...demoStudent, id: "par-1", role: "PARENT", sessionLocked: true },
        });
      }
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const onSessionExpired = vi.fn();
    const client = createApiClient("", { onSessionExpired });

    await expect(client.reauthenticateParent("wrong")).rejects.toMatchObject({
      status: 401,
      message: "invalid password",
      sessionExpired: false,
    });
    expect(reauthCalls).toBe(2);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("marks sessionExpired when refresh also fails with 401", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/auth/reauthenticate") {
        return makeJsonRes(401, { detail: "unauthenticated" });
      }
      if (url === "/api/v1/auth/refresh") {
        return makeJsonRes(401, { detail: "refresh expired" });
      }
      if (url === "/api/v1/auth/me") {
        return makeJsonRes(401, { detail: "unauthenticated" });
      }
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const onSessionExpired = vi.fn();
    const client = createApiClient("", { onSessionExpired });

    await expect(client.reauthenticateParent("parentpw")).rejects.toMatchObject({
      status: 401,
      sessionExpired: true,
    });
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it("does not refresh or replay reauthenticate if session epoch changed during initial 401", async () => {
    let epoch = 1;
    let resolveFirst!: (res: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/auth/reauthenticate") {
        return new Promise<Response>((res) => {
          resolveFirst = res;
        });
      }
      throw new Error(`unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const client = createApiClient("", {
      captureSessionToken: () => epoch,
    });

    const pending = client.reauthenticateParent("parent-a-pw");
    epoch = 2; // Switched to parent B before initial 401 resolved.
    resolveFirst(makeJsonRes(401, { detail: "unauthenticated" }));
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("marks hydrateVerified=false on transient /me 503 and /me 401 -> /refresh 503 while retaining user", async () => {
    const { createAuthStore } = await import("@planetlogi/auth");
    let mode: "me503" | "refresh503" | "ok" = "me503";
    const store = createAuthStore({
      apiBaseUrl: "",
      createClient: () =>
        createApiClient("", {
          captureSessionToken: () => 0,
        }),
    });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/auth/me") {
        if (mode === "me503") return makeJsonRes(503, { detail: "unavailable" });
        if (mode === "refresh503") return makeJsonRes(401, { detail: "unauthenticated" });
        return makeJsonRes(200, { user: { ...demoStudent, id: "par-1", role: "PARENT" } });
      }
      if (url === "/api/v1/auth/refresh") {
        return makeJsonRes(503, { detail: "unavailable" });
      }
      throw new Error(`unexpected URL: ${url}`);
    }));

    store.useAuthStore.getState().setUser({ ...demoStudent, id: "par-1", role: "PARENT" });
    await store.useAuthStore.getState().hydrate();
    expect(store.useAuthStore.getState().hydrated).toBe(true);
    expect(store.useAuthStore.getState().hydrationError).toBe(false);
    expect(store.useAuthStore.getState().hydrateVerified).toBe(false);

    mode = "refresh503";
    await store.useAuthStore.getState().hydrate();
    expect(store.useAuthStore.getState().hydrated).toBe(true);
    expect(store.useAuthStore.getState().hydrationError).toBe(false);
    expect(store.useAuthStore.getState().hydrateVerified).toBe(false);

    mode = "ok";
    await store.useAuthStore.getState().hydrate();
    expect(store.useAuthStore.getState().hydrateVerified).toBe(true);
  });

  it("does not restore user when setUser(null) invalidates an in-flight hydrate /me request", async () => {
    const { createAuthStore } = await import("@planetlogi/auth");
    let resolveMe!: (res: Response) => void;
    const store = createAuthStore({
      apiBaseUrl: "",
      createClient: () =>
        createApiClient("", {
          captureSessionToken: () => 0,
        }),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((res) => { resolveMe = res; }))
    );

    store.useAuthStore.getState().setUser({ ...demoStudent, id: "par-1", role: "PARENT" });
    const pendingHydrate = store.useAuthStore.getState().hydrate();
    // Simulate sibling signed_out calling setUser(null) while /me is still in flight.
    store.useAuthStore.getState().setUser(null);
    resolveMe(makeJsonRes(200, { user: { ...demoStudent, id: "par-1", role: "PARENT" } }));
    await pendingHydrate;
    expect(store.useAuthStore.getState().user).toBeNull();
  });
});
