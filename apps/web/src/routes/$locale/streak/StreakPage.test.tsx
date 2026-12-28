// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources, type Locale } from "@planetlogi/i18n";
import type { StreakCalendarDay } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { StreakPage } from "./StreakPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type CalendarMock =
  | StreakCalendarDay[]
  | ((month?: string) => Promise<{ days: StreakCalendarDay[] }>);

async function renderStreakPage(locale: Locale, calendar: CalendarMock) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T03:00:00Z"));

  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({
    id: "student-1",
    role: "STUDENT",
    displayName: "Raka",
    preferredLocale: locale,
    timezone: "Asia/Jakarta",
  } as User);

  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({
    currentStreak: 3,
    longestStreak: 3,
    cryoShields: 2,
    maxCryoShields: 3,
    novaPetStage: 2,
    todayCorrectCount: 0,
    dailyMilestoneTarget: 5,
    reminderEnabled: false,
    reminderTimeLocal: "19:00",
  });
  const calendarSpy = vi.spyOn(apiClient, "getStreakCalendar");
  if (typeof calendar === "function") {
    calendarSpy.mockImplementation(calendar);
  } else {
    calendarSpy.mockResolvedValue({ days: calendar });
  }

  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <StreakPage locale={locale} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return { container, calendarSpy };
}

it("places the first day of a month under the correct weekday column", async () => {
  const { container, calendarSpy } = await renderStreakPage("en", [
    { date: "2026-12-01", status: "COMPLETED" },
    { date: "2026-11-30", status: "COMPLETED" },
  ]);

  await vi.waitFor(() => expect(calendarSpy).toHaveBeenCalledWith("2026-12"));
  await vi.waitFor(() =>
    expect(container.querySelector('[data-date="2026-12-01"]')?.textContent).toContain("Completed")
  );

  expect(container.querySelector("h3")?.textContent).toBe("December 2026");
  const headings = Array.from(
    container.querySelectorAll("[data-calendar-weekdays] > *"),
    (el) => el.textContent
  );
  const cells = Array.from(container.querySelectorAll("[data-calendar-grid] > *"));
  const firstDayIndex = cells.findIndex((el) => el.getAttribute("data-date") === "2026-12-01");

  expect(headings).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  expect(firstDayIndex).toBe(1);
  expect(headings[firstDayIndex]).toBe("Tue");
  expect(cells[0]?.getAttribute("data-empty")).toBe("true");

  const firstDayCell = cells[firstDayIndex] as HTMLElement;
  expect(firstDayCell.getAttribute("aria-label")).toContain("Tuesday, December 1, 2026");
  expect(firstDayCell.getAttribute("aria-label")).toContain("Completed");
  expect(firstDayCell.querySelector(".sr-only")?.textContent).toBe("Completed");
  expect(container.querySelector('[data-date="2026-11-30"]')).toBeNull();
  expect(container.textContent).not.toContain("2026-12-01");
});

it("renders the Indonesian empty state without English leftovers", async () => {
  const { container, calendarSpy } = await renderStreakPage("id", []);

  await vi.waitFor(() => expect(calendarSpy).toHaveBeenCalledWith("2026-12"));
  await vi.waitFor(() =>
    expect(container.textContent).toContain(
      "Selesaikan 5 soal Orbit Harian hari ini untuk menyalakan bintang pertamamu di kalender bulan ini!"
    )
  );

  const text = container.textContent ?? "";
  expect(container.querySelector("h3")?.textContent).toBe("Desember 2026");
  expect(text).toContain("Aktif");
  expect(text).toContain("Kosong");
  expect(text).not.toContain("Complete 5 Daily Orbit");
  expect(text).not.toContain("ACTIVE");
  expect(text).not.toContain("EMPTY");
  expect(text).not.toContain("Active");
  expect(text).not.toContain("Empty");
  expect(text).not.toContain("Previous month");
  expect(text).not.toContain("Next month");
  expect(text).not.toContain("Today");
  expect(text).not.toContain("Streak");
  expect(text).not.toContain("Freeze");

  const prev = container.querySelector<HTMLButtonElement>('button[aria-label="Bulan sebelumnya"]');
  const next = container.querySelector<HTMLButtonElement>('button[aria-label="Bulan berikutnya"]');
  expect(prev).toBeTruthy();
  expect(next).toBeTruthy();
  expect(prev!.className).toContain("min-h-11");
  expect(next!.className).toContain("min-h-11");
  expect(container.querySelector("[data-calendar-weekdays]")?.textContent).toContain("Sen");
});

it("navigates months and shows only the selected month", async () => {
  const { container, calendarSpy } = await renderStreakPage("en", async (month) => {
    if (month === "2027-01") {
      return { days: [{ date: "2027-01-01", status: "FROZEN" }] };
    }
    return { days: [{ date: "2026-12-31", status: "MISSED" }] };
  });

  await vi.waitFor(() =>
    expect(container.querySelector('[data-date="2026-12-31"]')?.textContent).toContain("Missed")
  );
  const nextButton = container.querySelector<HTMLButtonElement>('button[aria-label="Next month"]')!;
  await act(async () => nextButton.click());

  await vi.waitFor(() => expect(calendarSpy).toHaveBeenCalledWith("2027-01"));
  await vi.waitFor(() =>
    expect(container.querySelector('[data-date="2027-01-01"]')?.textContent).toContain("Cryo-Protected")
  );
  expect(container.querySelector("h3")?.textContent).toBe("January 2027");
  expect(container.querySelector('[data-date="2026-12-31"]')).toBeNull();
  expect(
    container.querySelectorAll("[data-calendar-grid] [data-date^='2027-01-']").length
  ).toBe(31);

  const prevButton = container.querySelector<HTMLButtonElement>('button[aria-label="Previous month"]')!;
  await act(async () => prevButton.click());
  await vi.waitFor(() => expect(container.querySelector("h3")?.textContent).toBe("December 2026"));
  await vi.waitFor(() =>
    expect(container.querySelector('[data-date="2026-12-31"]')).toBeTruthy()
  );
});
