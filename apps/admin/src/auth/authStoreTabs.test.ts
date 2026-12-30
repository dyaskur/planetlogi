// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import type { Principal } from "@planetlogi/api-client";
import { ApiError } from "@planetlogi/api-client";
import { apiClient, signIn, useAuthStore } from "./authStore";

const KEY = "planetlogi-admin:account";
const admin: Principal = { id: "adm-1", role: "ADMIN", displayName: "A", grade: 0, preferredLocale: "en", timezone: "Asia/Jakarta" };
const hidden = () => document.documentElement.style.visibility === "hidden";
const changedElsewhere = (newValue: string | null) =>
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue }));
const restored = () => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.style.visibility = "";
  signIn(admin);
});

it("keeps the page when the same person signs in elsewhere", () => {
  changedElsewhere("adm-1 2");
  expect(hidden()).toBe(false);
});

it.each([" 2", "adm-2 2", null])("leaves for %j, even if the record has changed again since", (value) => {
  expect(localStorage.getItem(KEY)).toMatch(/^adm-1 /);
  changedElsewhere(value);
  expect(hidden()).toBe(true);
});

it("does not let a session check change the record after signing out", async () => {
  vi.spyOn(apiClient, "logout").mockResolvedValue({ ok: true });
  await useAuthStore.getState().logout();
  vi.spyOn(apiClient, "me").mockResolvedValue({ user: admin } as never);
  await useAuthStore.getState().hydrate();
  expect(localStorage.getItem(KEY)).toMatch(/^ \d+$/);
});

it("shows a restored page only once the server confirms the same person", async () => {
  const me = vi.spyOn(apiClient, "me").mockResolvedValue({ user: admin } as never);
  restored();
  expect(hidden()).toBe(true);
  await settle();
  expect(hidden()).toBe(false);

  // Restored twice: only the newer check counts, and it is still on its way.
  let answer: (value: unknown) => void = () => {};
  me.mockResolvedValueOnce({ user: admin } as never);
  me.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never);
  restored();
  restored();
  await settle();
  expect(hidden()).toBe(true);
  answer({ user: admin });
  await settle();
  expect(hidden()).toBe(false);

  const signedOut = new ApiError(401, "unauthenticated");
  me.mockRejectedValue(signedOut);
  vi.spyOn(apiClient, "refresh").mockRejectedValue(signedOut);
  restored();
  await settle();
  expect(hidden()).toBe(true);
});

it("keeps the page hidden when someone signs out during the check of a restored page", async () => {
  let answer: (value: unknown) => void = () => {};
  vi.spyOn(apiClient, "me").mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
  restored();
  changedElsewhere(" 2");
  answer({ user: admin });
  await settle();
  expect(hidden()).toBe(true);
});
