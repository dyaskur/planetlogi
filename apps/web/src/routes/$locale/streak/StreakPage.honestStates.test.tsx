// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import type { StreakStatus } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient } from "../../../store/authStore";
import { StreakPage } from "./StreakPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function renderPage(): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: "en",
    fallbackLng: "en",
    ns: ["common", "daily-orbit"],
    defaultNS: "daily-orbit",
    interpolation: { escapeValue: false },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <StreakPage locale="en" />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((button) =>
    button.textContent?.includes(text)
  );
}

const streakCopy = resources.en["daily-orbit"].streak;

it("shows loading state without invented streak, pet stage, or shields", async () => {
  vi.spyOn(apiClient, "getStreakStatus").mockImplementation(() => new Promise<StreakStatus>(() => {}));
  vi.spyOn(apiClient, "getStreakCalendar").mockResolvedValue({ days: [] });

  const container = await renderPage();

  expect(container.textContent).toContain(streakCopy.loading);
  expect(container.textContent).not.toContain(streakCopy.currentDays.replace("{{count}}", "3"));
  expect(container.textContent).not.toContain(streakCopy.longestDays.replace("{{count}}", "3"));
  expect(container.textContent).not.toContain(streakCopy.petStage.replace("{{stage}}", "2"));
  expect(container.textContent).not.toContain("Complete 5 Daily Orbit questions today");
});

it("shows an error with retry and renders only real zero values after recovery", async () => {
  let statusCalls = 0;
  vi.spyOn(apiClient, "getStreakStatus").mockImplementation(() => {
    statusCalls += 1;
    if (statusCalls === 1) return Promise.reject(new Error("network down"));
    return Promise.resolve<StreakStatus>({
      currentStreak: 0,
      longestStreak: 0,
      cryoShields: 0,
      maxCryoShields: 3,
      novaPetStage: 1,
      todayCorrectCount: 0,
      dailyMilestoneTarget: 5,
      reminderEnabled: false,
    });
  });
  vi.spyOn(apiClient, "getStreakCalendar").mockResolvedValue({ days: [] });

  const container = await renderPage();

  await vi.waitFor(() => expect(container.textContent).toContain(streakCopy.loadError));
  expect(container.textContent).not.toContain(streakCopy.currentDays.replace("{{count}}", "3"));

  const retry = findButton(container, streakCopy.retry);
  expect(retry).toBeTruthy();
  await act(async () => {
    retry!.click();
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(streakCopy.currentDays.replace("{{count}}", "0"))
  );
  expect(container.textContent).toContain(streakCopy.longestDays.replace("{{count}}", "0"));
  expect(container.textContent).toContain(streakCopy.petStage.replace("{{stage}}", "1"));
  expect(container.textContent).not.toContain(streakCopy.petStage.replace("{{stage}}", "2"));
  expect(statusCalls).toBe(2);
});
