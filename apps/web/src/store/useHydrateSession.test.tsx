// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "./authStore";
import { useHydrateSession } from "./useHydrateSession";

function Probe() {
  useHydrateSession();
  return null;
}

afterEach(() => vi.restoreAllMocks());

it("recovers when the connection returns before the first check has failed", async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const user = { id: "s1", role: "STUDENT", displayName: "Bima" } as never;
  let failFirst: (e: Error) => void = () => {};
  const me = vi
    .spyOn(apiClient, "me")
    .mockImplementationOnce(() => new Promise((_, reject) => (failFirst = reject)))
    .mockResolvedValue({ user });
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));

  await act(async () => void window.dispatchEvent(new Event("online")));
  await act(async () => failFirst(new TypeError("Failed to fetch")));
  expect(useAuthStore.getState()).toMatchObject({ user, hydrated: true, hydrationError: false });

  await act(async () => void window.dispatchEvent(new Event("online")));
  expect(me).toHaveBeenCalledTimes(2);
  await act(async () => root.unmount());
});

it("recovers when the connection returns before the first refresh has failed", async () => {
  useAuthStore.setState({ user: null, hydrated: false, hydrationError: false });
  const user = { id: "s1", role: "STUDENT", displayName: "Bima" };
  let failRefresh: (e: Error) => void = () => {};
  let refreshes = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    if (!url.endsWith("/auth/refresh")) return new Response("{}", { status: 401 });
    refreshes += 1;
    if (refreshes === 1) return new Promise((_, reject) => (failRefresh = reject));
    return Response.json({ user });
  });
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  await vi.waitFor(() => expect(refreshes).toBe(1));

  await act(async () => void window.dispatchEvent(new Event("online")));
  await act(async () => failRefresh(new TypeError("Failed to fetch")));
  await vi.waitFor(() =>
    expect(useAuthStore.getState()).toMatchObject({ user, hydrated: true, hydrationError: false })
  );
  expect(refreshes).toBe(2);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
