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
  user: null as null | { id: string; role: string; displayName: string; preferredLocale: "en" | "id" },
  sessionExpired: false,
  logoutError: false,
  logout: vi.fn(async () => true),
  clearLogoutError: vi.fn(),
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
    getAssignments: vi.fn(async () => ({ assignments: [] })),
    getProfileChildren: vi.fn(async () => ({ children: [] })),
    getParentOverview: vi.fn(async () => null),
    getParentSkillInsights: vi.fn(async () => null),
    getParentDigestSettings: vi.fn(async () => null),
  },
  useAuthStore: Object.assign(
    (selector?: (s: Record<string, unknown>) => unknown) => {
      const state = {
        user: authMock.user,
        hydrated: true,
        hydrationError: false,
        sessionExpired: authMock.sessionExpired,
        logoutError: authMock.logoutError,
        hydrate: vi.fn(async () => {}),
        setUser: vi.fn(),
        logout: authMock.logout,
        clearLogoutError: authMock.clearLogoutError,
      };
      return selector ? selector(state) : state;
    },
    {
      getState: () => ({
        user: authMock.user,
        hydrated: true,
        hydrationError: false,
        sessionExpired: authMock.sessionExpired,
        logoutError: authMock.logoutError,
        hydrate: vi.fn(async () => {}),
        setUser: vi.fn(),
        logout: authMock.logout,
        clearLogoutError: authMock.clearLogoutError,
      }),
      setState: vi.fn(),
    }
  ),
  useAccountScope: () => authMock.user?.id ?? "guest",
  currentSessionGeneration: () => 0,
  resolveApiUrl: (p: string) => p,
}));

import { createParentRouter } from "./router";

describe("parent portal router", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    authMock.user = null;
    authMock.sessionExpired = false;
    authMock.logoutError = false;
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
    const router = createParentRouter(createMemoryHistory({ initialEntries: [path] }));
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

  it("renders parent login badge and keeps local register link", async () => {
    await renderAt("/en/login", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.parentBadge);
    expect(container.querySelector('a[href="/en/register"]')).toBeTruthy();
  });

  it("blocks student accounts with sign-out control and unmounts private view on expiry", async () => {
    authMock.user = { id: "stu-1", role: "STUDENT", displayName: "Kid", preferredLocale: "en" };
    await renderAt("/en/parent", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.wrongPortalTitle);

    authMock.user = { id: "par-1", role: "PARENT", displayName: "Parent", preferredLocale: "id" };
    authMock.sessionExpired = true;
    await renderAt("/id/parent", "id");
    expect(container.textContent).toContain(resources.id.portals.portalShell.sessionExpiredTitle);
    expect(container.textContent).not.toContain(resources.id.portals.parentPortal.subtitle);
  });

  it("does not render broken local /en/landing link on register page", async () => {
    await renderAt("/en/register", "en");
    expect(container.querySelector('a[href="/en/landing"]')).toBeNull();
  });

  it("recovers expired print views, surfaces logout failure, and adapts parent shared-page links", async () => {
    authMock.user = { id: "par-1", role: "PARENT", displayName: "Parent", preferredLocale: "id" };
    authMock.sessionExpired = true;
    await renderAt("/id/report/print", "id");
    expect(container.querySelector('a[href="/id/login"]')).toBeTruthy();

    authMock.sessionExpired = false;
    authMock.logoutError = true;
    await renderAt("/en/parent", "en");
    expect(container.textContent).toContain(resources.en.auth.errorLogoutFailed);

    authMock.logoutError = false;
    await renderAt("/en/assignments", "en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(resources.en.portals.assignments.emptyTitle);
    });
    expect(container.querySelector('a[href="/en/training"]')).toBeNull();
    expect(container.querySelector('a[href="/en/daily-orbit"]')).toBeNull();

    await renderAt("/en/whats-new", "en");
    expect(container.querySelector('a[href^="/en/academy"]')).toBeNull();
    expect(container.querySelector('a[href^="/en/teacher"]')).toBeNull();
  });

  it("renders digest deep link /en/parent/assignments/new with builder open and lock screen when server-locked", async () => {
    authMock.user = {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent",
      preferredLocale: "en",
      sessionLocked: false,
    } as typeof authMock.user;
    await renderAt("/en/parent/assignments/new?skill=frac-compare", "en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(resources.en.portals.assignments.builderTitle);
    });

    authMock.user = {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent",
      preferredLocale: "en",
      sessionLocked: true,
    } as typeof authMock.user;
    await renderAt("/en/parent", "en");
    expect(container.textContent).toContain(resources.en.portals.parentLock.title);
    expect(container.textContent).not.toContain(resources.en.portals.parentPortal.subtitle);
  });
});
