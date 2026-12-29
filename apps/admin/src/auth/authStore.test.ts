import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryObserver } from "@tanstack/react-query";
import { createAuthStore } from "@planetlogi/auth";
import type { Principal } from "@planetlogi/api-client";
import { apiClient, clearAdminQueries, useAuthStore } from "./authStore";
import { queryClient } from "./queryClient";

const adminUser: Principal = {
  id: "adm-1",
  role: "ADMIN",
  displayName: "Admin Satu",
  grade: 0,
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
};

const editorUser: Principal = {
  id: "edt-1",
  role: "CONTENT_EDITOR",
  displayName: "Editor Dua",
  grade: 0,
  preferredLocale: "id",
  timezone: "Asia/Jakarta",
};

function observeQuery(queryKey: readonly unknown[]) {
  const observer = new QueryObserver(queryClient, {
    queryKey,
    queryFn: () => Promise.resolve({ secret: "temp" }),
    enabled: false,
  });
  return observer.subscribe(() => {});
}

describe("apps/admin authStore cache and session isolation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.setState({
      user: null,
      hydrated: false,
      hydrationError: false,
      sessionExpired: false,
      logoutError: false,
    });
  });

  it("clears ALL cached admin queries and mutations (even observed ones) on expiry, account switch, and logout", async () => {
    expect(queryClient.getDefaultOptions().mutations).toMatchObject({
      networkMode: "always",
      gcTime: 0,
      retry: false,
    });

    const seedMutation = (secret: string) =>
      queryClient.getMutationCache().build(queryClient, {
        mutationFn: async () => ({ tempPassword: secret }),
      });

    useAuthStore.getState().setUser(adminUser);
    const unsub1 = observeQuery(["admin-schools", "adm-1"]);
    const unsub2 = observeQuery(["assignment-detail", "a-1"]);
    queryClient.setQueryData(["admin-schools", "adm-1"], { schools: [{ id: "s1" }] });
    queryClient.setQueryData(["assignment-detail", "a-1"], { draft: "should-not-remain" });
    seedMutation("pw-expire");
    expect(queryClient.getMutationCache().getAll()).toHaveLength(1);

    useAuthStore.getState().markSessionExpired();
    expect(queryClient.getQueryData(["admin-schools", "adm-1"])).toBeUndefined();
    expect(queryClient.getQueryData(["assignment-detail", "a-1"])).toBeUndefined();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    queryClient.setQueryData(["admin-cms-overview", "adm-1", "en"], { questions: [1] });
    seedMutation("pw-switch");
    useAuthStore.getState().setUser(editorUser);
    expect(queryClient.getQueryData(["admin-cms-overview", "adm-1", "en"])).toBeUndefined();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    queryClient.setQueryData(["admin-support-tickets", "edt-1", "id"], { tickets: [1] });
    seedMutation("pw-logout");
    vi.spyOn(apiClient, "logout").mockResolvedValue({ ok: true });
    const ok = await useAuthStore.getState().logout();
    expect(ok).toBe(true);
    expect(queryClient.getQueryData(["admin-support-tickets", "edt-1", "id"])).toBeUndefined();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    unsub1();
    unsub2();
  });

  it("blocks refresh after failed logout until retry succeeds", async () => {
    useAuthStore.getState().setUser(adminUser);
    const logoutSpy = vi
      .spyOn(apiClient, "logout")
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce({ ok: true });

    expect(await useAuthStore.getState().logout()).toBe(false);
    expect(useAuthStore.getState().logoutError).toBe(true);
    useAuthStore.getState().clearLogoutError();

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(apiClient.refresh()).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(await useAuthStore.getState().logout()).toBe(true);
    expect(logoutSpy).toHaveBeenCalledTimes(2);
  });

  it("keeps auth state isolated from a second createAuthStore instance", () => {
    const otherStore = createAuthStore({
      apiBaseUrl: "https://web.example.test",
      onAccountChanged: () => {},
      onSessionExpired: () => {},
      onLogout: () => {},
    });

    useAuthStore.getState().setUser(adminUser);
    otherStore.useAuthStore.getState().setUser(editorUser);

    expect(useAuthStore.getState().user?.id).toBe("adm-1");
    expect(otherStore.useAuthStore.getState().user?.id).toBe("edt-1");

    clearAdminQueries();
    useAuthStore.getState().markSessionExpired();
    expect(useAuthStore.getState().sessionExpired).toBe(true);
    expect(otherStore.useAuthStore.getState().sessionExpired).toBe(false);
  });
});
