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
    search,
    children,
    className,
    "aria-label": ariaLabel,
    "aria-current": ariaCurrent,
    title,
    onClick,
  }: {
    to: string;
    params?: { locale?: string; _splat?: string };
    search?: Record<string, string>;
    children: ReactNode;
    className?: string;
    "aria-label"?: string;
    "aria-current"?: "page" | undefined;
    title?: string;
    onClick?: () => void;
  }) => {
    const href = to
      .replace("$locale", params?.locale ?? "en")
      .replace("$", params?._splat ?? "")
      .concat(search ? `?${new URLSearchParams(search)}` : "");
    return (
      <a
        href={href}
        className={className}
        aria-label={ariaLabel}
        aria-current={ariaCurrent}
        title={title}
        onClick={(e) => {
          e.preventDefault();
          onClick?.();
        }}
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
    vi.clearAllMocks();
    vi.stubEnv("VITE_ADMIN_URL", "");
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
    vi.unstubAllEnvs();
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

  describe("bell", () => {
    const text = resources.id.social.shell;
    const gift = { id: "gift:2026-12-28", type: "BONUS_GIFT", read: false, rewardAc: 2 };
    const duel = { id: "duel:reply-1", type: "DUEL_INCOMING", read: false, pilotName: "N. K." };

    async function openBell(items: unknown[], locale: Locale = "id") {
      mocks.authState.user = { id: "pilot-a", role: "STUDENT", displayName: "Raka" };
      mocks.authState.hydrated = true;
      mocks.apiClient.getNotifications.mockResolvedValue({ items });
      mocks.apiClient.markNotificationsRead.mockResolvedValue({ ok: true });
      mocks.apiClient.getBonusGift.mockResolvedValue({ claimed: false, rewardAc: 2 });
      await renderShell(locale);
      await act(async () => bell().click());
    }
    const bell = () =>
      container.querySelector<HTMLButtonElement>(
        `button[aria-label="${resources.id.common.nav.notifications}"], button[aria-label="${resources.en.common.nav.notifications}"]`
      )!;
    const message = (label: string) =>
      Array.from(container.querySelectorAll<HTMLElement>("li a, li button")).find((el) =>
        el.textContent?.includes(label)
      );

    it("shows no number and no made-up message when nothing is new", async () => {
      await openBell([]);
      expect(bell().textContent).toBe("");
      expect(container.textContent).toContain(resources.id.common.nav.noNotifications);
      expect(container.querySelector("li")).toBeNull();
    });

    it("links every message to its page, in the active language", async () => {
      await openBell([
        duel,
        { id: "assignment:1", type: "ASSIGNMENT_NEW", read: false, assignment: "Bangun Datar" },
        { id: "meteor:2026-12-27", type: "SUNDAY_METEOR", read: true },
        { id: "weekly-goal:2026-12-28", type: "WEEKLY_GOAL_REACHED", read: true },
      ]);
      expect(bell().textContent).toBe("2");
      expect(message("N. K. menantangmu!")?.getAttribute("href")).toBe("/id/star-duels?tab=incoming");
      expect(message("Bangun Datar")?.getAttribute("href")).toBe("/id/assignments");
      expect(message(text.notifications.SUNDAY_METEOR.title)?.getAttribute("href")).toBe("/id/events");
      expect(message(text.notifications.WEEKLY_GOAL_REACHED.title)?.getAttribute("href")).toBe(
        "/id/dashboard"
      );

      await renderShell("en");
      expect(message("N. K. challenged you!")).toBeTruthy();
      expect(container.textContent).not.toContain("menantangmu");
    });

    it("marks only the pressed message as read and closes the panel", async () => {
      await openBell([duel, gift]);
      await act(async () => message("N. K.")!.click());
      await vi.waitFor(() =>
        expect(mocks.apiClient.markNotificationsRead).toHaveBeenCalledExactlyOnceWith([duel.id])
      );
      expect(bell().getAttribute("aria-expanded")).toBe("false");
    });

    it("shows a message as unread again when marking it failed", async () => {
      await openBell([duel]);
      mocks.apiClient.markNotificationsRead.mockRejectedValue(new Error("offline"));
      mocks.apiClient.getNotifications.mockRejectedValue(new Error("offline"));
      await act(async () => message("N. K.")!.click());
      await vi.waitFor(() => expect(bell().textContent).toBe("1"));
    });

    it("opens the gift from its message", async () => {
      await openBell([gift]);
      await act(async () => message(text.notifications.BONUS_GIFT.title)!.click());
      expect(container.querySelector('[role="dialog"]')?.textContent).toContain(text.bonusGiftTitle);
    });

    it("marks everything shown as read at once", async () => {
      await openBell([duel, gift, { id: "meteor:1", type: "SUNDAY_METEOR", read: true }]);
      const all = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === text.markAllRead
      )!;
      await act(async () => all.click());
      await vi.waitFor(() =>
        expect(mocks.apiClient.markNotificationsRead).toHaveBeenCalledExactlyOnceWith([duel.id, gift.id])
      );
    });

    it("ignores the fixed messages of an older API", async () => {
      await openBell([{ id: "notif-1", title: "Tantangan!", body: "Maya K.", category: "DUEL", read: false }]);
      expect(bell().textContent).toBe("");
      expect(container.textContent).not.toContain("Maya K.");
    });

    it("says so when the list cannot be loaded", async () => {
      mocks.authState.user = { id: "pilot-a", role: "STUDENT", displayName: "Raka" };
      mocks.authState.hydrated = true;
      mocks.apiClient.getNotifications.mockRejectedValue(new Error("offline"));
      await renderShell("id");
      await act(async () => bell().click());
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(text.notificationsError);
      expect(container.textContent).not.toContain(resources.id.common.nav.noNotifications);
    });

    it("never shows the messages of the previous account", async () => {
      await openBell([duel]);
      expect(bell().textContent).toBe("1");
      mocks.authState.user = { id: "pilot-b", role: "STUDENT", displayName: "Sari" };
      mocks.apiClient.getNotifications.mockReturnValue(new Promise(() => {}));
      await renderShell("id");
      expect(bell().textContent).toBe("");
      expect(container.textContent).not.toContain("N. K.");
    });
  });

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

  it.each(["ADMIN", "CONTENT_EDITOR"])(
    "links %s to the standalone admin portal in both locales while preserving ADMIN teacher access",
    async (role) => {
      for (const locale of ["en", "id"] as const) {
        mocks.authState.user = { id: `${role.toLowerCase()}-1`, role, displayName: "Staff" };
        mocks.authState.hydrated = true;
        await renderShell(locale);
        const button = container.querySelector<HTMLButtonElement>(
          `button[aria-label="${resources[locale].common.nav.accountMenu}"]`
        )!;
        await act(async () => button.click());
        expect(
          container.querySelector(`[data-menu="account"] a[href="http://127.0.0.1:5174/${locale}"]`)
        ).not.toBeNull();
        expect(
          Boolean(container.querySelector(`[data-menu="account"] a[href="/${locale}/teacher"]`))
        ).toBe(role === "ADMIN");
        await act(async () => button.click());
      }
    }
  );

  it("links the additional student activities from the launcher", async () => {
    await renderShell("en");
    await act(async () => container.querySelector<HTMLButtonElement>('[data-menu="launcher"] button')!.click());
    for (const path of ["super-nova", "star-crew", "showcase"]) {
      expect(container.querySelector(`[data-menu="launcher"] a[href="/en/${path}"]`)).not.toBeNull();
    }
  });

});
