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
