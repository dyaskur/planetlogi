// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../i18n/init", () => ({
  detectInitialLocale: () => "en",
  setAppLocale: vi.fn(async () => {}),
}));

vi.mock("../../store/authStore", () => ({
  apiClient: {
    getBillingPlans: vi.fn(async () => ({ plans: [] })),
    getLeaderboard: vi.fn(async () => ({ entries: [], nextResetAt: "" })),
    getLeaderboardChallenges: vi.fn(async () => ({
      challenges: [
        {
          code: "HERO_OF_DAY",
          category: "OPEN",
          title: "Hero",
          description: "Daily math hero",
          metricLabel: "SP",
          icon: "🏆",
          active: true,
        },
      ],
    })),
    getLeaderboardBoard: vi.fn(async () => ({
      challenge: {
        code: "HERO_OF_DAY",
        category: "OPEN",
        title: "Hero",
        description: "Daily math hero",
        metricLabel: "SP",
        icon: "🏆",
        active: true,
      },
      scope: "NATIONAL",
      grade: 0,
      viewMode: "TOP50",
      totalPilots: 0,
      currentRank: 0,
      refreshedAt: "2026-12-30T00:00:00Z",
      entries: [],
      hallOfFame: [],
      nextRefreshSec: 300,
    })),
    getLiveFeed: vi.fn(async () => ({ items: [] })),
  },
  useAuthStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      user: null,
      hydrated: true,
      hydrationError: false,
      sessionExpired: false,
      logoutError: false,
      hydrate: vi.fn(async () => {}),
      setUser: vi.fn(),
      logout: vi.fn(async () => true),
      clearLogoutError: vi.fn(),
    };
    return selector ? selector(state) : state;
  },
  useAccountScope: () => "guest",
  currentSessionGeneration: () => 0,
  resolveApiUrl: (p: string) => p,
}));

import { createPublicRouter } from "./router";

describe("public portal router", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderAt(path: string, lng: "en" | "id" = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng,
      fallbackLng: "en",
      defaultNS: "common",
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createPublicRouter(createMemoryHistory({ initialEntries: [path] }));
    await router.load();
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <I18nextProvider i18n={i18n}>
            <RouterProvider router={router} />
          </I18nextProvider>
        </QueryClientProvider>
      );
    });
    return router;
  }

  it("renders landing page in EN and ID", async () => {
    await renderAt("/en/landing", "en");
    expect(container.querySelector("h1")?.textContent).toBeTruthy();

    await renderAt("/id/landing", "id");
    expect(container.querySelector("h1")?.textContent).toBeTruthy();
  });

  it("renders PortalChooserPage on /en/login, /id/portals, and ambiguous legacy routes", async () => {
    await renderAt("/en/login", "en");
    expect(container.textContent).toContain(resources.en.portals.portalChooser.title);
    expect(container.textContent).toContain(resources.en.portals.portalChooser.cards.student.title);
    expect(container.textContent).toContain(resources.en.portals.portalChooser.cards.parent.title);
    expect(container.textContent).toContain(resources.en.portals.portalChooser.cards.teacher.title);
    expect(container.textContent).toContain(resources.en.portals.portalChooser.cards.admin.title);

    await renderAt("/id/portals", "id");
    expect(container.textContent).toContain(resources.id.portals.portalChooser.title);

    await renderAt("/en/assignments", "en");
    expect(container.textContent).toContain(resources.en.portals.portalChooser.ambiguousNotice);
  });

  it("avoids broken cross-portal local links on shared public pages", async () => {
    await renderAt("/en/whats-new", "en");
    expect(container.querySelector('a[href^="/en/academy"]')).toBeNull();
    expect(container.querySelector('a[href^="/en/teacher"]')).toBeNull();

    await renderAt("/en/pricing", "en");
    expect(container.querySelector('a[href="/en/profile-settings/subscription"]')).toBeNull();

    await renderAt("/en/leaderboard", "en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(resources.en.social.leaderboard.emptyTitle);
    });
    expect(container.querySelector('a[href="/en/daily-orbit"]')).toBeNull();
  });
});
