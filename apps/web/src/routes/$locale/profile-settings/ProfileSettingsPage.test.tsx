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
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ProfileSettingsPage } from "./ProfileSettingsPage";
import { SubscriptionPage } from "./subscription/SubscriptionPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

const BUNDLE = {
  parent: { name: "Parent", maskedEmail: "p***@example.com", maskedPhone: "+62***" },
  child: {
    studentId: "student-1",
    firstName: "Raka",
    grade: 3,
    schoolName: "School",
    nextPromotionDate: "2027-07-01",
    birthday: "2017-01-01",
    gender: "M",
    avatarItemId: "astro_fox",
  },
  settings: {
    otpEnabled: false,
    language: "en",
    dailyOrbitCurricula: [],
    starDuelCurricula: [],
    brainGalaxyDailyCapMin: 25,
    brainGalaxyWindowStart: "08:00",
    brainGalaxyWindowEnd: "20:00",
    subscriptionPlanName: "Plan",
    subscriptionValidUntil: "2030-01-01",
    billingEnabled: false,
  },
} as Awaited<ReturnType<typeof apiClient.getProfileBundle>>;

async function renderPage(subscription = false, locale: "en" | "id" = "en", queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => subscription ? <SubscriptionPage locale="en" /> : <ProfileSettingsPage locale={locale} /> }),
    history: createMemoryHistory(),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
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

it("hides the parent portal link from students and explains who must sign in", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 3 } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue(BUNDLE);
  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({ reminderEnabled: true, reminderTimeLocal: "18:00" } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);

  const container = await renderPage();

  await vi.waitFor(() => expect(container.textContent).toContain("Raka"));
  await vi.waitFor(() => expect(container.textContent).toContain("18:00"));
  expect(container.textContent).toContain("08:00 – 20:00");
  expect(container.querySelector('a[href="/en/parent"]')).toBeNull();
  expect(container.textContent).toContain(resources.en.portals.profile.parentPortalGuidance);
  expect(container.querySelector("input, select")).toBeNull();
  expect(container.textContent).not.toContain(resources.en.portals.profile.saveSettings);
});

it("keeps the parent portal link for parents", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue(BUNDLE);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [BUNDLE.child],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);

  const container = await renderPage();

  await vi.waitFor(() =>
    expect(container.querySelector('a[href="/en/parent"]')?.textContent).toContain(
      resources.en.portals.profile.openParentPortal
    )
  );
});

it("does not invent student settings while the profile is loading", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT" } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockReturnValue(new Promise(() => {}));
  const container = await renderPage();
  expect(container.textContent).toContain(resources.en.common.common.loading);
  expect(container.textContent).not.toContain(resources.en.portals.profile.readOnlyNotice);
  expect(container.textContent).not.toContain("25 min");
  expect(container.querySelector("input, select")).toBeNull();
});

it.each(["STUDENT", "TEACHER", "ADMIN"])("does not request subscriptions for %s", async (role) => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "user-1", role } as User);
  const request = vi.spyOn(apiClient, "getBillingSubscription");
  const container = await renderPage(true);
  expect(request).not.toHaveBeenCalled();
  expect(container.textContent).toContain(resources.en.marketing.subscription.parentManaged);
});

it.each(["en", "id"] as const)("shows localized disabled reminder and window in %s", async (locale) => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT" } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue(BUNDLE);
  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({ reminderEnabled: false } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);
  const container = await renderPage(false, locale);
  await vi.waitFor(() => expect(container.textContent).toContain(resources[locale].portals.profile.reminderOff));
  expect(container.textContent).toContain(resources[locale].portals.profile.brainOpenLabel);
  expect(container.textContent).toContain(locale === "id" ? "08.00 – 20.00" : "08:00 – 20:00");
  expect(container.querySelector("input, select")).toBeNull();
});

it("shows an independent reminder error and retries it", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT" } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue(BUNDLE);
  const request = vi.spyOn(apiClient, "getStreakStatus").mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ reminderEnabled: true, reminderTimeLocal: "18:00" } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);
  const container = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain(resources.en.portals.profile.reminderLoadError));
  expect(container.textContent).toContain("08:00 – 20:00");
  const retry = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === resources.en.common.common.retry)!;
  await act(async () => retry.click());
  await vi.waitFor(() => expect(container.textContent).toContain("18:00"));
  expect(request).toHaveBeenCalledTimes(2);
});


it("refreshes a cached reminder when the student returns to their profile", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT" } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue(BUNDLE);
  const request = vi.spyOn(apiClient, "getStreakStatus").mockResolvedValueOnce({ reminderEnabled: false } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>).mockResolvedValue({ reminderEnabled: true, reminderTimeLocal: "19:00" } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const first = await renderPage(false, "en", client);
  await vi.waitFor(() => expect(first.textContent).toContain(resources.en.portals.profile.reminderOff));
  await act(async () => root?.unmount());
  root = null;
  first.remove();
  const second = await renderPage(false, "en", client);
  await vi.waitFor(() => expect(second.textContent).toContain("19:00"));
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([
  ["en", "Brain Galaxy opening hours: 08:00 – 18:00 (limited by the school)"],
  ["id", "Jam buka Galaksi Otak: 08.00 – 18.00 (dibatasi oleh sekolah)"],
] as const)("shows the hours that really apply in %s", async (locale, text) => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT" } as User);
  vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue({
    ...BUNDLE,
    settings: {
      ...BUNDLE.settings,
      brainGalaxyOpenStart: "08:00",
      brainGalaxyOpenEnd: "18:00",
      brainGalaxyLimitedBySchool: true,
    },
  });
  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({ reminderEnabled: false } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);
  const container = await renderPage(false, locale);
  await vi.waitFor(() => expect(container.textContent).toContain(text));
});
