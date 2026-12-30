// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { useAuthStore } from "./authStore";
import { openedBeforeSignOut } from "./signOutMarker";

const KEY = "planetlogi:signed-out-at";
const user = { id: "u1", role: "STUDENT", displayName: "Bima" } as never;
const loadedBy = (type: string) =>
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("treats a page as left over only if it was opened before the last sign-out", () => {
  loadedBy("navigate");
  expect(openedBeforeSignOut()).toBe(false);
  useAuthStore.setState({ user });
  useAuthStore.setState({ user: null });
  expect(openedBeforeSignOut()).toBe(true);
  useAuthStore.setState({ user });
  expect(openedBeforeSignOut()).toBe(false);

  // Signed out in another tab, after this one was loaded.
  localStorage.setItem(KEY, String(Date.now() + 1000));
  expect(openedBeforeSignOut()).toBe(true);

  // Signed out earlier: a new visit is fine, a reload or Back is not.
  localStorage.setItem(KEY, String(performance.timeOrigin - 1000));
  expect(openedBeforeSignOut()).toBe(false);
  for (const type of ["reload", "back_forward"]) {
    loadedBy(type);
    expect(openedBeforeSignOut()).toBe(true);
  }
});
