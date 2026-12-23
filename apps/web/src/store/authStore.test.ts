import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type Principal } from "@planetlogi/api-client";
import { apiClient, currentSessionGeneration, useAuthStore } from "./authStore";

const demoStudent: Principal = {
  id: "stu-1",
  role: "STUDENT",
  displayName: "Raka",
  grade: 1,
  preferredLocale: "id",
  timezone: "Asia/Jakarta",
};

describe("useAuthStore session resilience", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      user: null,
      hydrated: false,
      hydrationError: false,
      sessionExpired: false,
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

  it("does not trigger sessionExpired on transient refresh network errors", async () => {
    const expiredSpy = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify({ detail: "unauthenticated" }), { status: 401 });
    });

    const client = createApiClient("", { onSessionExpired: expiredSpy });
    await expect(client.getDailyOrbitToday("id", 1)).rejects.toBeInstanceOf(ApiError);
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

  it("does not run hydrate fallback refresh or restore user after offline logout", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let rejectMe!: (err: unknown) => void;
    const refreshSpy = vi.spyOn(apiClient, "refresh").mockResolvedValue({ user: demoStudent });
    vi.spyOn(apiClient, "me").mockImplementation(
      () =>
        new Promise<{ user: Principal }>((_, reject) => {
          rejectMe = reject;
        })
    );
    vi.spyOn(apiClient, "logout").mockRejectedValue(new TypeError("Offline"));

    const hydratePromise = useAuthStore.getState().hydrate();
    await useAuthStore.getState().logout();
    rejectMe(new ApiError(401, "expired"));
    await hydratePromise;

    expect(refreshSpy).not.toHaveBeenCalled();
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

  it("invalidates refreshes started while logout is pending even if logout fails offline", async () => {
    useAuthStore.getState().setUser(demoStudent);
    let resolveLogout!: () => void;
    let rejectLogout!: (err: unknown) => void;
    vi.spyOn(apiClient, "logout").mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve, reject) => {
          resolveLogout = () => resolve({ ok: true });
          rejectLogout = reject;
        })
    );
    void resolveLogout;

    const logoutPromise = useAuthStore.getState().logout();
    // Simulate a refresh callback arriving from a request started while logout was pending
    useAuthStore.getState().syncRefreshedUser(demoStudent);
    expect(useAuthStore.getState().user?.id).toBe("stu-1"); // still blocked by logoutInFlight

    rejectLogout(new TypeError("Offline"));
    await logoutPromise;

    expect(useAuthStore.getState().user).toBeNull();
    // Even if a pre-clear token arrives after logout finished, it is rejected
    useAuthStore.getState().syncRefreshedUser(demoStudent, 0);
    expect(useAuthStore.getState().user).toBeNull();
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
});
