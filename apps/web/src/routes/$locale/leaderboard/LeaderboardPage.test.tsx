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
import type { LeaderboardBoard, LeaderboardEntry } from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";
import { LeaderboardPage } from "./LeaderboardPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const CHALLENGE = {
  code: "HERO_OF_DAY",
  category: "OPEN" as const,
  title: "Hero of the Day",
  description: "Daily math hero",
  metricLabel: "SP",
  icon: "🏆",
  active: true,
};

async function renderPage(): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <LeaderboardPage locale="en" /> }),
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

it("invites the first pilot instead of showing an empty table", async () => {
  vi.spyOn(apiClient, "getLeaderboardChallenges").mockResolvedValue({
    challenges: [CHALLENGE],
  });
  const board = {
    challenge: CHALLENGE,
    scope: "NATIONAL",
    grade: 0,
    viewMode: "TOP50",
    totalPilots: 0,
    currentRank: 0,
    refreshedAt: "2026-12-28T00:00:00Z",
    nextRefreshSec: 300,
    entries: [] as LeaderboardEntry[],
    hallOfFame: [],
  } as LeaderboardBoard;
  vi.spyOn(apiClient, "getLeaderboardBoard").mockResolvedValue(board);

  const container = await renderPage();

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.social.leaderboard.emptyTitle)
  );
  expect(container.querySelector("table")).toBeNull();
  const cta = container.querySelector<HTMLAnchorElement>('a[href="/en/daily-orbit"]');
  expect(cta?.textContent).toContain(resources.en.social.leaderboard.emptyCta);
  expect(cta?.className).toContain("min-h-11");
});
