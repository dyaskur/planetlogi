import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Principal } from "@planetlogi/api-client";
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
    useAuthStore.setState({ user: null, hydrated: false, hydrationError: false });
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
});
