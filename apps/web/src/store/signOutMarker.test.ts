// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const KEY = "planetlogi:signed-out-at";
const user = { id: "u1", role: "STUDENT", displayName: "Bima" } as never;
const other = { id: "u2", role: "STUDENT", displayName: "Sari" } as never;

let unload = () => {};

/** Loads the page again, as the browser would. */
async function load(type: string, at: number) {
  vi.resetModules();
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);
  vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(at);
  vi.setSystemTime(at);
  unload();
  const listen = vi.spyOn(window, "addEventListener");
  const { useAuthStore, apiClient } = await import("./authStore");
  vi.spyOn(apiClient, "logout").mockResolvedValue({ ok: true } as never);
  const marker = await import("./signOutMarker");
  const added = listen.mock.calls.map((call) => [...call] as Parameters<typeof window.addEventListener>);
  listen.mockRestore();
  unload = () => added.forEach((call) => window.removeEventListener(...call));
  return { useAuthStore, ...marker };
}

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => {
  unload();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.style.visibility = "";
});

it("drops a page once its visitor signs out, until someone signs in", async () => {
  const { useAuthStore, openedBeforeSignOut, recordSignOut, startVisit } = await load("navigate", 1000);
  expect(openedBeforeSignOut()).toBe(false);
  useAuthStore.setState({ user });
  vi.setSystemTime(2000);
  await useAuthStore.getState().logout();
  expect(localStorage.getItem(KEY)).toBe("2000");
  expect(openedBeforeSignOut()).toBe(true);
  expect((await load("reload", 2500)).openedBeforeSignOut()).toBe(true);

  vi.setSystemTime(3000);
  startVisit();
  expect(openedBeforeSignOut()).toBe(false);
  // One person replaces another at once, in the expired session window.
  recordSignOut();
  startVisit();
  expect(openedBeforeSignOut()).toBe(false);
  recordSignOut();
  expect(openedBeforeSignOut()).toBe(true);
  startVisit();
  expect((await load("reload", 4000)).openedBeforeSignOut()).toBe(false);
});

it("notices a sign-out in another tab, even if a session answer arrives later", async () => {
  const { useAuthStore, openedBeforeSignOut } = await load("navigate", 1000);
  const hydrate = vi.fn(async () => {});
  useAuthStore.setState({ hydrate });
  localStorage.setItem(KEY, "2000");
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "2000" }));
  expect(hydrate).toHaveBeenCalledTimes(1);
  useAuthStore.setState({ user });
  expect(openedBeforeSignOut()).toBe(true);

  // Following along must not look like a second, later sign-out.
  vi.setSystemTime(3000);
  useAuthStore.getState().setUser(null);
  expect(localStorage.getItem(KEY)).toBe("2000");
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "2000" }));
  expect(hydrate).toHaveBeenCalledTimes(1);
});

it("still notices a sign-out in this tab when storage is blocked", async () => {
  for (const method of ["getItem", "setItem"] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
  }
  const { useAuthStore, openedBeforeSignOut } = await load("navigate", 1000);
  expect(openedBeforeSignOut()).toBe(false);
  useAuthStore.setState({ user });
  vi.setSystemTime(2000);
  await useAuthStore.getState().logout();
  expect(openedBeforeSignOut()).toBe(true);
});

it("keeps a bookmark opened after the sign-out, also when reloaded, but not after Back", async () => {
  localStorage.setItem(KEY, "1000");
  expect((await load("navigate", 2000)).openedBeforeSignOut()).toBe(false);
  expect((await load("reload", 3000)).openedBeforeSignOut()).toBe(false);
  expect((await load("back_forward", 4000)).openedBeforeSignOut()).toBe(true);
  expect((await load("reload", 5000)).openedBeforeSignOut()).toBe(true);
});

const hidden = () => document.documentElement.style.visibility === "hidden";
const signOutElsewhere = async () => {
  localStorage.setItem(KEY, "2000");
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "2000" }));
  await new Promise((resolve) => setTimeout(resolve));
};

it("leaves when someone else has signed in from another tab, whichever check finds out", async () => {
  const { useAuthStore, startVisit } = await load("navigate", 1000);
  const { setUser, syncRefreshedUser } = useAuthStore.getState();
  setUser(user);
  syncRefreshedUser({ ...(user as object), displayName: "Renamed" } as never);
  setUser(null);
  setUser(user);
  startVisit();
  setUser(other);
  expect(hidden()).toBe(false);
  syncRefreshedUser(user);
  expect(hidden()).toBe(true);
});

it.each([
  ["the same person", true, false],
  ["an unknown person, because the check failed", false, true],
])("after a sign-out elsewhere, with %s", async (_name, hydrateVerified, leaves) => {
  const { useAuthStore } = await load("navigate", 1000);
  useAuthStore.getState().setUser(user);
  useAuthStore.setState({ hydrate: async () => useAuthStore.setState({ hydrateVerified }) });
  await signOutElsewhere();
  expect(hidden()).toBe(leaves);
});

it("leaves when the first answer comes after a sign-out elsewhere", async () => {
  const { useAuthStore } = await load("navigate", 1000);
  // Neither the first check nor the one after the sign-out has an answer yet.
  useAuthStore.setState({ hydrate: async () => {} });
  await signOutElsewhere();
  expect(hidden()).toBe(false);
  useAuthStore.getState().syncRefreshedUser(other);
  expect(hidden()).toBe(true);
});

it.each(["beforeunload", "pagehide", "visibilitychange"])("stops the page's own %s work only when leaving", async (type) => {
  const { useAuthStore } = await load("navigate", 1000);
  const work = vi.fn();
  document.addEventListener(type, work);
  const send = () => document.dispatchEvent(new Event(type, { bubbles: true }));
  send();
  expect(work).toHaveBeenCalledTimes(1);
  useAuthStore.getState().setUser(user);
  useAuthStore.getState().syncRefreshedUser(other);
  send();
  expect(work).toHaveBeenCalledTimes(1);
  document.removeEventListener(type, work);
});
