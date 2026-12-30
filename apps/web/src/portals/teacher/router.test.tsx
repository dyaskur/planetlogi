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
    getTeacherClasses: vi.fn(async () => ({ classes: [] })),
    getTeacherClassHeatmap: vi.fn(async () => ({ cells: [], assignments: [] })),
  },
  useAuthStore: (selector?: (s: Record<string, unknown>) => unknown) => {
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
  useAccountScope: () => authMock.user?.id ?? "guest",
  currentSessionGeneration: () => 0,
  resolveApiUrl: (p: string) => p,
}));

import { createTeacherRouter } from "./router";

describe("teacher portal router", () => {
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
    const router = createTeacherRouter(createMemoryHistory({ initialEntries: [path] }));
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

  it("renders teacher login badge without register link", async () => {
    await renderAt("/en/login", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.teacherBadge);
    expect(container.textContent).toContain(resources.en.portals.portalShell.teacherOnboardingNote);
    expect(container.querySelector('a[href="/en/register"]')).toBeNull();
  });

  it("allows ADMIN into teacher portal, blocks STUDENT, and unmounts on expiry", async () => {
    authMock.user = { id: "adm-1", role: "ADMIN", displayName: "Admin", preferredLocale: "en" };
    await renderAt("/en/teacher", "en");
    expect(container.textContent).toContain(resources.en["teacher-admin"].teacher.title);

    authMock.user = { id: "stu-1", role: "STUDENT", displayName: "Kid", preferredLocale: "id" };
    await renderAt("/id/teacher", "id");
    expect(container.textContent).toContain(resources.id.portals.portalShell.wrongPortalTitle);

    authMock.user = { id: "tch-1", role: "TEACHER", displayName: "Teacher", preferredLocale: "en" };
    authMock.sessionExpired = true;
    await renderAt("/en/teacher", "en");
    expect(container.textContent).toContain(resources.en.portals.portalShell.sessionExpiredTitle);
    expect(container.textContent).not.toContain(resources.en["teacher-admin"].teacher.title);
  });

  it("does not render broken local /en/landing link on forgot-password page", async () => {
    await renderAt("/en/forgot-password", "en");
    expect(container.querySelector('a[href="/en/landing"]')).toBeNull();
  });

  it("recovers expired class print views, surfaces logout failure, and adapts changelog links", async () => {
    authMock.user = { id: "tch-1", role: "TEACHER", displayName: "Teacher", preferredLocale: "en" };
    authMock.sessionExpired = true;
    await renderAt("/en/teacher/classes/c1/report/print", "en");
    expect(container.querySelector('a[href="/en/login"]')).toBeTruthy();

    authMock.sessionExpired = false;
    authMock.logoutError = true;
    await renderAt("/en/teacher", "en");
    expect(container.textContent).toContain(resources.en.auth.errorLogoutFailed);

    authMock.logoutError = false;
    await renderAt("/en/whats-new", "en");
    expect(container.querySelector('a[href^="/en/academy"]')).toBeNull();
  });
});
