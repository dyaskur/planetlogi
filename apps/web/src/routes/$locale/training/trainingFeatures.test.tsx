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
import { ApiError } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeeklyGoalCard } from "../dashboard/WeeklyGoalCard";
import { PracticeReviewView } from "./PracticeReviewView";
import { MistakeBank } from "./MistakeBank";
import { SpeedDrillView } from "./SpeedDrillView";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getWeeklyGoal: vi.fn(),
    updateWeeklyGoal: vi.fn(),
    getPracticeReview: vi.fn(),
    getSpeedDrill: vi.fn(),
    getActiveSpeedDrill: vi.fn(),
    startSpeedDrill: vi.fn(),
    pauseSpeedDrill: vi.fn(),
    resumeSpeedDrill: vi.fn(),
    submitSpeedDrillAnswer: vi.fn(),
    bookmarkSpeedDrillQuestion: vi.fn(),
    finishSpeedDrill: vi.fn(),
    getMistakes: vi.fn(),
    retryMistake: vi.fn(),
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
    window.sessionStorage.clear();
    mocks.apiClient.getActiveSpeedDrill.mockRejectedValue(new ApiError(404, "none"));
    mocks.apiClient.pauseSpeedDrill.mockResolvedValue({});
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

  describe("coming back to a speed drill (#302)", () => {
    const start = resources.en.training.speedDrill.startBtn;
    const question = (n: number) => ({ id: `d${n}`, inputType: "single_numeric", stem: `Drill ${n}` });
    const drill = (extra: object = {}) => ({
      drillId: "spd-9",
      status: "ACTIVE",
      durationSec: 120,
      remainingSec: 80,
      serverNow: "2026-12-28T09:00:40Z",
      deadlineAt: "2026-12-28T09:02:00Z",
      pauseCount: 0,
      maxPauses: 3,
      totalQuestions: 3,
      totalAnswered: 2,
      correctCount: 1,
      accuracyPct: 50,
      questionsPerMin: 3,
      answeredIndexes: [1, 2],
      correctIndexes: [1],
      bookmarkedIndexes: [],
      questions: [question(1), question(2), question(3)],
      ...extra,
    });
    const open = async () => {
      await renderWithRouter(
        <SpeedDrillView locale="en" grade={2} curriculum="ALL" difficulty="all" onBackToSkills={() => {}} />
      );
      await flush();
    };
    const leave = async () => {
      await act(async () => root.unmount());
      root = createRoot(container);
    };

    it("pauses the drill on leaving and shows the same question on return", async () => {
      mocks.apiClient.startSpeedDrill.mockResolvedValue(drill());
      await open();
      const startBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(start)
      )!;
      await act(async () => startBtn.click());
      await flush();

      let paused = () => {};
      mocks.apiClient.pauseSpeedDrill.mockReturnValue(new Promise<void>((done) => (paused = done)));
      mocks.apiClient.getSpeedDrill.mockResolvedValue(drill());
      await leave();
      expect(mocks.apiClient.pauseSpeedDrill).toHaveBeenCalledWith("spd-9", "en");
      await open();
      // The clock has to stand before the page asks how much is left.
      expect(mocks.apiClient.getSpeedDrill).not.toHaveBeenCalled();
      expect(container.textContent).not.toContain(start);
      paused();
      await flush();
      expect(mocks.apiClient.getSpeedDrill).toHaveBeenCalledWith("spd-9", "en");
      expect(container.textContent).toContain("Drill 3");
      expect(container.textContent).toContain("1:20");
    });

    // A tap on Resume or Pause whose reply comes after the child has left.
    it.each([
      ["resumeBtn", "resumeSpeedDrill", "PAUSED", "ACTIVE", 1],
      ["pauseBtn", "pauseSpeedDrill", "ACTIVE", "PAUSED", 1],
    ] as const)("waits for %s before it pauses and restores", async (label, method, before, after, pauses) => {
      window.sessionStorage.setItem("pl_speed_drill_stu-1", JSON.stringify({ id: "spd-9", open: true }));
      mocks.apiClient.getSpeedDrill.mockResolvedValue(drill({ status: before, pauseCount: 1 }));
      await open();
      let reply: (drill: object) => void = () => {};
      mocks.apiClient.pauseSpeedDrill.mockResolvedValue(drill({ status: "PAUSED", pauseCount: 2 }));
      mocks.apiClient[method].mockReturnValueOnce(new Promise<object>((done) => (reply = done)));
      const button = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(resources.en.training.speedDrill[label])
      )!;
      await act(async () => button.click());
      mocks.apiClient.getSpeedDrill.mockClear();
      await leave();
      await open();
      expect(mocks.apiClient.getSpeedDrill).not.toHaveBeenCalled();
      reply(drill({ status: after, pauseCount: 1 }));
      await flush();
      expect(mocks.apiClient.pauseSpeedDrill).toHaveBeenCalledTimes(pauses);
      expect(mocks.apiClient.getSpeedDrill).toHaveBeenCalledTimes(1);
    });

    it("pauses a drill whose start is answered after the child has left", async () => {
      let started: (drill: object) => void = () => {};
      mocks.apiClient.startSpeedDrill.mockReturnValue(new Promise<object>((done) => (started = done)));
      await open();
      const startBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(start)
      )!;
      await act(async () => startBtn.click());
      await leave();
      // Back before the reply: the page waits for the drill and for its pause.
      const paused = drill({ status: "PAUSED", pauseCount: 1 });
      mocks.apiClient.pauseSpeedDrill.mockResolvedValue(paused);
      mocks.apiClient.getActiveSpeedDrill.mockResolvedValue(paused);
      mocks.apiClient.getSpeedDrill.mockResolvedValue(paused);
      await open();
      expect(mocks.apiClient.getActiveSpeedDrill).toHaveBeenCalledTimes(1); // by the first page
      expect(mocks.apiClient.pauseSpeedDrill).not.toHaveBeenCalled();
      started(drill());
      await flush();
      expect(mocks.apiClient.pauseSpeedDrill).toHaveBeenCalledTimes(1);
      expect(mocks.apiClient.pauseSpeedDrill).toHaveBeenCalledWith("spd-9", "en");
      expect(container.textContent).toContain(resources.en.training.speedDrill.resumeBtn);
    });

    it("asks the server whether to pause when a resume got no reply", async () => {
      window.sessionStorage.setItem("pl_speed_drill_stu-1", JSON.stringify({ id: "spd-9", open: true }));
      mocks.apiClient.getSpeedDrill.mockResolvedValueOnce(drill({ status: "PAUSED", pauseCount: 1 }));
      await open();
      mocks.apiClient.getSpeedDrill.mockResolvedValue(drill({ pauseCount: 1 }));
      const button = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(resources.en.training.speedDrill.resumeBtn)
      )!;
      let fail = () => {};
      mocks.apiClient.resumeSpeedDrill.mockReturnValueOnce(
        new Promise((_done, reject) => (fail = () => reject(new Error("offline"))))
      );
      await act(async () => button.click());
      await leave();
      fail();
      await flush();
      expect(mocks.apiClient.pauseSpeedDrill).toHaveBeenCalledTimes(1);
    });

    it("comes back although a pause never gets a reply", async () => {
      window.sessionStorage.setItem("pl_speed_drill_stu-1", JSON.stringify({ id: "spd-9", open: true }));
      mocks.apiClient.getSpeedDrill.mockResolvedValue(drill());
      await open();
      let reply: (drill: object) => void = () => {};
      mocks.apiClient.pauseSpeedDrill.mockReturnValueOnce(new Promise<object>((done) => (reply = done)));
      await leave();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        await open();
        expect(container.textContent).not.toContain("Drill 3");
        await act(async () => vi.advanceTimersByTimeAsync(5000));
        expect(container.textContent).toContain("Drill 3");
      } finally {
        vi.useRealTimers();
      }
      reply(drill({ status: "PAUSED", pauseCount: 1 }));
    });

    it("shows the result of a drill that ended in the meantime, once", async () => {
      window.sessionStorage.setItem("pl_speed_drill_stu-1", JSON.stringify({ id: "spd-9", open: true }));
      mocks.apiClient.getSpeedDrill.mockResolvedValue(drill({ status: "EXPIRED", remainingSec: 0, reviewItems: [] }));
      await open();
      expect(container.textContent).toContain(resources.en.training.speedDrill.summaryExpiredTitle);
      expect(container.textContent).toContain("50%");
      expect(window.sessionStorage.length).toBe(0);
      await leave();
      expect(mocks.apiClient.pauseSpeedDrill).not.toHaveBeenCalled();
    });

    it("finds a drill from another device, and ends one whose last answer was sent", async () => {
      mocks.apiClient.getActiveSpeedDrill.mockResolvedValue(drill({ answeredIndexes: [1, 2, 3] }));
      mocks.apiClient.finishSpeedDrill.mockResolvedValue(drill({ status: "COMPLETED", reviewItems: [] }));
      await open();
      expect(mocks.apiClient.finishSpeedDrill).toHaveBeenCalledWith("spd-9", "en");
      expect(container.textContent).toContain(resources.en.training.speedDrill.summaryTitle);
    });

    it("shows the start screen for an unknown or someone else's drill", async () => {
      window.sessionStorage.setItem("pl_speed_drill_stu-1", JSON.stringify({ id: "gone", open: true }));
      window.sessionStorage.setItem("pl_speed_drill_stu-2", JSON.stringify({ id: "other", open: true }));
      mocks.apiClient.getSpeedDrill.mockRejectedValue(new ApiError(404, "not found"));
      await open();
      expect(container.textContent).toContain(start);
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(mocks.apiClient.getSpeedDrill).toHaveBeenCalledTimes(1);
      expect(mocks.apiClient.getSpeedDrill).toHaveBeenCalledWith("gone", "en");
    });

    it("offers another try instead of a new drill when the check failed", async () => {
      mocks.apiClient.getActiveSpeedDrill
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(drill());
      await open();
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        resources.en.training.speedDrill.restoreError
      );
      expect(container.textContent).not.toContain(start);
      await act(async () => container.querySelector("button")!.click());
      await flush();
      expect(container.textContent).toContain("Drill 3");
    });
  });

  describe("mistake bank (#299)", () => {
    const text = resources.en.training.mistakes;
    const mistake = (id: string, extra: object = {}) => ({
      id, source: "super-warp", topic: "t", status: "open", revision: 0, streak: 0, wrongCount: 1,
      lastAttemptAt: "2026-12-28T09:00:00Z", due: true,
      question: { id, inputType: "single_numeric", stem: `Stem ${id}`, skillName: "Adding", hints: [] },
      ...extra,
    });

    it("sends a question that was right today to tomorrow", async () => {
      mocks.apiClient.getMistakes.mockResolvedValue({
        items: [mistake("a"), mistake("b", { due: false, streak: 1, revision: 1 })],
        total: 2,
      });
      await renderWithRouter(<MistakeBank locale="en" />);
      await flush();
      const cards = Array.from(container.querySelectorAll("article"));
      expect(cards[0]!.textContent).toContain("Super Warp");
      expect(cards[0]!.querySelector("button")?.textContent).toBe(text.retry);
      expect(cards[1]!.querySelector("button")).toBeNull();
      expect(cards[1]!.textContent).toContain(text.tomorrow);

      // "All" leaves it out as well.
      mocks.apiClient.retryMistake.mockResolvedValue({
        result: { isCorrect: true, correctAnswers: { answer: "5" }, workedSolution: { correctAnswers: { answer: "5" }, steps: [] } },
        status: "open", revision: 1, streak: 1, wrongCount: 1, due: false,
        question: mistake("a").question,
      });
      const all = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text.all)!;
      await act(async () => all.click());
      await flush();
      expect(container.textContent).toContain("Stem a");
      const input = container.querySelector<HTMLInputElement>("input")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "5");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const submit = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes(resources.en.player.submitAnswer)
      )!;
      await act(async () => submit.click());
      await flush();
      expect(container.textContent).toContain(text.correctToday);
      const next = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes(resources.en.player.nextQuestion)
      )!;
      await act(async () => next.click());
      await flush();
      expect(container.textContent).toContain(text.title);
    });
  });
});
