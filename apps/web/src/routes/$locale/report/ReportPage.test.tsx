// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ReportPage } from "./ReportPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

it("shows a parent the selected child's numbers on screen, not only in the export", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [
      { studentId: "child-1", firstName: "Raka", grade: 3 },
      { studentId: "child-2", firstName: "Dina", grade: 1 },
    ],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  const prof = vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    skills: [],
  });
  const high = vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    tier9To10: [],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    unplayed: [],
  });

  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <ReportPage locale="en" /> }),
    history: createMemoryHistory(),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });

  const picker = () => container.querySelector<HTMLSelectElement>('option[value="child-2"]')?.closest("select");
  await vi.waitFor(() => expect(picker()).toBeTruthy());
  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", "child-1"));

  await act(async () => {
    const select = picker()!;
    select.value = "child-2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", "child-2"));
  await vi.waitFor(() => expect(high).toHaveBeenLastCalledWith("ALL", 0, "en", "child-2"));
  // Never queries the parent's own (empty) stats first.
  expect(prof).toHaveBeenCalledTimes(2);
});
