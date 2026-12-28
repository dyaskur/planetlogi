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
import { AssignmentsPage } from "./AssignmentsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

async function renderPage(): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <AssignmentsPage locale="en" /> }),
    history: createMemoryHistory(),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

it("shows an empty state with Training and Daily Orbit next steps when there are no assignments", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 3 } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getAssignments").mockResolvedValue({
    assignments: [],
  } as Awaited<ReturnType<typeof apiClient.getAssignments>>);

  const container = await renderPage();

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.portals.assignments.emptyTitle)
  );
  expect(container.textContent).toContain(resources.en.portals.assignments.emptyBody);

  const trainingLink = container.querySelector<HTMLAnchorElement>('a[href="/en/training"]');
  const orbitLink = container.querySelector<HTMLAnchorElement>('a[href="/en/daily-orbit"]');
  expect(trainingLink?.textContent).toContain(resources.en.portals.assignments.emptyTrainingCta);
  expect(orbitLink?.textContent).toContain(resources.en.portals.assignments.emptyDailyOrbitCta);
  expect(trainingLink?.className).toContain("min-h-11");
  expect(orbitLink?.className).toContain("min-h-11");
});
