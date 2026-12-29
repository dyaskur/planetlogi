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

async function renderPage(locale: "en" | "id" = "en"): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <LeaderboardPage locale={locale} /> }),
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
  expect(container.textContent).not.toContain(resources.en.social.leaderboard.hallOfFame);
  expect(container.textContent).not.toContain(resources.en.social.leaderboard.seasonalSection);
  const cta = container.querySelector<HTMLAnchorElement>('a[href="/en/daily-orbit"]');
  expect(cta?.textContent).toContain(resources.en.social.leaderboard.emptyCta);
  expect(cta?.className).toContain("min-h-11");
});

const OPEN_BOARD = {
  challenge: CHALLENGE,
  scope: "NATIONAL",
  grade: 0,
  viewMode: "TOP50",
  totalPilots: 1,
  currentRank: 0,
  refreshedAt: "2026-12-28T00:00:00Z",
  nextRefreshSec: 300,
  entries: [
    { rank: 1, studentId: "stu-9", maskedName: "Nova***", grade: 3, score: 42, buddyColor: "#22D3EE" },
  ],
  hallOfFame: [],
} as unknown as LeaderboardBoard;

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (el) => el.textContent?.trim() === label
  );
  expect(button, `button "${label}"`).toBeDefined();
  return button!;
}

it("keeps the controls on screen while another scope loads", async () => {
  const copy = resources.en.social.leaderboard;
  vi.spyOn(apiClient, "getLeaderboardChallenges").mockResolvedValue({ challenges: [CHALLENGE] });
  let finishClassBoard: (board: LeaderboardBoard) => void = () => {};
  vi.spyOn(apiClient, "getLeaderboardBoard").mockImplementation((_code, opts) =>
    opts.scope === "CLASS"
      ? new Promise<LeaderboardBoard>((resolve) => {
          finishClassBoard = resolve;
        })
      : Promise.resolve(OPEN_BOARD)
  );

  const container = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain("Nova***"));

  await act(async () => findButton(container, copy.scopes.CLASS).click());

  expect(container.textContent).toContain(copy.loading);
  expect(container.textContent).toContain(CHALLENGE.title);
  findButton(container, copy.scopes.NATIONAL);
  expect(container.querySelector("select")).toBeNull();
  // The previous board must not pass for the one still loading.
  expect(container.textContent).not.toContain("Nova***");

  await act(async () => finishClassBoard(OPEN_BOARD));
  await vi.waitFor(() => expect(container.textContent).toContain("Nova***"));
});

it("lets the student leave a board that failed to load", async () => {
  const copy = resources.en.social.leaderboard;
  vi.spyOn(apiClient, "getLeaderboardChallenges").mockResolvedValue({ challenges: [CHALLENGE] });
  vi.spyOn(apiClient, "getLeaderboardBoard").mockImplementation((_code, opts) =>
    opts.scope === "CLASS" ? Promise.reject(new Error("503")) : Promise.resolve(OPEN_BOARD)
  );

  const container = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain("Nova***"));

  await act(async () => findButton(container, copy.scopes.CLASS).click());
  await vi.waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(copy.loadError)
  );
  findButton(container, copy.retry);

  await act(async () => findButton(container, copy.scopes.NATIONAL).click());
  await vi.waitFor(() => expect(container.textContent).toContain("Nova***"));
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

for (const locale of ["en", "id"] as const) {
  it(`shows the right empty guidance for every board in ${locale}`, async () => {
    const copy = resources[locale].social.leaderboard;
    const challenges = Object.keys(copy.emptyBoards).map((code) => ({ ...CHALLENGE, code, title: code, icon: "" }));
    vi.spyOn(apiClient, "getLeaderboardChallenges").mockResolvedValue({ challenges });
    vi.spyOn(apiClient, "getLeaderboardBoard").mockImplementation((code) => Promise.resolve({
      ...OPEN_BOARD, challenge: challenges.find((c) => c.code === code)!, entries: [], totalPilots: 0,
    }));
    const container = await renderPage(locale);
    for (const challenge of challenges) {
      await vi.waitFor(() => expect(container.textContent).toContain(challenge.title));
      await act(async () => findButton(container, challenge.title).click());
      await vi.waitFor(() => expect(container.textContent).toContain(copy.emptyBoards[challenge.code as keyof typeof copy.emptyBoards]));
    }
    expect(container.textContent).not.toContain(copy.hallOfFame);
  });
}

it("uses neutral guidance for an unknown board", async () => {
  const challenge = { ...CHALLENGE, code: "FUTURE_BOARD" };
  vi.spyOn(apiClient, "getLeaderboardChallenges").mockResolvedValue({ challenges: [challenge] });
  vi.spyOn(apiClient, "getLeaderboardBoard").mockResolvedValue({ ...OPEN_BOARD, challenge, entries: [], totalPilots: 0 });
  const container = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain(resources.en.social.leaderboard.emptyUnknownBody));
  expect(container.textContent).not.toContain("leaderboard.emptyBoards.FUTURE_BOARD");
  expect(container.querySelector('a[href="/en/daily-orbit"]')).toBeNull();
});
