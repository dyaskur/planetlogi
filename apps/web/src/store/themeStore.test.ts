// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThemeId } from "@planetlogi/ui/themes";
import { apiClient, useAuthStore } from "./authStore";
import { initThemeSync, resetThemeSyncForTests, useThemeStore } from "./themeStore";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ user: null, hydrated: true, logoutError: false, sessionExpired: false });
  initThemeSync();
  resetThemeSyncForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("themeStore race & session safety", () => {
  it("does not interrupt an in-flight logout when a theme save finishes", async () => {
    const saveDef = deferred<{ preferredTheme: ThemeId }>();
    const logoutDef = deferred<{ ok: boolean }>();

    vi.spyOn(apiClient, "updatePreferredTheme").mockReturnValue(saveDef.promise);
    vi.spyOn(apiClient, "logout").mockReturnValue(logoutDef.promise);

    useAuthStore.getState().setUser({
      id: "stu-1",
      role: "STUDENT",
      displayName: "Nadia",
      grade: 3,
      preferredLocale: "id",
      preferredTheme: "twilight",
      timezone: "Asia/Jakarta",
    });

    const savePromise = useThemeStore.getState().selectTheme("cloud-sky");
    const logoutPromise = useAuthStore.getState().logout();

    // Theme save resolves while logout is still in flight.
    saveDef.resolve({ preferredTheme: "cloud-sky" });
    await savePromise;

    // Logout finishes and must still clear the session instead of being aborted.
    logoutDef.resolve({ ok: true });
    const loggedOut = await logoutPromise;

    expect(loggedOut).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("serializes rapid clicks so the latest choice wins without overlapping PATCHes", async () => {
    const first = deferred<{ preferredTheme: ThemeId }>();
    const second = deferred<{ preferredTheme: ThemeId }>();
    const calls: ThemeId[] = [];
    vi.spyOn(apiClient, "updatePreferredTheme").mockImplementation((theme) => {
      calls.push(theme);
      return calls.length === 1 ? first.promise : second.promise;
    });

    useAuthStore.getState().setUser({
      id: "stu-1",
      role: "STUDENT",
      displayName: "Nadia",
      grade: 3,
      preferredLocale: "id",
      preferredTheme: "twilight",
      timezone: "Asia/Jakarta",
    });

    const p1 = useThemeStore.getState().selectTheme("berry");
    const p2 = useThemeStore.getState().selectTheme("aurora");
    const p3 = useThemeStore.getState().selectTheme("cotton-candy");

    // Only the first request should be in flight; intermediate "aurora" is coalesced into "cotton-candy".
    expect(calls).toEqual(["berry"]);

    first.resolve({ preferredTheme: "berry" });
    await vi.waitFor(() => expect(calls).toEqual(["berry", "cotton-candy"]));

    second.resolve({ preferredTheme: "cotton-candy" });
    await Promise.all([p1, p2, p3]);

    expect(useThemeStore.getState().theme).toBe("cotton-candy");
    expect(useAuthStore.getState().user?.preferredTheme).toBe("cotton-candy");
  });

  it("drops stale theme response when another account signs in mid-save", async () => {
    const first = deferred<{ preferredTheme: ThemeId }>();
    vi.spyOn(apiClient, "updatePreferredTheme").mockReturnValue(first.promise);

    useAuthStore.getState().setUser({
      id: "stu-a",
      role: "STUDENT",
      displayName: "Student A",
      grade: 2,
      preferredLocale: "en",
      preferredTheme: "twilight",
      timezone: "Asia/Jakarta",
    });

    const savePromise = useThemeStore.getState().selectTheme("berry");

    // Switch to Student B with cloud-sky preference before Student A's PATCH resolves.
    useAuthStore.getState().setUser({
      id: "stu-b",
      role: "STUDENT",
      displayName: "Student B",
      grade: 4,
      preferredLocale: "id",
      preferredTheme: "cloud-sky",
      timezone: "Asia/Jakarta",
    });

    expect(useThemeStore.getState().theme).toBe("cloud-sky");

    first.resolve({ preferredTheme: "berry" });
    await savePromise;

    // Student B's theme and auth snapshot must remain untouched.
    expect(useThemeStore.getState().theme).toBe("cloud-sky");
    expect(useAuthStore.getState().user?.id).toBe("stu-b");
    expect(useAuthStore.getState().user?.preferredTheme).toBe("cloud-sky");
  });
});
