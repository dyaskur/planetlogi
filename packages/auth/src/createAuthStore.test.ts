import { beforeEach, describe, expect, it, vi } from "vitest";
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
  resolveApiUrl,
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

  it("handles accountScope, isUnauthenticatedError, and resolveApiUrl", () => {
    expect(accountScope(null)).toBe("guest");
    expect(accountScope(studentA)).toBe("stu-a");

    expect(isUnauthenticatedError(new ApiError(401, "no"))).toBe(true);
    expect(isUnauthenticatedError(new ApiError(403, "forbidden"))).toBe(true);
    expect(isUnauthenticatedError(new ApiError(503, "down"))).toBe(false);
    expect(isUnauthenticatedError(new TypeError("offline"))).toBe(false);

    expect(resolveApiUrl("https://api.test/", "")).toBe("");
    expect(resolveApiUrl("https://api.test/", "https://cdn.test/a.mp3")).toBe(
      "https://cdn.test/a.mp3"
    );
    expect(resolveApiUrl("", "/api/v1/tts/1")).toBe("/api/v1/tts/1");
    expect(resolveApiUrl("https://api.test/", "/api/v1/tts/1")).toBe(
      "https://api.test/api/v1/tts/1"
    );
    expect(resolveApiUrl("https://api.test/", "api/v1/tts/1")).toBe(
      "https://api.test/api/v1/tts/1"
    );
  });
});
