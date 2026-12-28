// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TopNavShell } from "./TopNavShell";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getNotifications: vi.fn(),
    markNotificationsRead: vi.fn(),
    getBonusGift: vi.fn(),
    claimBonusGift: vi.fn(),
    login: vi.fn(),
  },
  navigate: vi.fn(),
  authState: {
    user: null as {
      id: string;
      role: string;
      displayName: string;
      currentStreak?: number;
    } | null,
    hydrated: false,
    hydrationError: false,
    sessionExpired: false,
    logoutError: false,
    clearLogoutError: vi.fn(),
    setUser: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
    className,
    "aria-label": ariaLabel,
    "aria-current": ariaCurrent,
    title,
    onClick,
  }: {
    to: string;
    params?: { locale?: string; _splat?: string };
    children: ReactNode;
    className?: string;
    "aria-label"?: string;
    "aria-current"?: "page" | undefined;
    title?: string;
    onClick?: () => void;
  }) => {
    const href = to
      .replace("$locale", params?.locale ?? "en")
      .replace("$", params?._splat ?? "");
    return (
      <a
        href={href}
        className={className}
        aria-label={ariaLabel}
        aria-current={ariaCurrent}
        title={title}
        onClick={onClick}
      >
        {children}
      </a>
    );
  },
  useNavigate: () => mocks.navigate,
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname: "/en/academy" } }),
}));

vi.mock("../../i18n/init", () => ({
  setAppLocale: vi.fn(),
}));

vi.mock("../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["common", "social", "auth"],
    defaultNS: "common",
  });
  return i18n;
}

describe("TopNavShell guest vs authenticated header", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mocks.authState.user = null;
    mocks.authState.hydrated = false;
    mocks.authState.hydrationError = false;
    mocks.authState.sessionExpired = false;
    mocks.authState.logoutError = false;
    mocks.apiClient.getNotifications.mockResolvedValue({ items: [] });
    mocks.apiClient.getBonusGift.mockResolvedValue({ claimed: true, rewardAc: 2 });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function renderShell(locale: Locale) {
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <TopNavShell locale={locale}>
              <div>Content</div>
            </TopNavShell>
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
  }

  for (const locale of ["en", "id"] as const) {
    it(`renders Sign In link without account menu or P avatar for hydrated guest (${locale})`, async () => {
      mocks.authState.user = null;
      mocks.authState.hydrated = true;

      await renderShell(locale);

      const header = container.querySelector("header")!;
      const signInLink = header.querySelector(`a[href="/${locale}/login"]`);
      expect(signInLink?.textContent).toBe(resources[locale].common.nav.signIn);
      expect(
        header.querySelector(`button[aria-label="${resources[locale].common.nav.accountMenu}"]`)
      ).toBeNull();
      expect(header.textContent).not.toContain(resources[locale].common.nav.logout);
      const avatarSpan = Array.from(header.querySelectorAll("button span")).find(
        (el) => el.textContent === "P"
      );
      expect(avatarSpan).toBeUndefined();
    });
  }

  it("renders neither Sign In link nor Account menu while auth hydration is pending", async () => {
    mocks.authState.user = null;
    mocks.authState.hydrated = false;
    mocks.authState.hydrationError = false;

    await renderShell("en");

    const header = container.querySelector("header")!;
    expect(header.querySelector('a[href="/en/login"]')).toBeNull();
    expect(header.querySelector('button[aria-label="Account menu"]')).toBeNull();
  });

  it("renders Sign In link when hydration failed with network error", async () => {
    mocks.authState.user = null;
    mocks.authState.hydrated = false;
    mocks.authState.hydrationError = true;

    await renderShell("id");

    const header = container.querySelector("header")!;
    expect(header.querySelector('a[href="/id/login"]')?.textContent).toBe("Masuk");
    expect(header.querySelector('button[aria-label="Menu akun"]')).toBeNull();
  });

  it("renders account menu with user initial for signed-in student", async () => {
    mocks.authState.user = {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Raka",
      currentStreak: 5,
    };
    mocks.authState.hydrated = true;

    await renderShell("en");

    const header = container.querySelector("header")!;
    expect(header.querySelector('a[href="/en/login"]')).toBeNull();
    const accountBtn = header.querySelector('button[aria-label="Account menu"]');
    expect(accountBtn).not.toBeNull();
    expect(accountBtn?.textContent).toContain("R");
  });
  it.each(["STUDENT", "PARENT"])("shows role-appropriate account links for %s", async (role) => {
    mocks.authState.user = { id: "user", role, displayName: "Star" };
    mocks.authState.hydrated = true;
    await renderShell("en");
    const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${resources.en.common.nav.accountMenu}"]`)!;
    await act(async () => button.click());
    expect(container.querySelector('[data-menu="account"] a[href="/en/profile-settings"]')).not.toBeNull();
    expect(Boolean(container.querySelector('[data-menu="account"] a[href="/en/profile-settings/subscription"]'))).toBe(role === "PARENT");
    expect(Boolean(container.querySelector('[data-menu="account"] a[href="/en/showcase"]'))).toBe(role === "STUDENT");
  });

  it.each(["account", "launcher", "notif", "overflow"])("dismisses %s only on outside pointerdown", async (menu) => {
    mocks.authState.user = { id: "student", role: "STUDENT", displayName: "Star" };
    mocks.authState.hydrated = true;
    await renderShell("en");
    const wrapper = container.querySelector<HTMLElement>(`[data-menu="${menu}"]`)!;
    const button = wrapper.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    await act(async () => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await act(async () => wrapper.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await act(async () => container.querySelector("main")!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("links the additional student activities from the launcher", async () => {
    await renderShell("en");
    await act(async () => container.querySelector<HTMLButtonElement>('[data-menu="launcher"] button')!.click());
    for (const path of ["super-nova", "star-crew", "showcase"]) {
      expect(container.querySelector(`[data-menu="launcher"] a[href="/en/${path}"]`)).not.toBeNull();
    }
  });

});
