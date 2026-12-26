// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpaceAcademyPage } from "./SpaceAcademyPage";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getAcademyTopics: vi.fn(),
    getAcademyLesson: vi.fn(),
    getCurricula: vi.fn(),
    getSkills: vi.fn(),
    saveAcademyDraft: vi.fn(),
    checkAcademyAnswer: vi.fn(),
    toggleAcademySelfCheck: vi.fn(),
    retryAcademyScroll: vi.fn(),
  },
  navigate: vi.fn(),
  openLoginModal: vi.fn(),
  authState: {
    user: null as { id: string; role: string; displayName: string; grade: number } | null,
    openLoginModal: () => {},
  },
}));

mocks.authState.openLoginModal = mocks.openLoginModal;

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    search,
    children,
    className,
  }: {
    to: string;
    params?: { locale?: string; _splat?: string };
    search?: Record<string, string | undefined>;
    children: ReactNode;
    className?: string;
  }) => {
    const base = to
      .replace("$locale", params?.locale ?? "en")
      .replace("$", params?._splat ?? "");
    const qs = search
      ? new URLSearchParams(
          Object.entries(search).filter((e): e is [string, string] => Boolean(e[1]))
        ).toString()
      : "";
    const href = qs ? `${base}?${qs}` : base;
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  },
  useNavigate: () => mocks.navigate,
  useSearch: () => Object.fromEntries(new URLSearchParams(window.location.search).entries()),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  currentSessionGeneration: () => 1,
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["academy", "common"],
    defaultNS: "academy",
  });
  return i18n;
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe("SpaceAcademyPage auth UX", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 } },
    });
    mocks.authState.user = null;
    mocks.openLoginModal.mockClear();
    mocks.navigate.mockReset();
    mocks.apiClient.getAcademyTopics.mockReset();
    mocks.apiClient.getAcademyLesson.mockReset();
    mocks.apiClient.getCurricula.mockReset();
    mocks.apiClient.getSkills.mockReset();
    window.history.replaceState({}, "", "/");
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    window.history.replaceState({}, "", "/");
  });

  async function renderPage(locale: Locale) {
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <SpaceAcademyPage locale={locale} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
  }

  for (const locale of ["en", "id"] as const) {
    it(`shows sign-in prompt link and avoids retry storm on guest 401 (${locale})`, async () => {
      mocks.apiClient.getAcademyTopics.mockRejectedValue(new ApiError(401, "authentication required"));

      await renderPage(locale);

      const expectedMsg = resources[locale].academy.signInRequired;
      const unexpectedMsg = resources[locale].academy.loadError;
      const signInLabel = resources[locale].academy.signInAction;

      const alert = container.querySelector('[role="alert"]');
      expect(alert?.textContent).toBe(expectedMsg);
      expect(container.textContent).not.toContain(unexpectedMsg);

      const signInLink = container.querySelector(`a[href="/${locale}/login"]`);
      expect(signInLink?.textContent).toBe(signInLabel);
      expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledTimes(1);
      expect(mocks.openLoginModal).not.toHaveBeenCalled();
    });
  }

  it("keeps login link instead of modal when user is null even if sessionExpired is true", async () => {
    mocks.authState.user = null;
    mocks.apiClient.getAcademyTopics.mockRejectedValue(
      new ApiError(401, "authentication required", undefined, true)
    );

    await renderPage("en");

    expect(container.querySelector('a[href="/en/login"]')?.textContent).toBe("Sign In");
    expect(container.querySelector("button")?.textContent).not.toBe("Sign In");
    expect(mocks.openLoginModal).not.toHaveBeenCalled();
  });

  it("opens login modal when an authenticated user hits sessionExpired 401", async () => {
    mocks.authState.user = { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 1 };
    mocks.apiClient.getAcademyTopics.mockRejectedValue(
      new ApiError(401, "authentication required", undefined, true)
    );

    await renderPage("en");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(resources.en.academy.signInRequired);
    expect(container.querySelector('a[href="/en/login"]')).toBeNull();

    const signInBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "Sign In"
    );
    expect(signInBtn).toBeDefined();
    await act(async () => {
      signInBtn!.click();
    });
    expect(mocks.openLoginModal).toHaveBeenCalledTimes(1);
  });

  it("shows connection loadError and retry button on non-auth 503 error", async () => {
    mocks.apiClient.getAcademyTopics.mockRejectedValue(new ApiError(503, "unavailable"));

    await renderPage("id");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(resources.id.academy.loadError);
    const retryBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === resources.id.common.common.retry
    );
    expect(retryBtn).toBeDefined();
    expect(container.querySelector('a[href="/id/login"]')).toBeNull();
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledTimes(2);
  });

  it("shows sign-in prompt and back button on unauthenticated deep-linked lesson 401", async () => {
    window.history.replaceState({}, "", "/id/academy?lesson=G1-L1");
    mocks.apiClient.getAcademyTopics.mockRejectedValue(new ApiError(401, "authentication required"));
    mocks.apiClient.getAcademyLesson.mockRejectedValue(new ApiError(401, "authentication required"));

    await renderPage("id");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(resources.id.academy.signInRequired);
    expect(container.querySelector('a[href="/id/login"]')?.textContent).toBe(
      resources.id.academy.signInAction
    );
    const backBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === resources.id.academy.backToTopics
    );
    expect(backBtn).toBeDefined();
    expect(mocks.apiClient.getAcademyLesson).toHaveBeenCalledTimes(1);
  });
});
