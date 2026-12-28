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
import type { AcademyTopicsResponse } from "@planetlogi/api-client";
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

function makeAcademyData(overrides?: Partial<AcademyTopicsResponse>): AcademyTopicsResponse {
  return {
    topics: [
      {
        code: "g3-mul-div",
        grade: 3,
        title: "Multiplication & Division",
        ageBand: "8-10",
        scrollsEarned: 0,
        totalScrolls: 2,
        lessons: [
          {
            code: "g3-md-l1",
            title: "Remainders",
            ageBand: "8-10",
            completionPct: 25,
            scrollEarned: false,
            skillCode: "num-div-remainder",
            started: true,
            completed: false,
            nextStep: "DO_LEARN",
            nextQuestionIndex: 2,
          },
          {
            code: "g3-md-l2",
            title: "Division Facts",
            ageBand: "8-10",
            completionPct: 0,
            scrollEarned: false,
            skillCode: "num-div-facts",
            started: false,
            completed: false,
          },
        ],
      },
    ],
    resume: {
      lessonCode: "g3-md-l1",
      topicCode: "g3-mul-div",
      title: "Remainders",
      grade: 3,
      ageBand: "8-10",
      skillCode: "num-div-remainder",
      nextStep: "DO_LEARN",
      nextQuestionIndex: 2,
      completionPct: 25,
      scrollEarned: false,
    },
    progress: {
      lessonsTotal: 2,
      lessonsStarted: 1,
      lessonsCompleted: 0,
      scrollsEarned: 0,
      scrollsTotal: 2,
      completionPct: 13,
      hasEvidence: true,
    },
    skillProgress: [
      {
        skillCode: "num-div-remainder",
        skillName: "Division with Remainders",
        grade: 3,
        lessonsTotal: 1,
        lessonsStarted: 1,
        lessonsCompleted: 0,
        scrollsEarned: 0,
        scrollsTotal: 1,
        completionPct: 25,
        hasEvidence: true,
      },
      {
        skillCode: "num-div-facts",
        skillName: "Division Facts",
        grade: 3,
        lessonsTotal: 1,
        lessonsStarted: 0,
        lessonsCompleted: 0,
        scrollsEarned: 0,
        scrollsTotal: 1,
        completionPct: null,
        hasEvidence: false,
      },
    ],
    ...overrides,
  };
}

async function renderDashboard(locale: "en" | "id"): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <DashboardPreviewPage locale={locale} /> }),
    history: createMemoryHistory({ initialEntries: [`/${locale}/dashboard`] }),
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

function setupMocks(data: AcademyTopicsResponse) {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({
    id: "student-1",
    role: "STUDENT",
    displayName: "Raka",
    grade: 3,
    totalSp: 10,
    currentStreak: 1,
  } as User);
  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({
    currentStreak: 1,
    longestStreak: 1,
    cryoShields: 2,
  } as Awaited<ReturnType<typeof apiClient.getStreakStatus>>);
  vi.spyOn(apiClient, "getDailyOrbitToday").mockResolvedValue({
    todaySpBreakdown: { totalToday: 0 },
  } as Awaited<ReturnType<typeof apiClient.getDailyOrbitToday>>);
  vi.spyOn(apiClient, "getWeeklyGoal").mockRejectedValue(new Error("goal unavailable"));
  vi.spyOn(apiClient, "getSkills").mockResolvedValue({ skills: [] });
  return vi.spyOn(apiClient, "getAcademyTopics").mockResolvedValue(data);
}

async function openAcademyTab(container: HTMLElement, locale: "en" | "id") {
  const tab = Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')).find(
    (btn) => btn.textContent?.trim() === resources[locale].dashboard.pillars.academy
  );
  expect(tab).toBeDefined();
  await act(async () => {
    tab!.click();
  });
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe("Dashboard Space Academy resume and progress card (#114)", () => {
  it.each(["en", "id"] as const)(
    "loads one batch request only when opened and links to the saved lesson step (%s)",
    async (locale) => {
      const topicsSpy = setupMocks(makeAcademyData());
      const container = await renderDashboard(locale);
      expect(topicsSpy).not.toHaveBeenCalled();

      await openAcademyTab(container, locale);
      await vi.waitFor(() => {
        expect(container.querySelector('[data-testid="academy-progress-resume"]')).not.toBeNull();
      });

      expect(topicsSpy).toHaveBeenCalledTimes(1);
      expect(topicsSpy).toHaveBeenCalledWith(3, locale);
      const continueLink = Array.from(container.querySelectorAll("a")).find(
        (a) => a.textContent?.trim() === resources[locale].academy.resume.continueLesson
      );
      expect(continueLink).toBeDefined();
      expect(continueLink!.getAttribute("href")).toContain("lesson=g3-md-l1");
      expect(continueLink!.getAttribute("href")).toContain("question=2");
      expect(continueLink!.className).toContain("min-h-11");

      expect(container.textContent).toContain("Division with Remainders");
      expect(container.textContent).toContain(
        resources[locale].academy.skillProgress.separateNote
      );
      const unstarted = container.querySelector('[data-skill-progress="num-div-facts"]');
      expect(unstarted?.textContent).toContain(
        resources[locale].academy.skillProgress.unassessed
      );
      expect(unstarted?.textContent).not.toContain("0%");
    }
  );

  it.each(["en", "id"] as const)(
    "shows first-visit, completed, and unavailable states without a fake 0%% (%s)",
    async (locale) => {
      const firstVisitData = makeAcademyData({
        resume: null,
        progress: {
          lessonsTotal: 1,
          lessonsStarted: 0,
          lessonsCompleted: 0,
          scrollsEarned: 0,
          scrollsTotal: 1,
          completionPct: null,
          hasEvidence: false,
        },
        skillProgress: [
          {
            skillCode: "num-div-remainder",
            skillName: "Division with Remainders",
            grade: 3,
            lessonsTotal: 1,
            lessonsStarted: 0,
            lessonsCompleted: 0,
            scrollsEarned: 0,
            scrollsTotal: 1,
            completionPct: null,
            hasEvidence: false,
          },
        ],
        topics: [
          {
            code: "g3-mul-div",
            grade: 3,
            title: "Multiplication & Division",
            ageBand: "8-10",
            scrollsEarned: 0,
            totalScrolls: 1,
            lessons: [
              {
                code: "g3-md-l1",
                title: "Remainders",
                ageBand: "8-10",
                completionPct: 0,
                scrollEarned: false,
                skillCode: "num-div-remainder",
                started: false,
                completed: false,
              },
            ],
          },
        ],
      });
      setupMocks(firstVisitData);
      let container = await renderDashboard(locale);
      await openAcademyTab(container, locale);
      await vi.waitFor(() => {
        expect(
          container.querySelector('[data-testid="academy-progress-first-visit"]')
        ).not.toBeNull();
      });
      expect(container.textContent).toContain(
        resources[locale].academy.resume.firstVisitTitle
      );
      expect(container.textContent).not.toContain("0%");

      await act(async () => root?.unmount());
      root = null;
      document.body.innerHTML = "";
      vi.restoreAllMocks();

      const completedData = makeAcademyData({
        resume: null,
        progress: {
          lessonsTotal: 1,
          lessonsStarted: 1,
          lessonsCompleted: 1,
          scrollsEarned: 1,
          scrollsTotal: 1,
          completionPct: 100,
          hasEvidence: true,
        },
        skillProgress: [],
        topics: [
          {
            code: "g3-mul-div",
            grade: 3,
            title: "Multiplication & Division",
            ageBand: "8-10",
            scrollsEarned: 1,
            totalScrolls: 1,
            lessons: [
              {
                code: "g3-md-l1",
                title: "Remainders",
                ageBand: "8-10",
                completionPct: 100,
                scrollEarned: true,
                skillCode: "num-div-remainder",
                started: true,
                completed: true,
                nextStep: "COMPLETE",
              },
            ],
          },
        ],
      });
      setupMocks(completedData);
      container = await renderDashboard(locale);
      await openAcademyTab(container, locale);
      await vi.waitFor(() => {
        expect(
          container.querySelector('[data-testid="academy-progress-completed"]')
        ).not.toBeNull();
      });
      expect(container.textContent).toContain(
        resources[locale].academy.resume.completedTitle
      );

      await act(async () => root?.unmount());
      root = null;
      document.body.innerHTML = "";
      vi.restoreAllMocks();

      setupMocks({ topics: [] });
      container = await renderDashboard(locale);
      await openAcademyTab(container, locale);
      await vi.waitFor(() => {
        expect(
          container.querySelector('[data-testid="academy-progress-unavailable"]')
        ).not.toBeNull();
      });
      expect(container.textContent).toContain(
        resources[locale].academy.resume.unavailableTitle
      );
      expect(container.textContent).not.toContain("0%");
    }
  );
});
