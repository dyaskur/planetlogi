// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; displayName: string; preferredLocale: "en" | "id"; grade?: number },
  sessionExpired: false,
  logout: vi.fn(async () => true),
}));

vi.mock("../../i18n/init", () => ({
  detectInitialLocale: () => "en",
  setAppLocale: vi.fn(async () => {}),
}));

vi.mock("../../store/signOutMarker", () => ({
  followUser: () => {},
  openedBeforeSignOut: () => false,
  recordSignOut: () => {},
  startVisit: () => {},
}));

vi.mock("../../store/authStore", () => ({
  apiClient: {
    getLiveFeed: vi.fn(async () => ({ items: [] })),
    getBillingPlans: vi.fn(async () => ({ plans: [] })),
    getNotifications: vi.fn(async () => ({ items: [] })),
    getBonusGift: vi.fn(async () => ({ available: false, rewardAc: 0 })),
    getDashboard: vi.fn(async () => null),
    getDailyOrbitStatus: vi.fn(async () => null),
    getStreakStatus: vi.fn(async () => null),
  },
  useAuthStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      user: authMock.user,
      hydrated: true,
      hydrationError: false,
      sessionExpired: authMock.sessionExpired,
      logoutError: false,
      hydrate: vi.fn(async () => {}),
      setUser: vi.fn(),
      logout: authMock.logout,
      clearLogoutError: vi.fn(),
    };
    return selector ? selector(state) : state;
  },
  useAccountScope: () => authMock.user?.id ?? "guest",
  currentSessionGeneration: () => 0,
  resolveApiUrl: (p: string) => p,
}));

import { createStudentRouter } from "./router";

describe("student portal router", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    authMock.user = null;
    authMock.sessionExpired = false;
    authMock.logout.mockClear();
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
    const router = createStudentRouter(createMemoryHistory({ initialEntries: [path] }));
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
  }

  it("renders student login badge without local register link", async () => {
    await renderAt("/en/login", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.studentBadge);
    expect(container.querySelector('a[href="/en/register"]')).toBeNull();
  });

  it("asks a signed-out visitor to sign in before the leaderboard", async () => {
    await renderAt("/en/leaderboard", "en");
    await vi.waitFor(() => expect(container.querySelector("#loginId")).not.toBeNull());
  });

  it("blocks parent accounts on student routes with sign-out control", async () => {
    authMock.user = { id: "par-1", role: "PARENT", displayName: "Parent", preferredLocale: "id" };
    await renderAt("/id/leaderboard", "id");
    expect(container.textContent).toContain(resources.id.portals.portalShell.wrongPortalTitle);
    await renderAt("/id/dashboard", "id");
    expect(container.textContent).toContain(resources.id.portals.portalShell.wrongPortalTitle);
    const btn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.id.portals.portalShell.switchAccount)
    );
    expect(btn).toBeTruthy();
  });

  it("blocks parent accounts on student print routes via PortalRoleGate", async () => {
    authMock.user = { id: "par-1", role: "PARENT", displayName: "Parent", preferredLocale: "en" };
    await renderAt("/en/report/print", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.wrongPortalTitle);

    await renderAt("/en/astro-quiz/print/PAPER-1", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.wrongPortalTitle);
  });

  it("avoids broken cross-portal local links on student shared pages", async () => {
    await renderAt("/en/pricing", "en");
    expect(container.querySelector('a[href="/en/profile-settings/subscription"]')).toBeNull();

    await renderAt("/en/whats-new", "en");
    expect(container.querySelector('a[href^="/en/teacher"]')).toBeNull();
  });
});
