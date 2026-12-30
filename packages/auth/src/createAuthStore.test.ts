import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Principal } from "@planetlogi/api-client";
import {
  CMS_ROLES,
  SCHOOL_ONBOARDING_ROLES,
  TEACHER_PORTAL_ROLES,
  accountScope,
  canAccessAdminCms,
  canAccessTeacherPortal,
  canManageSchools,
  createAuthStore,
  hasRole,
  isParent,
  isStudent,
  isUnauthenticatedError,
  resolveApiUrlWithBase,
} from "./index";

const studentA: Principal = {
  id: "stu-a",
  role: "STUDENT",
  displayName: "Raka",
  grade: 3,
  preferredLocale: "id",
  timezone: "Asia/Jakarta",
};

const studentB: Principal = {
  id: "stu-b",
  role: "STUDENT",
  displayName: "Maya",
  grade: 5,
  preferredLocale: "en",
  timezone: "UTC",
};

const adminUser: Principal = {
  id: "adm-1",
  role: "ADMIN",
  displayName: "Admin",
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
};

describe("createAuthStore isolation and lifecycle hooks", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps counters, state, and refresh coordination isolated across instances", async () => {
    const webChanged = vi.fn();
    const adminChanged = vi.fn();
    const webExpired = vi.fn();
    const adminExpired = vi.fn();

    const webAuth = createAuthStore({
      apiBaseUrl: "https://web.test",
      onAccountChanged: webChanged,
      onSessionExpired: webExpired,
    });
    const adminAuth = createAuthStore({
      apiBaseUrl: "https://admin.test",
      onAccountChanged: adminChanged,
      onSessionExpired: adminExpired,
    });

    const initialAdminGen = adminAuth.currentSessionGeneration();
    webAuth.useAuthStore.getState().setUser(studentA);
    expect(webAuth.currentSessionGeneration()).toBeGreaterThan(0);
    expect(adminAuth.currentSessionGeneration()).toBe(initialAdminGen);
    expect(adminAuth.useAuthStore.getState().user).toBeNull();
    expect(webChanged).toHaveBeenCalledTimes(1);
    expect(adminChanged).not.toHaveBeenCalled();

    adminAuth.useAuthStore.getState().setUser(adminUser);
    vi.spyOn(webAuth.apiClient, "logout").mockResolvedValue({ ok: true });
    await webAuth.useAuthStore.getState().logout();
    expect(webAuth.useAuthStore.getState().user).toBeNull();
    expect(adminAuth.useAuthStore.getState().user?.id).toBe("adm-1");

    webAuth.useAuthStore.getState().setUser(studentA);
    webAuth.useAuthStore.getState().markSessionExpired();
    expect(webAuth.useAuthStore.getState().sessionExpired).toBe(true);
    expect(adminAuth.useAuthStore.getState().sessionExpired).toBe(false);
    expect(webExpired).toHaveBeenCalledWith(studentA);
    expect(adminExpired).not.toHaveBeenCalled();

    expect(webAuth.resolveApiUrl("/api/v1/auth/me")).toBe("https://web.test/api/v1/auth/me");
    expect(adminAuth.resolveApiUrl("/api/v1/auth/me")).toBe("https://admin.test/api/v1/auth/me");
  });

  it("emits onAccountChanged only when principal id changes", () => {
    const onAccountChanged = vi.fn();
    const auth = createAuthStore({ apiBaseUrl: "", onAccountChanged });

    auth.useAuthStore.getState().setUser(null);
    expect(onAccountChanged).not.toHaveBeenCalled();

    auth.useAuthStore.getState().setUser(studentA);
    expect(onAccountChanged).toHaveBeenLastCalledWith({ previous: null, next: studentA });

    auth.useAuthStore.getState().setUser({ ...studentA, displayName: "Raka Updated" });
    expect(onAccountChanged).toHaveBeenCalledTimes(1);

    auth.useAuthStore.getState().setUser(studentB);
    expect(onAccountChanged).toHaveBeenCalledTimes(2);
    expect(onAccountChanged).toHaveBeenLastCalledWith({
      previous: { ...studentA, displayName: "Raka Updated" },
      next: studentB,
    });
  });

  it("sets sessionExpired before invoking onSessionExpired and stays idempotent", async () => {
    let seenExpired: boolean | undefined;
    let onSessionExpiredCalls = 0;
    const auth = createAuthStore({
      apiBaseUrl: "",
      onSessionExpired: () => {
        onSessionExpiredCalls += 1;
        seenExpired = auth.useAuthStore.getState().sessionExpired;
      },
    });

    // Anonymous expiry must be ignored.
    auth.useAuthStore.getState().markSessionExpired();
    expect(onSessionExpiredCalls).toBe(0);

    auth.useAuthStore.getState().setUser(studentA);
    vi.spyOn(auth.apiClient, "me").mockRejectedValue(new ApiError(401, "expired"));
    vi.spyOn(auth.apiClient, "refresh").mockRejectedValue(new ApiError(401, "expired"));

    await auth.useAuthStore.getState().hydrate();
    expect(seenExpired).toBe(true);
    expect(onSessionExpiredCalls).toBe(1);
    expect(auth.useAuthStore.getState().user?.id).toBe("stu-a");

    // Repeated calls do not re-fire onSessionExpired.
    auth.useAuthStore.getState().markSessionExpired();
    expect(onSessionExpiredCalls).toBe(1);
  });

  it("fails closed on logout errors, blocks refresh until retry succeeds, and fires onLogout only once", async () => {
    const onLogout = vi.fn();
    const auth = createAuthStore({ apiBaseUrl: "", onLogout });
    auth.useAuthStore.getState().setUser(studentA);

    let logoutCalls = 0;
    let refreshCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/logout")) {
        logoutCalls += 1;
        return logoutCalls === 1
          ? new Response(JSON.stringify({ detail: "unavailable" }), { status: 503 })
          : new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ user: studentA }), { status: 200 });
      }
      return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
    });

    const first = await auth.useAuthStore.getState().logout();
    expect(first).toBe(false);
    expect(auth.useAuthStore.getState().logoutError).toBe(true);
    expect(auth.useAuthStore.getState().user?.id).toBe("stu-a");
    expect(onLogout).not.toHaveBeenCalled();

    await expect(auth.apiClient.getStreakStatus()).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(refreshCalls).toBe(0);

    const second = await auth.useAuthStore.getState().logout();
    expect(second).toBe(true);
    expect(auth.useAuthStore.getState().user).toBeNull();
    expect(auth.useAuthStore.getState().logoutError).toBe(false);
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(onLogout).toHaveBeenCalledWith(studentA);
  });

  it("keeps refresh blocked after clearLogoutError until logout retry or new setUser", async () => {
    const auth = createAuthStore({ apiBaseUrl: "" });
    auth.useAuthStore.getState().setUser(studentA);

    let logoutCalls = 0;
    let refreshCalls = 0;
    let streakCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/logout")) {
        logoutCalls += 1;
        return logoutCalls === 1
          ? new Response(JSON.stringify({ detail: "down" }), { status: 503 })
          : new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ user: studentB }), { status: 200 });
      }
      streakCalls += 1;
      return streakCalls === 1
        ? new Response(JSON.stringify({ detail: "expired" }), { status: 401 })
        : new Response(JSON.stringify({ currentStreak: 3 }), { status: 200 });
    });

    expect(await auth.useAuthStore.getState().logout()).toBe(false);
    auth.useAuthStore.getState().clearLogoutError();
    expect(auth.useAuthStore.getState().logoutError).toBe(false);

    await expect(auth.apiClient.getStreakStatus()).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(refreshCalls).toBe(0);

    // Retry logout clears the refresh gate.
    expect(await auth.useAuthStore.getState().logout()).toBe(true);
    // A new login enables refresh again.
    auth.useAuthStore.getState().setUser(studentB);
    streakCalls = 0;
    const streak = await auth.apiClient.getStreakStatus();
    expect(streak.currentStreak).toBe(3);
    expect(refreshCalls).toBe(1);
  });

  it("rejects stale me() responses that started before syncRefreshedUser switched accounts", async () => {
    const onAccountChanged = vi.fn();
    const auth = createAuthStore({ apiBaseUrl: "", onAccountChanged });
    auth.useAuthStore.getState().setUser(studentA);

    let resolveMe!: (value: { user: Principal }) => void;
    vi.spyOn(auth.apiClient, "me").mockImplementation(
      () =>
        new Promise<{ user: Principal }>((resolve) => {
          resolveMe = resolve;
        })
    );

    const hydratePromise = auth.useAuthStore.getState().hydrate();
    // Concurrent refresh switches account without bumping sessionGeneration.
    auth.useAuthStore.getState().syncRefreshedUser(studentB);
    expect(auth.useAuthStore.getState().user?.id).toBe("stu-b");

    resolveMe({ user: studentA });
    await hydratePromise;

    expect(auth.useAuthStore.getState().user?.id).toBe("stu-b");
    expect(onAccountChanged).toHaveBeenCalledTimes(2);
    expect(onAccountChanged).toHaveBeenLastCalledWith({ previous: studentA, next: studentB });
  });

  it("does not emit sessionExpired when hydrate hits 401 while logout is in flight", async () => {
    const onSessionExpired = vi.fn();
    const auth = createAuthStore({ apiBaseUrl: "", onSessionExpired });
    auth.useAuthStore.getState().setUser(studentA);

    let resolveLogout!: () => void;
    vi.spyOn(auth.apiClient, "logout").mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveLogout = () => resolve({ ok: true });
        })
    );
    vi.spyOn(auth.apiClient, "me").mockRejectedValue(new ApiError(401, "expired"));

    const logoutPromise = auth.useAuthStore.getState().logout();
    await auth.useAuthStore.getState().hydrate();
    resolveLogout();
    await logoutPromise;

    expect(auth.useAuthStore.getState().sessionExpired).toBe(false);
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(auth.useAuthStore.getState().user).toBeNull();
  });

  it("runs overlapping 401 refreshes independently across two store instances", async () => {
    let webRefreshCalls = 0;
    let adminRefreshCalls = 0;
    let webStreakCalls = 0;
    let adminStreakCalls = 0;
    let releaseWeb!: () => void;
    let releaseAdmin!: () => void;
    const webGate = new Promise<void>((r) => {
      releaseWeb = r;
    });
    const adminGate = new Promise<void>((r) => {
      releaseAdmin = r;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://web.test/api/v1/auth/refresh") {
        webRefreshCalls += 1;
        await webGate;
        return new Response(JSON.stringify({ user: studentA }), { status: 200 });
      }
      if (url === "https://admin.test/api/v1/auth/refresh") {
        adminRefreshCalls += 1;
        await adminGate;
        return new Response(JSON.stringify({ user: adminUser }), { status: 200 });
      }
      if (url === "https://web.test/api/v1/streak/status") {
        webStreakCalls += 1;
        return webStreakCalls === 1
          ? new Response(JSON.stringify({ detail: "expired" }), { status: 401 })
          : new Response(JSON.stringify({ currentStreak: 2 }), { status: 200 });
      }
      if (url === "https://admin.test/api/v1/streak/status") {
        adminStreakCalls += 1;
        return adminStreakCalls === 1
          ? new Response(JSON.stringify({ detail: "expired" }), { status: 401 })
          : new Response(JSON.stringify({ currentStreak: 5 }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const webAuth = createAuthStore({ apiBaseUrl: "https://web.test" });
    const adminAuth = createAuthStore({ apiBaseUrl: "https://admin.test" });
    webAuth.useAuthStore.getState().setUser(studentA);
    adminAuth.useAuthStore.getState().setUser(adminUser);

    const webPromise = webAuth.apiClient.getStreakStatus();
    const adminPromise = adminAuth.apiClient.getStreakStatus();
    await vi.waitFor(() => {
      expect(webRefreshCalls).toBe(1);
      expect(adminRefreshCalls).toBe(1);
    });
    releaseWeb();
    releaseAdmin();

    const [webRes, adminRes] = await Promise.all([webPromise, adminPromise]);
    expect(webRes.currentStreak).toBe(2);
    expect(adminRes.currentStreak).toBe(5);
  });

  it("ignores superseded logout and late hydrate responses", async () => {
    const onLogout = vi.fn();
    const auth = createAuthStore({ apiBaseUrl: "", onLogout });
    auth.useAuthStore.getState().setUser(studentA);

    let resolveLogout!: () => void;
    vi.spyOn(auth.apiClient, "logout").mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveLogout = () => resolve({ ok: true });
        })
    );
    let resolveMe!: (value: { user: Principal }) => void;
    vi.spyOn(auth.apiClient, "me").mockImplementation(
      () =>
        new Promise<{ user: Principal }>((resolve) => {
          resolveMe = resolve;
        })
    );

    const hydratePromise = auth.useAuthStore.getState().hydrate();
    const logoutPromise = auth.useAuthStore.getState().logout();
    auth.useAuthStore.getState().setUser(studentB);
    resolveMe({ user: studentA });
    resolveLogout();
    await hydratePromise;
    const logoutOk = await logoutPromise;

    expect(logoutOk).toBe(false);
    expect(onLogout).not.toHaveBeenCalled();
    expect(auth.useAuthStore.getState().user?.id).toBe("stu-b");
  });

  it("bumps authEpoch and skips write replay when refresh returns a different account", async () => {
    const onAccountChanged = vi.fn();
    const auth = createAuthStore({ apiBaseUrl: "", onAccountChanged });
    auth.useAuthStore.getState().setUser(studentA);

    let submitCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ user: studentB }), {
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

    await expect(
      auth.apiClient.submitDailyOrbit(1, { answer: "42" }, "en", 3)
    ).rejects.toMatchObject({ status: 401, sessionExpired: false });
    expect(submitCalls).toBe(1);
    expect(auth.useAuthStore.getState().user?.id).toBe("stu-b");
    expect(onAccountChanged).toHaveBeenLastCalledWith({ previous: studentA, next: studentB });
  });

  it("deduplicates concurrent 401 refreshes within a single store instance", async () => {
    let refreshCalls = 0;
    let orbitCalls = 0;
    let streakCalls = 0;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        await refreshGate;
        return new Response(JSON.stringify({ user: studentA }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v1/daily-orbit/today")) {
        orbitCalls += 1;
        return orbitCalls === 1
          ? new Response(JSON.stringify({ detail: "expired" }), { status: 401 })
          : new Response(JSON.stringify({ localDate: "2026-12-29", isOpen: true, slots: [] }), {
              status: 200,
            });
      }
      if (url.includes("/api/v1/streak")) {
        streakCalls += 1;
        return streakCalls === 1
          ? new Response(JSON.stringify({ detail: "expired" }), { status: 401 })
          : new Response(JSON.stringify({ currentStreak: 7 }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const auth = createAuthStore({ apiBaseUrl: "" });
    auth.useAuthStore.getState().setUser(studentA);

    const p1 = auth.apiClient.getDailyOrbitToday("en", 3);
    const p2 = auth.apiClient.getStreakStatus();
    await vi.waitFor(() => expect(refreshCalls).toBe(1));
    releaseRefresh();

    const [orbit, streak] = await Promise.all([p1, p2]);
    expect(orbit.isOpen).toBe(true);
    expect(streak.currentStreak).toBe(7);
    expect(refreshCalls).toBe(1);
  });
});

describe("tabs sharing one sign-in", () => {
  // The browser's cookies and the server's tokens. "strict" is a server without the overlap.
  function signedInBrowser({ strict = false } = {}) {
    const cookies = { access: "expired", refresh: 1 };
    let live = 1;
    let signedIn = true;
    let loseNextReply = false;
    const calls = { refresh: 0 };
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const sent = { ...cookies };
      await Promise.resolve();
      const ok = signedIn && sent.access === "valid";
      if (String(input).endsWith("/auth/logout")) {
        signedIn = false;
        return reply(200, { ok: true });
      }
      if (!String(input).endsWith("/auth/refresh")) {
        return ok ? reply(200, { user: studentA, currentStreak: 7 }) : reply(401, {});
      }
      calls.refresh += 1;
      if (!signedIn || (sent.refresh !== live && (strict || sent.refresh !== live - 1))) return reply(401, {});
      if (sent.refresh === live) live += 1;
      if (loseNextReply) {
        loseNextReply = false;
        throw new TypeError("Failed to fetch");
      }
      Object.assign(cookies, { access: "valid", refresh: live });
      return reply(200, { user: studentA });
    });
    return {
      calls,
      expireAccess: () => (cookies.access = "expired"),
      loseNextReply: () => (loseNextReply = true),
    };
  }

  function webLocks() {
    const queues = new Map<string, Promise<unknown>>();
    return {
      request: async (name: string, options: LockOptions, task: (lock: Lock | null) => unknown) => {
        const running = queues.get(name);
        if (running && options.ifAvailable) return task(null);
        const done = (async () => {
          await running;
          return task({ name, mode: "exclusive" });
        })();
        queues.set(name, done);
        await done;
        if (queues.get(name) === done) queues.delete(name);
      },
    };
  }

  afterEach(() => vi.unstubAllGlobals());

  const openTab = () => createAuthStore({ apiBaseUrl: "" });

  it.each([
    ["with a lock", {}, true, 1],
    ["without a lock", {}, false, 2],
    ["without a lock or an overlap on the server", { strict: true }, false, 2],
  ])("keeps both tabs signed in %s", async (_, server, locks, refreshes) => {
    vi.stubGlobal("navigator", locks ? { locks: webLocks() } : {});
    const browser = signedInBrowser(server);
    const tabs = [openTab(), openTab()];

    await Promise.all(tabs.map((tab) => tab.useAuthStore.getState().hydrate()));
    expect(tabs.map((tab) => tab.useAuthStore.getState().user?.id)).toEqual(["stu-a", "stu-a"]);
    expect(browser.calls.refresh).toBe(refreshes);

    browser.expireAccess();
    const answers = await Promise.all(tabs.map((tab) => tab.apiClient.getStreakStatus()));
    expect(answers.map((answer) => answer.currentStreak)).toEqual([7, 7]);
    expect(tabs.map((tab) => tab.useAuthStore.getState().sessionExpired)).toEqual([false, false]);
    expect(browser.calls.refresh).toBe(refreshes * 2);
  });

  it("stays signed in when the reply to a renewal is lost", async () => {
    vi.stubGlobal("navigator", {});
    const browser = signedInBrowser();
    const tab = openTab();
    tab.useAuthStore.getState().setUser(studentA);

    browser.loseNextReply();
    await expect(tab.apiClient.getStreakStatus()).rejects.toThrow("Failed to fetch");
    expect(tab.useAuthStore.getState().sessionExpired).toBe(false);
    expect((await tab.apiClient.getStreakStatus()).currentStreak).toBe(7);
  });

  it("can't renew after signing out in another tab", async () => {
    vi.stubGlobal("navigator", { locks: webLocks() });
    const browser = signedInBrowser();
    const [first, second] = [openTab(), openTab()];
    await Promise.all([first, second].map((tab) => tab.useAuthStore.getState().hydrate()));

    await first.useAuthStore.getState().logout();
    browser.expireAccess();
    await expect(second.apiClient.getStreakStatus()).rejects.toMatchObject({ sessionExpired: true });
    expect(second.useAuthStore.getState().sessionExpired).toBe(true);
  });
});

describe("role predicates and auth helpers", () => {
  it("enforces documented portal roles", () => {
    expect(CMS_ROLES).toEqual(["ADMIN", "CONTENT_EDITOR"]);
    expect(SCHOOL_ONBOARDING_ROLES).toEqual(["ADMIN"]);
    expect(TEACHER_PORTAL_ROLES).toEqual(["TEACHER", "SCHOOL_ADMIN", "ADMIN"]);

    expect(canAccessAdminCms({ role: "ADMIN" })).toBe(true);
    expect(canAccessAdminCms({ role: "CONTENT_EDITOR" })).toBe(true);
    expect(canAccessAdminCms({ role: "SCHOOL_ADMIN" })).toBe(false);
    expect(canAccessAdminCms(null)).toBe(false);

    expect(canManageSchools({ role: "ADMIN" })).toBe(true);
    expect(canManageSchools({ role: "CONTENT_EDITOR" })).toBe(false);
    expect(canManageSchools({ role: "SCHOOL_ADMIN" })).toBe(false);

    expect(canAccessTeacherPortal({ role: "TEACHER" })).toBe(true);
    expect(canAccessTeacherPortal({ role: "SCHOOL_ADMIN" })).toBe(true);
    expect(canAccessTeacherPortal({ role: "ADMIN" })).toBe(true);
    expect(canAccessTeacherPortal({ role: "CONTENT_EDITOR" })).toBe(false);

    expect(isStudent({ role: "STUDENT" })).toBe(true);
    expect(isStudent({ role: "PARENT" })).toBe(false);
    expect(isParent({ role: "PARENT" })).toBe(true);
    expect(isParent({ role: "STUDENT" })).toBe(false);
    expect(hasRole({ role: "ADMIN" }, SCHOOL_ONBOARDING_ROLES)).toBe(true);
  });

  it("handles accountScope, isUnauthenticatedError, and resolveApiUrlWithBase", () => {
    expect(accountScope(null)).toBe("guest");
    expect(accountScope(studentA)).toBe("stu-a");

    expect(isUnauthenticatedError(new ApiError(401, "no"))).toBe(true);
    expect(isUnauthenticatedError(new ApiError(403, "forbidden"))).toBe(true);
    expect(isUnauthenticatedError(new ApiError(503, "down"))).toBe(false);
    expect(isUnauthenticatedError(new TypeError("offline"))).toBe(false);

    expect(resolveApiUrlWithBase("https://api.test/", "")).toBe("");
    expect(resolveApiUrlWithBase("https://api.test/", "https://cdn.test/a.mp3")).toBe(
      "https://cdn.test/a.mp3"
    );
    expect(resolveApiUrlWithBase("", "/api/v1/tts/1")).toBe("/api/v1/tts/1");
    expect(resolveApiUrlWithBase("https://api.test/", "/api/v1/tts/1")).toBe(
      "https://api.test/api/v1/tts/1"
    );
    expect(resolveApiUrlWithBase("https://api.test/", "api/v1/tts/1")).toBe(
      "https://api.test/api/v1/tts/1"
    );
  });
});
