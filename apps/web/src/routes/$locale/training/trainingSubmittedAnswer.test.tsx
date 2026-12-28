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
  useParams,
} from "@tanstack/react-router";
import {
  ApiError,
  type CurriculumSummary,
  type RenderedQuestion,
  type SkillView,
} from "@planetlogi/api-client";
import { normalizeLocale, resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrainingPage } from "./TrainingPage";
import { parseAcademySearch, parseTrainingSearch } from "./practiceContext";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  apiClient: {
    getCurricula: vi.fn(),
    getSkills: vi.fn(),
    getHotsWheel: vi.fn(),
    getWeeklyGoal: vi.fn(),
    updateWeeklyGoal: vi.fn(),
    getReviewQueue: vi.fn(),
    bookmarkPracticeQuestion: vi.fn(),
    getPracticeReview: vi.fn(),
    getAcademyTopics: vi.fn(),
    getAcademyLesson: vi.fn(),
    startPracticeSession: vi.fn(),
    submitPracticeAnswer: vi.fn(),
    saveAcademyDraft: vi.fn(),
    checkAcademyAnswer: vi.fn(),
    toggleAcademySelfCheck: vi.fn(),
    retryAcademyScroll: vi.fn(),
  },
  authState: {
    user: {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Raka",
      grade: 1,
      currentStreak: 2,
    },
    hydrated: true,
    hydrationError: false,
    sessionExpired: false,
    logoutError: false,
    clearLogoutError: vi.fn(),
    setUser: vi.fn(),
    logout: vi.fn(),
    openLoginModal: vi.fn(),
  },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  currentSessionGeneration: () => 1,
  useAccountScope: () => mocks.authState.user?.id ?? "guest",
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

const CURRICULA: CurriculumSummary[] = [
  { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "MOE", skillCount: 1 },
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka", description: "National", skillCount: 1 },
];

const SKILLS: SkillView[] = [
  {
    code: "num-add-within-20",
    name: "Addition within 20",
    grade: 1,
    topicCode: "whole-numbers",
    topicName: "Whole Numbers",
    curricula: ["SINGAPORE_MOE", "KURIKULUM_MERDEKA"],
    category: "CORE",
    difficulty: 1,
    templateCode: "g1_add_within_20",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
];

const QUESTIONS: RenderedQuestion[] = [
  {
    id: "q-1",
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
  {
    id: "q-2",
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
];

const SESSION = {
  sessionId: "sess-1",
  skillCode: "num-add-within-20",
  skillName: "Addition within 20",
  questions: QUESTIONS,
  answered: 0,
  correct: 0,
  starsEarned: 0,
};

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

function makeTestRouter(initialEntry: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$locale",
    component: () => <Outlet />,
  });
  const trainingRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/training",
    validateSearch: parseTrainingSearch,
    component: function TrainingView() {
      const { locale } = useParams({ strict: false }) as { locale?: string };
      return <TrainingPage locale={normalizeLocale(locale)} />;
    },
  });
  const academyRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/academy",
    validateSearch: parseAcademySearch,
    component: () => <div>Academy</div>,
  });
  const history = createMemoryHistory({ initialEntries: [initialEntry] });
  const router = createRouter({ routeTree: rootRoute.addChildren([localeRoute.addChildren([trainingRoute, academyRoute])]), history });
  return { router, history };
}

describe("Galaxy Training submitted answer visibility", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.clearAllMocks();

    mocks.apiClient.getCurricula.mockResolvedValue({ curricula: CURRICULA });
    mocks.apiClient.getSkills.mockImplementation(async (curriculum: string, grade: number) => ({
      skills: SKILLS.filter(
        (skill) =>
          skill.grade === grade &&
          (curriculum === "ALL" || skill.curricula.includes(curriculum))
      ),
    }));
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });
    mocks.apiClient.getReviewQueue.mockResolvedValue({
      localDate: "2026-12-28",
      timezone: "Asia/Jakarta",
      dueCount: 0,
      skills: [],
    });
    mocks.apiClient.getWeeklyGoal.mockResolvedValue({
      weekStartDate: "2026-12-28",
      weekEndDate: "2027-01-03",
      localDate: "2026-12-28",
      timezone: "Asia/Jakarta",
      goalType: "QUESTIONS",
      targetValue: 30,
      currentValue: 0,
      progressPct: 0,
      isCompleted: false,
      questionsSolvedThisWeek: 0,
      activeDaysThisWeek: 0,
      dailyOrbitQuestions: 0,
      trainingQuestions: 0,
      speedDrillQuestions: 0,
      updatedByRole: "SYSTEM",
      days: [],
    });
    mocks.apiClient.startPracticeSession.mockResolvedValue(SESSION);
    mocks.apiClient.bookmarkPracticeQuestion.mockResolvedValue({ bookmarkedIndexes: [] });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function mountTraining(locale: Locale = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: Object.keys(resources.en),
      defaultNS: "training",
      interpolation: { escapeValue: false },
    });
    const { router } = makeTestRouter(
      `/${locale}/training?curriculum=SINGAPORE_MOE&grade=1&skill=num-add-within-20`
    );
    await act(async () => {
      await router.load();
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
    return router;
  }

  async function startSession(locale: Locale = "en") {
    await mountTraining(locale);
    const practiceBtn = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(resources[locale].training.practiceBtn)
    );
    expect(practiceBtn).toBeDefined();
    await act(async () => {
      practiceBtn!.click();
    });
    await flush();
    expect(container.textContent).toContain(QUESTIONS[0]!.stem);
  }

  async function typeAnswer(value: string) {
    const input = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return input;
  }

  function findButton(text: string) {
    return Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(text)
    );
  }

  it("keeps the child's wrong answer visible after submit and clears it on the next question", async () => {
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: {
        isCorrect: false,
        workedSolution: {
          correctAnswers: { answer: "7" },
          steps: [{ text: "3 + 4 = 7" }],
        },
      },
      session: { ...SESSION, answered: 1, correct: 0, starsEarned: 0 },
    });

    await startSession();
    await typeAnswer("9");
    await act(async () => {
      findButton(resources.en.player.submitAnswer)!.click();
    });
    await flush();

    expect(mocks.apiClient.submitPracticeAnswer).toHaveBeenCalledWith(
      "sess-1",
      1,
      { answer: "9" },
      "en"
    );
    const lockedInput = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(lockedInput.value).toBe("9");
    expect(lockedInput.disabled).toBe(true);
    expect(container.textContent).toContain(`${resources.en.player.yourAnswer}: 9`);
    expect(container.textContent).toContain(`${resources.en.player.correctAnswer}: 7`);

    await act(async () => {
      findButton(resources.en.player.nextQuestion)!.click();
    });
    await flush();

    expect(container.textContent).toContain(QUESTIONS[1]!.stem);
    const nextInput = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(nextInput.value).toBe("");
    expect(nextInput.disabled).toBe(false);
  });

  it("shows the first answer when the question was already answered elsewhere", async () => {
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: {
        isCorrect: true,
        workedSolution: { correctAnswers: { answer: "7" }, steps: [{ text: "3 + 4 = 7" }] },
      },
      session: { ...SESSION, answered: 1, answeredIndexes: [1], correct: 1, starsEarned: 0 },
      alreadyAnswered: true,
      submittedAnswer: { answer: "7" },
    });

    await startSession();
    await typeAnswer("9");
    await act(async () => {
      findButton(resources.en.player.submitAnswer)!.click();
    });
    await flush();

    const input = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(input.value).toBe("7");
    expect(input.disabled).toBe(true);
    // Next to the result: the top of the question is out of sight on a phone.
    const note = Array.from(container.querySelectorAll('[role="status"]')).find(
      (el) => el.textContent === resources.en.training.alreadyAnswered
    );
    expect(note?.nextElementSibling?.textContent).toContain(resources.en.player.correctBanner);

    await act(async () => {
      findButton(resources.en.player.nextQuestion)!.click();
    });
    await flush();
    expect(container.textContent).not.toContain(resources.en.training.alreadyAnswered);
  });

  it("does not mention a first answer when the same answer was only sent again", async () => {
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: {
        isCorrect: true,
        workedSolution: { correctAnswers: { answer: "7" }, steps: [] },
      },
      session: { ...SESSION, answered: 1, answeredIndexes: [1], correct: 1, starsEarned: 0 },
      alreadyAnswered: true,
      submittedAnswer: { answer: "7" },
    });

    await startSession();
    await typeAnswer("7 ");
    await act(async () => {
      findButton(resources.en.player.submitAnswer)!.click();
    });
    await flush();
    expect(container.textContent).toContain(resources.en.player.correctBanner);
    expect(container.textContent).not.toContain(resources.en.training.alreadyAnswered);
  });

  it("never shows the old copy of the review after an answer or a bookmark", async () => {
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
    const review = (answered: number[], bookmarkedIndexes: number[]) => ({
      sessionId: "sess-1",
      skillCode: "num-add-within-20",
      skillName: "Addition within 20",
      answered: answered.length,
      correct: answered.length,
      starsEarned: 0,
      totalQuestions: 2,
      bookmarkedIndexes,
      items: QUESTIONS.map((question, index) => ({
        questionIndex: index + 1,
        question,
        bookmarked: bookmarkedIndexes.includes(index + 1),
        answered: answered.includes(index + 1),
        ...(answered.includes(index + 1) ? { isCorrect: true, submittedAnswer: { answer: "7" } } : {}),
      })),
    });
    const click = async (text: string) => {
      const button = findButton(text);
      expect(button, text).toBeDefined();
      await act(async () => {
        button!.click();
      });
      await flush();
    };
    const copy = resources.en.training.bookmark;
    const openReview = copy.reviewBtn.split(" (")[0]!;
    const resumeButtons = () =>
      Array.from(container.querySelectorAll("button")).filter(
        (button) => button.textContent?.trim() === copy.resumeQuestionBtn
      );

    mocks.apiClient.getPracticeReview.mockResolvedValueOnce(review([], []));
    await startSession();
    await click(openReview);
    expect(resumeButtons()).toHaveLength(2);

    // Back to question 2, answer it; the new review is slow to arrive.
    await act(async () => {
      resumeButtons()[1]!.click();
    });
    await flush();
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: { isCorrect: true, workedSolution: null },
      session: { ...SESSION, answered: 1, answeredIndexes: [2], correct: 1 },
    });
    await typeAnswer("13");
    await click(resources.en.player.submitAnswer);
    const afterAnswer = makeDeferred<ReturnType<typeof review>>();
    mocks.apiClient.getPracticeReview.mockReturnValueOnce(afterAnswer.promise);
    await click(openReview);
    expect(resumeButtons()).toHaveLength(0);
    await act(async () => {
      afterAnswer.resolve(review([2], []));
    });
    await flush();
    expect(resumeButtons()).toHaveLength(1);

    // A bookmark shows up right away too.
    await act(async () => {
      resumeButtons()[0]!.click();
    });
    await flush();
    mocks.apiClient.bookmarkPracticeQuestion.mockResolvedValueOnce({
      sessionId: "sess-1",
      questionIndex: 1,
      bookmarked: true,
      bookmarkedIndexes: [1],
    });
    await click(copy.flagBtn);
    mocks.apiClient.getPracticeReview.mockResolvedValueOnce(review([2], [1]));
    await click(openReview);
    expect(container.textContent).toContain(copy.filterFlagged.replace("{{count}}", "1"));
  });

  it("goes back to a question that was jumped over before it opens the result", async () => {
    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({ ...SESSION, answered: 0, answeredIndexes: [] });
    mocks.apiClient.getPracticeReview.mockResolvedValue({
      sessionId: "sess-1",
      skillCode: "num-add-within-20",
      skillName: "Addition within 20",
      answered: 0,
      correct: 0,
      starsEarned: 0,
      totalQuestions: 2,
      bookmarkedIndexes: [],
      items: QUESTIONS.map((question, index) => ({ questionIndex: index + 1, question, bookmarked: false, answered: false })),
    });
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: { isCorrect: true, workedSolution: null },
      session: { ...SESSION, answered: 1, answeredIndexes: [2], correct: 1 },
    });

    await startSession();
    await act(async () => {
      findButton(resources.en.training.bookmark.reviewBtn.split(" (")[0]!)!.click();
    });
    await flush();
    const resume = Array.from(container.querySelectorAll("button")).filter(
      (button) => button.textContent?.trim() === resources.en.training.bookmark.resumeQuestionBtn
    );
    await act(async () => {
      resume[1]!.click();
    });
    await flush();
    await typeAnswer("13");
    await act(async () => {
      findButton(resources.en.player.submitAnswer)!.click();
    });
    await flush();
    await act(async () => {
      findButton(resources.en.player.nextQuestion)!.click();
    });
    await flush();

    expect(container.textContent).toContain(QUESTIONS[0]!.stem);
    expect((container.querySelector("#ans-answer") as HTMLInputElement).disabled).toBe(false);
  });

  it("keeps the draft while sending and lets the child resend after a failed send", async () => {
    const firstSend = makeDeferred<never>();
    mocks.apiClient.submitPracticeAnswer.mockReturnValueOnce(firstSend.promise);

    await startSession();
    await typeAnswer("9");
    await act(async () => {
      findButton(resources.en.player.submitAnswer)!.click();
    });
    await flush();

    const pendingInput = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(pendingInput.value).toBe("9");
    expect(pendingInput.disabled).toBe(true);

    await act(async () => {
      firstSend.reject(new ApiError(500, "boom"));
    });
    await flush();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.submitError
    );
    const failedInput = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(failedInput.value).toBe("9");
    expect(failedInput.disabled).toBe(false);
    expect(findButton(resources.en.player.submitAnswer)).toBeDefined();

    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: {
        isCorrect: false,
        workedSolution: {
          correctAnswers: { answer: "7" },
          steps: [{ text: "3 + 4 = 7" }],
        },
      },
      session: { ...SESSION, answered: 1, correct: 0, starsEarned: 0 },
    });
    await act(async () => {
      findButton(resources.en.player.submitAnswer)!.click();
    });
    await flush();

    expect(mocks.apiClient.submitPracticeAnswer).toHaveBeenCalledTimes(2);
    expect(mocks.apiClient.submitPracticeAnswer).toHaveBeenLastCalledWith(
      "sess-1",
      1,
      { answer: "9" },
      "en"
    );
    const resentInput = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(resentInput.value).toBe("9");
    expect(resentInput.disabled).toBe(true);
  });
});
