// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeeklyGoalCard } from "../dashboard/WeeklyGoalCard";
import { PracticeReviewView } from "./PracticeReviewView";
import { SpeedDrillView } from "./SpeedDrillView";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getWeeklyGoal: vi.fn(),
    updateWeeklyGoal: vi.fn(),
    getPracticeReview: vi.fn(),
    startSpeedDrill: vi.fn(),
    pauseSpeedDrill: vi.fn(),
    resumeSpeedDrill: vi.fn(),
    submitSpeedDrillAnswer: vi.fn(),
    bookmarkSpeedDrillQuestion: vi.fn(),
    finishSpeedDrill: vi.fn(),
  },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  useAccountScope: () => "stu-1",
  useAuthStore: (selector?: (s: { user: { id: string; grade: number } }) => unknown) => {
    const state = { user: { id: "stu-1", grade: 2 } };
    return selector ? selector(state) : state;
  },
}));

function makeI18n(locale: Locale) {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources,
    ns: Object.keys(resources.en),
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });
  return instance;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 15));
  });
}

describe("Issue #100 training & weekly goal UI", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  function renderWithRouter(node: React.ReactNode, locale: Locale = "en") {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const localeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "$locale",
      component: () => <>{node}</>,
    });
    const trainingRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: "training",
      component: () => <div>Training</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([localeRoute.addChildren([trainingRoute])]),
      history: createMemoryHistory({ initialEntries: [`/${locale}/dashboard`] }),
    });
    return act(async () => {
      root.render(
        <I18nextProvider i18n={makeI18n(locale)}>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
  }

  it("renders WeeklyGoalCard progress and lets students update target", async () => {
    const baseGoal = {
      weekStartDate: "2026-12-28",
      weekEndDate: "2027-01-03",
      localDate: "2026-12-29",
      timezone: "Asia/Jakarta",
      goalType: "QUESTIONS" as const,
      targetValue: 30,
      currentValue: 12,
      progressPct: 40,
      isCompleted: false,
      questionsSolvedThisWeek: 12,
      activeDaysThisWeek: 2,
      dailyOrbitQuestions: 7,
      trainingQuestions: 3,
      speedDrillQuestions: 2,
      updatedByRole: "STUDENT",
      days: [
        { date: "2026-12-28", questionsSolved: 7, active: true },
        { date: "2026-12-29", questionsSolved: 5, active: true },
        { date: "2026-12-30", questionsSolved: 0, active: false },
        { date: "2026-12-31", questionsSolved: 0, active: false },
        { date: "2027-01-01", questionsSolved: 0, active: false },
        { date: "2027-01-02", questionsSolved: 0, active: false },
        { date: "2027-01-03", questionsSolved: 0, active: false },
      ],
    };
    mocks.apiClient.getWeeklyGoal.mockResolvedValue(baseGoal);
    mocks.apiClient.updateWeeklyGoal.mockResolvedValue({
      ...baseGoal,
      goalType: "ACTIVE_DAYS",
      targetValue: 5,
      currentValue: 2,
      progressPct: 40,
    });

    await renderWithRouter(<WeeklyGoalCard locale="en" />, "en");
    await flush();

    expect(container.textContent).toContain("12 / 30 questions");
    expect(container.textContent).toContain("Daily Orbit: 7");
    expect(container.textContent).toContain("Speed Drills: 2");

    const editBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Edit Goal")
    )!;
    await act(async () => {
      editBtn.click();
    });

    const daysBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Active Days")
    )!;
    await act(async () => {
      daysBtn.click();
    });

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(mocks.apiClient.updateWeeklyGoal).toHaveBeenCalledWith({
      goalType: "ACTIVE_DAYS",
      targetValue: 5,
    });
    expect(container.textContent).toContain("2 / 5 active days");
  });

  it("filters PracticeReviewView between all and flagged items without leaking unanswered solutions", async () => {
    mocks.apiClient.getPracticeReview.mockResolvedValue({
      sessionId: "trn-1",
      skillCode: "num-add-within-20",
      skillName: "Addition within 20",
      answered: 1,
      correct: 1,
      starsEarned: 0,
      totalQuestions: 2,
      bookmarkedIndexes: [2],
      items: [
        {
          questionIndex: 1,
          question: {
            id: "q1",
            templateCode: "g1_add_within_20",
            seed: 1,
            grade: 1,
            skillCode: "num-add-within-20",
            skillName: "Addition within 20",
            curriculumCode: "SINGAPORE_MOE",
            difficulty: 1,
            inputType: "single_numeric",
            locale: "en",
            stem: "3 + 4 = ?",
            ttsText: "3 plus 4",
            hints: [],
          },
          bookmarked: false,
          answered: true,
          isCorrect: true,
          submittedAnswer: { answer: "7" },
          workedSolution: { correctAnswers: { answer: "7" }, steps: [{ text: "3 + 4 = 7" }] },
        },
        {
          questionIndex: 2,
          question: {
            id: "q2",
            templateCode: "g1_add_within_20",
            seed: 2,
            grade: 1,
            skillCode: "num-add-within-20",
            skillName: "Addition within 20",
            curriculumCode: "SINGAPORE_MOE",
            difficulty: 1,
            inputType: "single_numeric",
            locale: "en",
            stem: "8 + 5 = ?",
            ttsText: "8 plus 5",
            hints: [],
          },
          bookmarked: true,
          answered: false,
        },
      ],
    });

    await renderWithRouter(
      <PracticeReviewView locale="en" sessionId="trn-1" onBackToSkills={() => {}} />,
      "en"
    );
    await flush();

    expect(container.textContent).toContain("3 + 4 = ?");
    expect(container.textContent).toContain("8 + 5 = ?");
    expect(container.textContent).toContain("3 + 4 = 7");

    const flaggedBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Flagged Only")
    )!;
    await act(async () => {
      flaggedBtn.click();
    });

    expect(container.textContent).not.toContain("3 + 4 = ?");
    expect(container.textContent).toContain("8 + 5 = ?");
    expect(container.textContent).toContain("Not answered yet");
  });

  it.each([
    ["en", "Whole", "Numerator"],
    ["id", "Bulat", "Pembilang"],
  ] as const)("shows both answers in the review with the words of the question (%s)", async (locale, whole, numerator) => {
    const base = {
      seed: 1,
      grade: 4,
      skillCode: "frac-improper-to-mixed",
      skillName: "Improper Fraction to Mixed Number",
      curriculumCode: "SINGAPORE_MOE",
      difficulty: 3,
      locale,
      ttsText: "",
      hints: [],
    };
    mocks.apiClient.getPracticeReview.mockResolvedValue({
      sessionId: "trn-2",
      skillCode: "frac-improper-to-mixed",
      skillName: "Improper Fraction to Mixed Number",
      answered: 3,
      correct: 0,
      starsEarned: 0,
      totalQuestions: 3,
      bookmarkedIndexes: [],
      items: [
        {
          questionIndex: 1,
          question: {
            ...base,
            id: "m1",
            templateCode: "g4_improper_to_mixed",
            inputType: "multi_numeric",
            stem: "21/8",
            parts: [
              { key: "whole", label: whole },
              { key: "numerator", label: numerator },
            ],
            diagram: { type: "fraction_bar", params: { numerator: 5, denominator: 8 } },
          },
          bookmarked: false,
          answered: true,
          isCorrect: false,
          submittedAnswer: { numerator: "4", whole: "2" },
          workedSolution: { correctAnswers: { numerator: "5", whole: "2" }, steps: [{ text: "21 ÷ 8" }] },
        },
        {
          questionIndex: 2,
          question: {
            ...base,
            id: "m2",
            templateCode: "g5_fraction_add_unlike",
            inputType: "fraction",
            stem: "1/8 + 1/2",
            parts: [
              { key: "numerator", label: numerator },
              { key: "denominator", label: "Denominator" },
            ],
          },
          bookmarked: false,
          answered: true,
          isCorrect: false,
          submittedAnswer: { denominator: "10", numerator: "2" },
          workedSolution: { correctAnswers: { denominator: "8", numerator: "5" }, steps: [] },
        },
        {
          questionIndex: 3,
          question: {
            ...base,
            id: "m3",
            templateCode: "g4_mcq",
            inputType: "mcq",
            stem: "Even?",
            options: [
              { key: "A", label: "47" },
              { key: "B", label: "48" },
            ],
          },
          bookmarked: false,
          answered: true,
          isCorrect: false,
          submittedAnswer: { choice: "A" },
          workedSolution: { correctAnswers: { choice: "B" }, steps: [] },
        },
      ],
    });

    await renderWithRouter(
      <PracticeReviewView locale={locale} sessionId="trn-2" onBackToSkills={() => {}} />,
      locale
    );
    await flush();

    const text = container.textContent ?? "";
    const { yourAnswer, correctAnswer } = resources[locale].player;
    // Never the key of a box, only its label.
    for (const key of ["numerator:", "whole:", "denominator:", "choice", ": answer"]) {
      expect(text).not.toContain(key);
    }
    // The training text says "Your answer", the player "Your Answer".
    const lines = Array.from(container.querySelectorAll("p")).map((p) => p.textContent?.toLowerCase());
    for (const [mine, correct] of [
      [`${whole}: 2, ${numerator}: 4`, `${whole}: 2, ${numerator}: 5`],
      ["2/10", "5/8"],
      ["A. 47", "B. 48"],
    ]) {
      expect(lines).toContain(`${yourAnswer}: ${mine}`.toLowerCase());
      expect(lines).toContain(`${correctAnswer}: ${correct}`.toLowerCase());
    }
    expect(container.querySelector("svg[role='img'], [role='img']")).not.toBeNull();
  });

  it("hides question stem while SpeedDrillView is paused and renders calm summary after finish", async () => {
    const baseDrill = {
      drillId: "spd-1",
      grade: 2,
      curriculum: "SINGAPORE_MOE",
      difficultyFilter: "easy" as const,
      status: "ACTIVE" as const,
      durationSec: 120 as const,
      remainingSec: 118,
      elapsedSec: 2,
      serverNow: "2026-12-28T09:00:02Z",
      startedAt: "2026-12-28T09:00:00Z",
      deadlineAt: "2026-12-28T09:02:00Z",
      pauseCount: 0,
      maxPauses: 3,
      totalQuestions: 1,
      totalAnswered: 0,
      correctCount: 0,
      accuracyPct: 0,
      questionsPerMin: 0,
      answeredIndexes: [],
      correctIndexes: [],
      bookmarkedIndexes: [],
      questions: [
        {
          id: "sq1",
          templateCode: "g2_add_within_1000",
          seed: 9,
          grade: 2,
          skillCode: "num-add-1000",
          skillName: "Addition within 1,000",
          curriculumCode: "SINGAPORE_MOE",
          difficulty: 2,
          inputType: "single_numeric" as const,
          locale: "id",
          stem: "120 + 30 = ?",
          ttsText: "120 ditambah 30",
          hints: [],
        },
      ],
    };
    mocks.apiClient.startSpeedDrill.mockResolvedValue(baseDrill);
    mocks.apiClient.pauseSpeedDrill.mockResolvedValue({
      ...baseDrill,
      status: "PAUSED",
      pauseCount: 1,
    });
    mocks.apiClient.finishSpeedDrill.mockResolvedValue({
      ...baseDrill,
      status: "COMPLETED",
      remainingSec: 0,
      elapsedSec: 20,
      totalAnswered: 1,
      correctCount: 1,
      accuracyPct: 100,
      questionsPerMin: 3,
      reviewItems: [],
    });

    await renderWithRouter(
      <SpeedDrillView
        locale="id"
        grade={2}
        curriculum="SINGAPORE_MOE"
        difficulty="easy"
        onBackToSkills={() => {}}
      />,
      "id"
    );

    const startBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Mulai Latihan Cepat")
    )!;
    await act(async () => {
      startBtn.click();
    });
    await flush();

    expect(container.textContent).toContain("120 + 30 = ?");

    const pauseBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Jeda")
    )!;
    await act(async () => {
      pauseBtn.click();
    });
    await flush();

    // Question stem must be hidden while paused
    expect(container.textContent).not.toContain("120 + 30 = ?");
    expect(container.textContent).toContain("Dijeda — Tarik napas dulu!");

    const finishBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Selesaikan Sprint")
    )!;
    await act(async () => {
      finishBtn.click();
    });
    await flush();

    expect(container.textContent).toContain("Latihan Cepat Selesai!");
    expect(container.textContent).toContain("100%");
  });

  it("asks for an answer instead of sending an empty speed drill question", async () => {
    const question = {
      templateCode: "g2_add_within_1000",
      seed: 9,
      grade: 2,
      skillCode: "num-add-1000",
      skillName: "Addition within 1,000",
      curriculumCode: "SINGAPORE_MOE",
      difficulty: 2,
      locale: "id",
      ttsText: "",
      hints: [],
    };
    mocks.apiClient.startSpeedDrill.mockResolvedValue({
      drillId: "spd-2",
      grade: 2,
      curriculum: "SINGAPORE_MOE",
      difficultyFilter: "easy",
      status: "ACTIVE",
      durationSec: 120,
      remainingSec: 118,
      elapsedSec: 2,
      serverNow: "2026-12-28T09:00:02Z",
      startedAt: "2026-12-28T09:00:00Z",
      deadlineAt: "2026-12-28T09:02:00Z",
      pauseCount: 0,
      maxPauses: 3,
      totalQuestions: 2,
      totalAnswered: 0,
      correctCount: 0,
      accuracyPct: 0,
      questionsPerMin: 0,
      answeredIndexes: [],
      correctIndexes: [],
      bookmarkedIndexes: [],
      questions: [
        { ...question, id: "sq1", inputType: "single_numeric", stem: "120 + 30 = ?" },
        {
          ...question,
          id: "sq2",
          inputType: "mcq",
          stem: "7 + 1 = ?",
          options: [
            { key: "A", label: "8" },
            { key: "B", label: "9" },
          ],
        },
      ],
    });
    mocks.apiClient.submitSpeedDrillAnswer.mockResolvedValue({
      questionIndex: 1,
      isCorrect: true,
      totalAnswered: 1,
      correctCount: 1,
      remainingSec: 100,
      serverNow: "2026-12-28T09:00:20Z",
    });

    await renderWithRouter(
      <SpeedDrillView
        locale="id"
        grade={2}
        curriculum="SINGAPORE_MOE"
        difficulty="easy"
        onBackToSkills={() => {}}
      />,
      "id"
    );
    const startBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Mulai Latihan Cepat")
    )!;
    await act(async () => {
      startBtn.click();
    });
    await flush();

    const submit = async () => {
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      });
      await flush();
    };
    const typeAnswer = async (value: string) => {
      const input = container.querySelector<HTMLInputElement>("form input")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const notice = resources.id.player.answerRequired;

    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(notice);
    expect(document.activeElement).toBe(container.querySelector("form input"));

    // Spaces only still count as empty.
    await typeAnswer("  ");
    expect(container.textContent).not.toContain(notice);
    await submit();
    expect(container.textContent).toContain(notice);
    expect(mocks.apiClient.submitSpeedDrillAnswer).not.toHaveBeenCalled();

    await typeAnswer("150");
    await submit();
    expect(mocks.apiClient.submitSpeedDrillAnswer).toHaveBeenCalledTimes(1);

    // Multiple choice without a chosen option is stopped as well.
    expect(container.textContent).toContain("7 + 1 = ?");
    expect(container.textContent).not.toContain(notice);
    await submit();
    expect(container.textContent).toContain(notice);
    expect(mocks.apiClient.submitSpeedDrillAnswer).toHaveBeenCalledTimes(1);
  });
});
