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
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { DashboardPreviewPage } from "./DashboardPreviewPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

async function renderPage(locale: "en" | "id"): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <DashboardPreviewPage locale={locale} /> }),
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

it.each([
  ["en", "0 days", "/en/streak"],
  ["id", "0 hari", "/id/streak"],
] as const)("shows a zero streak with the localized unit in %s", async (locale, label, href) => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({
    id: "student-1",
    role: "STUDENT",
    displayName: "Raka",
    grade: 3,
    totalSp: 10,
    currentStreak: 0,
  } as User);
  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({
    currentStreak: 0,
    longestStreak: 0,
    cryoShields: 2,
  } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);
  vi.spyOn(apiClient, "getDailyOrbitToday").mockResolvedValue({
    todaySpBreakdown: { totalToday: 0 },
  } as Awaited<ReturnType<typeof apiClient.getDailyOrbitToday>>);

  const container = await renderPage(locale);

  await vi.waitFor(() => {
    const streakLink = container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
    expect(streakLink?.textContent).toContain(label);
    expect(streakLink?.textContent).not.toContain("🔥");
    expect(streakLink?.textContent).not.toContain("0d");
  });
});

describe("profile check", () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  const text = resources.id.dashboard.quickCheck;

  async function open(extra: Partial<User>) {
    window.localStorage.clear();
    useAuthStore.getState().setUser({
      id: `student-${Math.random()}`,
      role: "STUDENT",
      displayName: "Raka",
      grade: 3,
      totalSp: 0,
      currentStreak: 0,
      preferredLocale: "id",
      ...extra,
    } as User);
    vi.spyOn(apiClient, "getStreakStatus").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getDailyOrbitToday").mockRejectedValue(new Error("offline"));
    const container = await renderPage("id");
    return {
      container,
      windowTitle: () => container.querySelector("#quick-profile-check-title")?.textContent,
      card: () => container.querySelector('[data-testid="quick-check-card"]'),
      press: async (label: string) => {
        const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
        await act(async () => button!.click());
      },
    };
  }

  const LATER = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  it("welcomes a new student once and stores \"later\" with the account", async () => {
    const postpone = vi
      .spyOn(apiClient, "postponeProfileCheck")
      .mockResolvedValue({ profileCheckLaterUntil: LATER });
    const page = await open({});
    expect(page.windowTitle()).toBe("Selamat bergabung, Raka!");
    await page.press(text.dismiss);
    expect(page.windowTitle()).toBeUndefined();
    expect(postpone).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(useAuthStore.getState().user?.profileCheckLaterUntil).toBe(LATER)
    );
  });

  it("stays closed on another device after \"later\"", async () => {
    const page = await open({ profileCheckLaterUntil: LATER });
    expect(page.windowTitle()).toBeUndefined();
    expect(page.card()).toBeNull();
  });

  it.each([{ totalSp: 1 }, { currentStreak: 1 }, { hasActivity: true }])("does not welcome a student with progress %o", async (progress) => {
    const page = await open(progress);
    expect(page.windowTitle()).toBeUndefined();
    expect(page.card()?.textContent).toContain("Profilmu masih benar, Raka?");
    await page.press(text.cardAction);
    expect(page.windowTitle()).toBe("Profilmu masih benar, Raka?");
    expect(page.container.textContent).not.toContain("misi pertama");
  });

  it("asks again after the date of \"later\", also in an app that stayed open", async () => {
    const page = await open({ id: "student-expired", totalSp: 5, profileCheckLaterUntil: new Date(Date.now() - 1000).toISOString() });
    expect(page.card()).not.toBeNull();
    vi.spyOn(apiClient, "postponeProfileCheck").mockRejectedValue(new Error("offline"));
    await page.press(resources.id.dashboard.quickCheck.dismiss);
    expect(page.card()).toBeNull();
    vi.spyOn(Date, "now").mockReturnValue(new Date().getTime() + 15 * 24 * 60 * 60 * 1000);
    await act(async () => useAuthStore.getState().setUser({ ...useAuthStore.getState().user! }));
    expect(page.card()).not.toBeNull();
  });

  it("keeps the keyboard in the window and returns it to the card", async () => {
    const page = await open({ id: "student-focus", totalSp: 5 });
    const opener = Array.from(page.container.querySelectorAll("button")).find((b) => b.textContent === text.cardAction)!;
    opener.focus();
    await page.press(text.cardAction);
    const dialog = page.container.querySelector('[role="dialog"]')!;
    expect(document.activeElement).toBe(dialog);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true })));
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(dialog);
  });

  it("doesn't undo a logout when the answer to \"later\" comes late", async () => {
    let answer!: (value: { profileCheckLaterUntil: string }) => void;
    let loggedOut!: () => void;
    vi.spyOn(apiClient, "postponeProfileCheck").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    vi.spyOn(apiClient, "logout").mockReturnValue(new Promise((resolve) => { loggedOut = () => resolve({ ok: true } as never); }));
    const page = await open({ id: "student-logout", totalSp: 5 });
    await page.press(text.dismiss);
    await act(async () => {
      const logout = useAuthStore.getState().logout();
      answer({ profileCheckLaterUntil: LATER });
      await Promise.resolve();
      loggedOut();
      expect(await logout).toBe(true);
    });
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("follows the date of the server on this device", async () => {
    const inThreeDays = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    vi.spyOn(apiClient, "postponeProfileCheck").mockResolvedValue({ profileCheckLaterUntil: inThreeDays });
    const page = await open({ id: "student-three-days", totalSp: 5 });
    await page.press(text.dismiss);
    await vi.waitFor(() => expect(useAuthStore.getState().user?.profileCheckLaterUntil).toBe(inThreeDays));
    vi.spyOn(Date, "now").mockReturnValue(new Date().getTime() + 4 * 24 * 60 * 60 * 1000);
    await act(async () => useAuthStore.setState((s) => ({ user: { ...s.user!, profileCheckLaterUntil: undefined } })));
    expect(page.card()).not.toBeNull();
  });

  it("keeps the saved profile and the focus when Escape closes the tour", async () => {
    const page = await open({ id: "student-tour", totalSp: 5 });
    const postpone = vi.spyOn(apiClient, "postponeProfileCheck");
    vi.spyOn(apiClient, "confirmProfileCheck").mockResolvedValue({ studentId: "student-tour", schoolName: "", schoolManaged: false, grade: 4, preferredLocale: "id", activeCurricula: ["SINGAPORE_MOE"], profileCheckedAt: "2026-12-31T00:00:00Z" } as Awaited<ReturnType<typeof apiClient.confirmProfileCheck>>);
    Array.from(page.container.querySelectorAll("button")).find((b) => b.textContent === text.cardAction)!.focus();
    await page.press(text.cardAction);
    await page.press(text.confirmAndTour);
    const dialog = page.container.querySelector('[role="dialog"]');
    await vi.waitFor(() => expect(dialog?.textContent).toContain(text.tourNext));
    expect(document.activeElement).toBe(dialog);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));
    expect(postpone).not.toHaveBeenCalled();
    expect(useAuthStore.getState().user?.grade).toBe(4);
    expect(page.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
  });

  const CHECKED = { studentId: "student", schoolName: "", schoolManaged: false, grade: 3, preferredLocale: "en", activeCurricula: ["SINGAPORE_MOE"], profileCheckedAt: "2026-12-31T00:00:00Z" } as Awaited<ReturnType<typeof apiClient.confirmProfileCheck>>;

  it("shows a new student one tour, not two", async () => {
    const page = await open({ id: "student-one-tour" });
    vi.spyOn(apiClient, "confirmProfileCheck").mockResolvedValue(CHECKED);
    await page.press(text.confirmAndTour);
    await vi.waitFor(() => expect(page.container.querySelector('[role="dialog"]')?.textContent).toContain(text.tourNext));
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));
    expect(page.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps the language of a student who signed in before the answer came", async () => {
    let answer!: (value: typeof CHECKED) => void;
    vi.spyOn(apiClient, "confirmProfileCheck").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const page = await open({ id: "student-a", preferredLocale: "en" });
    await page.press(text.confirmAndTour);
    await act(async () => useAuthStore.setState((s) => ({ user: { ...s.user!, id: "student-b", preferredLocale: "id", profileCheckedAt: "2026-12-30T00:00:00Z" } })));
    await act(async () => answer(CHECKED));
    expect(page.container.textContent).toContain(resources.id.dashboard.pillars.academy);
    expect(page.container.textContent).not.toContain(resources.en.dashboard.cards.dailyOrbitDesc);
  });

  it("doesn't open the window for another account on the same device", async () => {
    const page = await open({ id: "student-first", totalSp: 5 });
    await page.press(text.cardAction);
    expect(page.windowTitle()).toBeDefined();
    await act(async () => useAuthStore.setState((s) => ({ user: { ...s.user!, id: "student-second" } })));
    expect(page.windowTitle()).toBeUndefined();
    expect(page.card()).not.toBeNull();
  });

  it("asks nothing when the profile was checked", async () => {
    const page = await open({ totalSp: 5, profileCheckedAt: "2026-12-29T00:00:00Z" });
    expect(page.windowTitle()).toBeUndefined();
    expect(page.card()).toBeNull();
  });
});
