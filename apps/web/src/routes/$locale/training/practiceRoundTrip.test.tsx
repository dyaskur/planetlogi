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
  type AcademyLessonDetail,
  type AcademyTopicSummary,
  type CurriculumSummary,
  type SkillView,
} from "@planetlogi/api-client";
import { normalizeLocale, resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TopNavShell } from "../../../components/shell/TopNavShell";
import { SpaceAcademyPage } from "../academy/SpaceAcademyPage";
import { TrainingPage } from "./TrainingPage";
import { parseAcademySearch, parseTrainingSearch } from "./practiceContext";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getCurricula: vi.fn(),
    getProfileBundle: vi.fn(),
    getActivePracticeSession: vi.fn(),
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
    getNotifications: vi.fn(),
    markNotificationsRead: vi.fn(),
    getBonusGift: vi.fn(),
    claimBonusGift: vi.fn(),
  },
  setAppLocale: vi.fn<(next: Locale) => Promise<void>>(async () => {}),
  authState: {
    user: {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Raka",
      grade: 1,
      currentStreak: 2,
    } as {
      id: string;
      role: string;
      displayName: string;
      grade: number;
      currentStreak?: number;
    } | null,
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

vi.mock("../../../i18n/init", () => ({
  setAppLocale: mocks.setAppLocale,
}));

const CURRICULA: CurriculumSummary[] = [
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka", description: "National", skillCount: 2 },
  { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "MOE", skillCount: 2 },
  { code: "CAMBRIDGE_0096", name: "Cambridge Primary 0096", description: "Cambridge", skillCount: 1 },
  { code: "CHALLENGING_MATHS", name: "Challenging Maths", description: "Challenging", skillCount: 1 },
  { code: "HOTS_WHEEL", name: "HOTS Constellation", description: "Heuristics", skillCount: 1 },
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
  {
    code: "num-div-remainder",
    name: "Division with Remainders",
    grade: 3,
    topicCode: "mul-div",
    topicName: "Multiplication & Division",
    curricula: ["KURIKULUM_MERDEKA", "SINGAPORE_MOE"],
    category: "CORE",
    difficulty: 3,
    templateCode: "g3_div_with_remainder",
    nationalAvgPct: null,
    attemptsCount: 10,
    correctCount: 8,
    proficiencyPct: 80,
    proficiencyTier: "MASTERY",
    bestSessionScore: 8,
    bestStars: 2,
  },
  {
    code: "geo-area-perimeter-rect",
    name: "Area & Perimeter",
    grade: 3,
    topicCode: "geometry",
    topicName: "Geometry",
    curricula: ["SINGAPORE_MOE", "CAMBRIDGE_0096"],
    category: "CORE",
    difficulty: 3,
    templateCode: "g3_area_perimeter_rect",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
  {
    code: "hots-work-backwards",
    name: "Working Backwards Strategy",
    grade: 4,
    topicCode: "hots",
    topicName: "HOTS",
    curricula: ["HOTS_WHEEL"],
    category: "HOTS",
    difficulty: 4,
    heuristicCode: "WORK_BACKWARDS",
    ageBand: "8-11",
    templateCode: "g4_work_backwards_hots",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
  {
    code: "wp-sum-difference",
    name: "Sum & Difference Model",
    grade: 3,
    topicCode: "word-problems",
    topicName: "Word Problems",
    curricula: ["HOTS_WHEEL", "CHALLENGING_MATHS", "SINGAPORE_MOE"],
    category: "HOTS",
    difficulty: 4,
    templateCode: "g3_hots_sum_diff",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
  {
    code: "orphan-skill",
    name: "Orphan Skill",
    grade: 3,
    topicCode: "misc",
    topicName: "Misc",
    curricula: ["RETIRED_TRACK"],
    category: "CORE",
    difficulty: 2,
    templateCode: "g3_orphan",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
];

const TOPICS: AcademyTopicSummary[] = [
  {
    code: "g1-wn",
    grade: 1,
    title: "Whole Numbers",
    ageBand: "6-8",
    scrollsEarned: 0,
    totalScrolls: 1,
    lessons: [
      {
        code: "g1-wn-l1",
        title: "Add within 20",
        ageBand: "6-8",
        completionPct: 0,
        scrollEarned: false,
        skillCode: "num-add-within-20",
      },
    ],
  },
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
        completionPct: 25,
        scrollEarned: false,
        skillCode: "num-div-remainder",
      },
    ],
  },
  {
    code: "g4-hots",
    grade: 4,
    title: "HOTS Backwards",
    ageBand: "8-11",
    scrollsEarned: 0,
    totalScrolls: 1,
    lessons: [
      {
        code: "g4-hots-l1",
        title: "Working Backwards",
        ageBand: "8-11",
        completionPct: 0,
        scrollEarned: false,
        skillCode: "hots-work-backwards",
      },
    ],
  },
];

function makeLesson(code: string, skillCode: string, grade: number, title: string): AcademyLessonDetail {
  return {
    code,
    topicCode: code.startsWith("g4") ? "g4-hots" : "g3-mul-div",
    title,
    ageBand: grade >= 4 ? "8-11" : "8-10",
    skillCode,
    storyVideoTitle: "Story",
    conceptVideoTitle: "Concept",
    completionPct: 25,
    scrollEarned: false,
    doAndLearn: [
      {
        index: 1,
        question: {
          id: "q-1",
          templateCode: "t-1",
          seed: 1,
          skillCode,
          skillName: title,
          curriculumCode: "SINGAPORE_MOE",
          grade,
          difficulty: 2,
          inputType: "single_numeric",
          locale: "en",
          stem: "1 + 1 = ?",
          ttsText: "1 plus 1 equals?",
          hints: [],
        },
        solved: false,
        lastWrong: false,
      },
    ],
    selfCheck: [{ key: "c1", label: "I can solve it", checked: false }],
  };
}

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeTestRouter(initialEntry: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$locale",
    component: function LocaleView() {
      const { locale } = useParams({ from: "/$locale" });
      return (
        <TopNavShell locale={normalizeLocale(locale)}>
          <Outlet />
        </TopNavShell>
      );
    },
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
    component: function AcademyView() {
      const { locale } = useParams({ strict: false }) as { locale?: string };
      return <SpaceAcademyPage locale={normalizeLocale(locale)} />;
    },
  });
  const routeTree = rootRoute.addChildren([
    localeRoute.addChildren([trainingRoute, academyRoute]),
  ]);
  const history = createMemoryHistory({ initialEntries: [initialEntry] });
  const router = createRouter({ routeTree, history });
  return { router, history };
}

async function flush(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

describe("Academy ↔ Training round-trip navigation (real TanStack Router)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    mocks.authState.user!.grade = 1;
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    localStorage.clear();
    mocks.apiClient.getProfileBundle.mockRejectedValue(new Error("unavailable"));
    mocks.apiClient.getActivePracticeSession.mockRejectedValue(new Error("no session"));
    mocks.apiClient.getNotifications.mockResolvedValue({ items: [] });
    mocks.apiClient.getBonusGift.mockResolvedValue({ claimed: true, rewardAc: 2 });
    mocks.apiClient.getWeeklyGoal.mockResolvedValue({
      weekStartDate: "2026-12-28",
      weekEndDate: "2027-01-03",
      localDate: "2026-12-28",
      timezone: "Asia/Jakarta",
      goalType: "QUESTIONS",
      targetValue: 30,
      currentValue: 6,
      progressPct: 20,
      isCompleted: false,
      questionsSolvedThisWeek: 6,
      activeDaysThisWeek: 2,
      dailyOrbitQuestions: 4,
      trainingQuestions: 2,
      speedDrillQuestions: 0,
      updatedByRole: "SYSTEM",
      days: [
        { date: "2026-12-28", questionsSolved: 4, active: true },
        { date: "2026-12-29", questionsSolved: 2, active: true },
        { date: "2026-12-30", questionsSolved: 0, active: false },
        { date: "2026-12-31", questionsSolved: 0, active: false },
        { date: "2027-01-01", questionsSolved: 0, active: false },
        { date: "2027-01-02", questionsSolved: 0, active: false },
        { date: "2027-01-03", questionsSolved: 0, active: false },
      ],
    });
    mocks.apiClient.updateWeeklyGoal.mockReset();
    mocks.apiClient.bookmarkPracticeQuestion.mockReset();
    mocks.apiClient.getPracticeReview.mockReset();
    mocks.apiClient.getCurricula.mockImplementation(async () => ({ curricula: CURRICULA }));
    mocks.apiClient.getSkills.mockImplementation(async (curriculum: string, grade: number) => ({
      skills: SKILLS.filter(
        (sk) =>
          (curriculum === "ALL" || sk.curricula.includes(curriculum)) &&
          (grade === 0 || sk.grade === grade)
      ),
    }));
    mocks.apiClient.getHotsWheel.mockResolvedValue({
      quadrants: [
        {
          code: "PROCESS",
          name: "Walking Through the Process",
          heuristics: [
            {
              code: "WORK_BACKWARDS",
              name: "Work Backwards",
              skillCount: 1,
              skills: [SKILLS[3]!],
            },
          ],
        },
      ],
    });
    mocks.apiClient.getReviewQueue.mockResolvedValue({
      localDate: "2026-12-28",
      timezone: "Asia/Jakarta",
      dueCount: 0,
      skills: [],
    });
    mocks.apiClient.getAcademyTopics.mockImplementation(async (grade: number) => ({
      topics: grade === 0 ? TOPICS : TOPICS.filter((t) => t.grade === grade),
    }));
    mocks.apiClient.getAcademyLesson.mockImplementation(async (code: string) => {
      if (code === "g3-md-l1") {
        return makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders");
      }
      if (code === "g4-hots-l1") {
        return makeLesson("g4-hots-l1", "hots-work-backwards", 4, "Working Backwards");
      }
      if (code === "g3-n10k-l6") {
        return makeLesson("g3-n10k-l6", "wp-sum-difference", 3, "Sum & Difference");
      }
      if (code === "g3-removed-l1") {
        return makeLesson("g3-removed-l1", "deleted-skill-999", 3, "Removed Skill Lesson");
      }
      throw new ApiError(404, "lesson not found");
    });
    mocks.apiClient.startPracticeSession.mockReset();
    mocks.apiClient.submitPracticeAnswer.mockReset();
    mocks.setAppLocale.mockClear();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    vi.restoreAllMocks();
  });

  async function mountAt(initialEntry: string, locale: Locale = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: ["training", "academy", "common", "social", "auth", "player"],
      defaultNS: "training",
      interpolation: { escapeValue: false },
    });
    const { router, history } = makeTestRouter(initialEntry);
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
    return { router, history, i18n };
  }

  it("restores the first unanswered question from the active session", async () => {
    const question = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!.question;
    mocks.apiClient.getActivePracticeSession.mockResolvedValueOnce({
      sessionId: "resume-1", skillCode: "num-div-remainder", skillName: "Remainders",
      questions: [question, { ...question, id: "q-2", stem: "7 + 8 = ?" }], answered: 1, answeredIndexes: [1], correct: 1, starsEarned: 0,
    });
    await mountAt("/en/training");
    expect(container.textContent).toContain("Continue: Remainders, question 2");
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Continue")!;
    await act(async () => button.click());
    await flush();
    expect(container.textContent).toContain("Question 2 of 2");
    expect(container.textContent).toContain("7 + 8 = ?");
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("hides cached resume data when refreshing fails", async () => {
    const question = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!.question;
    mocks.apiClient.getActivePracticeSession.mockResolvedValueOnce({
      sessionId: "resume-1", skillCode: "num-div-remainder", skillName: "Remainders",
      questions: [question], answered: 0, answeredIndexes: [], correct: 0, starsEarned: 0,
    });
    await mountAt("/en/training");
    expect(container.textContent).toContain("Continue: Remainders");
    mocks.apiClient.getActivePracticeSession.mockRejectedValue(new Error("not found"));
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ["training-active-session"] }); });
    await flush();
    expect(container.textContent).not.toContain("Continue: Remainders");
  });

  it("clears the topic when a delayed profile changes curriculum", async () => {
    mocks.authState.user!.grade = 3;
    const profile = makeDeferred<{ settings: { dailyOrbitCurricula: string[] } }>();
    mocks.apiClient.getProfileBundle.mockReturnValueOnce(profile.promise);
    await mountAt("/en/training");
    const topic = Array.from(container.querySelectorAll<HTMLButtonElement>("aside button")).find((b) => b.textContent?.includes("Multiplication & Division"))!;
    await act(async () => topic.click());
    await act(async () => profile.resolve({ settings: { dailyOrbitCurricula: ["CAMBRIDGE_0096"] } }));
    await flush();
    expect(container.querySelector('[data-skill-row="geo-area-perimeter-rect"]')).not.toBeNull();
    expect(container.textContent).not.toContain(resources.en.training.emptySkills);
  });

  it("disables Continue while a new practice session is starting", async () => {
    const question = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!.question;
    mocks.apiClient.getActivePracticeSession.mockResolvedValueOnce({
      sessionId: "resume-1", skillCode: "num-div-remainder", skillName: "Remainders",
      questions: [question], answered: 0, answeredIndexes: [], correct: 0, starsEarned: 0,
    });
    const pending = makeDeferred<never>();
    mocks.apiClient.startPracticeSession.mockReturnValueOnce(pending.promise);
    await mountAt("/en/training");
    const practice = Array.from(container.querySelector('[data-skill-row="num-add-within-20"]')!.querySelectorAll("button"))
      .find((b) => b.textContent?.includes(resources.en.training.practiceBtn))!;
    await act(async () => practice.click());
    await flush();
    const continueButton = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Continue")!;
    expect(continueButton.disabled).toBe(true);
    await act(async () => continueButton.click());
    expect(container.textContent).not.toContain("Question 1 of 1");
  });

  it("keeps ordinary Training visits clean without fetching all skills or focusing a row", async () => {
    await mountAt("/en/training");

    expect(container.querySelector('[data-focused-skill="true"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(mocks.apiClient.getSkills).toHaveBeenCalledWith("KURIKULUM_MERDEKA", 1, "en");
    expect(mocks.apiClient.getSkills).not.toHaveBeenCalledWith("ALL", 0, "en");
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("explains an empty level and leads back to all levels", async () => {
    mocks.apiClient.getSkills.mockImplementation(
      async (_curriculum: string, _grade: number, _locale: string, _ageBand?: string, level?: string) => ({
        skills: level === "hard" ? [] : SKILLS.slice(0, 1),
      })
    );
    await mountAt("/id/training", "id");
    const press = async (label: string) => {
      const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
      await act(async () => button!.click());
      await flush();
    };
    await press("Sulit");
    expect(container.textContent).toContain('Belum ada materi untuk level "Sulit" di sini.');
    await press("Tampilkan semua level");
    expect(container.textContent).not.toContain("Belum ada materi untuk level");
    expect(container.textContent).toContain("Addition within 20");
  });

  it("explains how many questions remain before a mastery tier is awarded", async () => {
    const almost = {
      ...SKILLS[0]!,
      code: "num-near-mastery",
      name: "Near Mastery Skill",
      attemptsCount: 9,
      correctCount: 9,
      proficiencyPct: 100,
      proficiencyTier: "INCOMPLETE" as const,
    };
    mocks.apiClient.getSkills.mockImplementation(async (curriculum: string, grade: number) => ({
      skills:
        (curriculum === "ALL" || almost.curricula.includes(curriculum)) &&
        (grade === 0 || almost.grade === grade)
          ? [almost]
          : [],
    }));

    await mountAt("/en/training");

    expect(container.textContent).toContain("Your Proficiency: 100% (9 of 9 correct)");
    expect(container.textContent).toContain(
      resources.en.training.masteryRemaining_one.replace("{{count}}", "1")
    );
  });

  it("explains remaining mastery questions in Indonesian", async () => {
    const almost = {
      ...SKILLS[0]!,
      code: "num-near-mastery-id",
      name: "Materi Hampir Mahir",
      attemptsCount: 9,
      correctCount: 9,
      proficiencyPct: 100,
      proficiencyTier: "INCOMPLETE" as const,
    };
    mocks.apiClient.getSkills.mockImplementation(async (curriculum: string, grade: number) => ({
      skills:
        (curriculum === "ALL" || almost.curricula.includes(curriculum)) &&
        (grade === 0 || almost.grade === grade)
          ? [almost]
          : [],
    }));

    await mountAt("/id/training", "id");

    expect(container.textContent).toContain("Kemahiranmu: 100% (9 dari 9 benar)");
    expect(container.textContent).toContain("1 soal lagi untuk menilai kemahiranmu");
  });

  it("round-trips non-default curriculum → tutorial → Extra Practice → back without starting a session", async () => {
    const { router, history } = await mountAt("/en/training");

    // Pick Kurikulum Merdeka & Grade 3
    const merdekaBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Kurikulum Merdeka")
    );
    await act(async () => {
      merdekaBtn!.click();
    });
    await flush();

    const g3Btn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Grade 3"
    );
    await act(async () => {
      g3Btn!.click();
    });
    await flush();

    expect(router.state.location.href).toBe("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3");

    // Click Tutorial on Division with Remainders
    const tutorialLink = container.querySelector('a[href*="/en/academy"]');
    expect(tutorialLink?.getAttribute("href")).toContain("grade=3");
    expect(tutorialLink?.getAttribute("href")).toContain("curriculum=KURIKULUM_MERDEKA");
    expect(tutorialLink?.getAttribute("href")).toContain("lesson=g3-md-l1");
    expect(tutorialLink?.getAttribute("href")).toContain("skill=num-div-remainder");

    await act(async () => {
      (tutorialLink as HTMLAnchorElement).click();
    });
    await flush();

    expect(router.state.location.pathname).toBe("/en/academy");

    // Click Extra Practice back to Training
    const extraPracticeLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes(resources.en.academy.extraPractice)
    );
    expect(extraPracticeLink).toBeDefined();
    expect(extraPracticeLink!.getAttribute("href")).toContain("grade=3");
    expect(extraPracticeLink!.getAttribute("href")).toContain("curriculum=KURIKULUM_MERDEKA");
    expect(extraPracticeLink!.getAttribute("href")).toContain("skill=num-div-remainder");

    await act(async () => {
      extraPracticeLink!.click();
    });
    await flush();

    expect(router.state.location.href).toBe(
      "/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder"
    );
    const focusedRow = container.querySelector('[data-focused-skill="true"]');
    expect(focusedRow?.getAttribute("data-skill-row")).toBe("num-div-remainder");
    expect(document.activeElement).toBe(focusedRow);
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();

    // Browser Back returns to Academy lesson, Back again restores Kurikulum Merdeka Grade 3
    await act(async () => {
      history.back();
    });
    await flush();
    expect(router.state.location.pathname).toBe("/en/academy");
    expect(router.state.location.search).toMatchObject({ lesson: "g3-md-l1" });

    await act(async () => {
      history.back();
    });
    await flush();
    expect(router.state.location.href).toBe("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3");
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("handles direct lesson URLs (including HOTS-only skill) and ignores unchecked URL params", async () => {
    await mountAt("/en/academy?grade=1&curriculum=FAKE_TRACK&lesson=g4-hots-l1&skill=wrong-skill");

    await vi.waitFor(() => {
      const notices = Array.from(container.querySelectorAll('[role="status"]'));
      expect(
        notices.some((notice) => notice.textContent === resources.en.academy.contextCorrectedNotice)
      ).toBe(true);
    });

    const extraLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes(resources.en.academy.extraPractice)
    );
    expect(extraLink).toBeDefined();
    expect(extraLink!.getAttribute("href")).toContain("curriculum=HOTS_WHEEL");
    expect(extraLink!.getAttribute("href")).toContain("grade=4");
    expect(extraLink!.getAttribute("href")).toContain("skill=hots-work-backwards");
    expect(extraLink!.getAttribute("href")).not.toContain("FAKE_TRACK");
    expect(extraLink!.getAttribute("href")).not.toContain("wrong-skill");

    await act(async () => {
      extraLink!.click();
    });
    await flush();

    const focusedRow = container.querySelector('[data-focused-skill="true"]');
    expect(focusedRow?.getAttribute("data-skill-row")).toBe("hots-work-backwards");
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("waits for delayed catalog loads before validating or focusing the target row", async () => {
    const curriculaDef = makeDeferred<{ curricula: CurriculumSummary[] }>();
    const allSkillsDef = makeDeferred<{ skills: SkillView[] }>();
    const filteredSkillsDef = makeDeferred<{ skills: SkillView[] }>();

    mocks.apiClient.getCurricula.mockReturnValue(curriculaDef.promise);
    mocks.apiClient.getSkills.mockImplementation((curriculum: string, grade: number) => {
      if (curriculum === "ALL" && grade === 0) return allSkillsDef.promise;
      return filteredSkillsDef.promise;
    });

    await mountAt("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder");

    // While delayed catalogs are still pending: no recovery alert, no wrong focus, no auto-start
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[data-focused-skill="true"]')).toBeNull();
    expect(container.textContent).toContain(resources.en.common.common.loading);

    await act(async () => {
      curriculaDef.resolve({ curricula: CURRICULA });
    });
    await flush();
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => {
      allSkillsDef.resolve({ skills: SKILLS });
    });
    await flush();
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => {
      filteredSkillsDef.resolve({
        skills: SKILLS.filter((s) => s.curricula.includes("KURIKULUM_MERDEKA") && s.grade === 3),
      });
    });
    await flush();

    const focusedRow = container.querySelector('[data-focused-skill="true"]');
    expect(focusedRow?.getAttribute("data-skill-row")).toBe("num-div-remainder");
    expect(document.activeElement).toBe(focusedRow);
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("preserves query context when switching locale (EN → ID) without starting a session", async () => {
    const { router } = await mountAt(
      "/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder",
      "en"
    );

    const switchBtn = container.querySelector('button[aria-label*="Bahasa Indonesia"]');
    expect(switchBtn).toBeDefined();

    await act(async () => {
      (switchBtn as HTMLButtonElement).click();
    });
    await flush();

    expect(router.state.location.href).toBe(
      "/id/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder"
    );
    expect(container.querySelector('[data-focused-skill="true"]')?.getAttribute("data-skill-row")).toBe(
      "num-div-remainder"
    );
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("shows localized recovery for invalid params and removed skills in ID", async () => {
    await mountAt("/id/training?curriculum=KURIKULUM_MERDEKA&grade=1&skill=num-div-remainder", "id");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(
      resources.id.training.recovery.gradeMismatch
        .replace("{{actualGrade}}", "3")
        .replace("{{requestedGrade}}", "1")
    );
    expect(container.querySelector('[data-focused-skill="true"]')).toBeNull();

    // Recovery action navigates to actual grade 3 and focuses num-div-remainder
    const recoverBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Division with Remainders")
    );
    expect(recoverBtn).toBeDefined();
    await act(async () => {
      recoverBtn!.click();
    });
    await flush();

    expect(container.querySelector('[data-focused-skill="true"]')?.getAttribute("data-skill-row")).toBe(
      "num-div-remainder"
    );
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
  });

  it("shows localized unavailable notice for removed skill in Academy lesson", async () => {
    await mountAt("/id/academy?lesson=g3-removed-l1", "id");

    await vi.waitFor(() => {
      const notices = Array.from(container.querySelectorAll('[role="status"]'));
      expect(
        notices.some(
          (notice) => notice.textContent === resources.id.academy.extraPracticeUnavailable
        )
      ).toBe(true);
    });
    const browseLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes(resources.id.academy.openTrainingCatalog)
    );
    expect(browseLink?.getAttribute("href")).toBe("/id/training");
  });

  it("guards Practice button against double activation", async () => {
    const startDef = makeDeferred<{
      sessionId: string;
      skillCode: string;
      skillName: string;
      questions: never[];
      answered: number;
      correct: number;
      starsEarned: number;
    }>();
    mocks.apiClient.startPracticeSession.mockReturnValue(startDef.promise);

    await mountAt("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder");

    const focusedRow = container.querySelector('[data-focused-skill="true"]')!;
    const practiceBtn = Array.from(focusedRow.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.training.practiceBtn)
    )!;

    await act(async () => {
      practiceBtn.click();
      practiceBtn.click();
    });

    expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledTimes(1);
    expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledWith(
      "num-div-remainder",
      "en",
      undefined,
      "KURIKULUM_MERDEKA",
      true
    );

    await act(async () => {
      startDef.reject(new ApiError(503, "unavailable"));
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.startError
    );
  });

  it("handles HOTS_WHEEL non-wheel skills on Academy & Training and shows recovery CTA", async () => {
    await mountAt("/en/academy?curriculum=HOTS_WHEEL&grade=3&lesson=g3-n10k-l6");

    await vi.waitFor(() => {
      const notices = Array.from(container.querySelectorAll('[role="status"]'));
      expect(
        notices.some((notice) => notice.textContent === resources.en.academy.contextCorrectedNotice)
      ).toBe(true);
    });

    const extraLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes(resources.en.academy.extraPractice)
    );
    expect(extraLink?.getAttribute("href")).toContain("curriculum=CHALLENGING_MATHS");
    expect(extraLink?.getAttribute("href")).toContain("grade=3");
    expect(extraLink?.getAttribute("href")).toContain("skill=wp-sum-difference");

    // Direct Training visit on HOTS_WHEEL recovers to CHALLENGING_MATHS instead of vanishing
    queryClient.clear();
    await mountAt("/en/training?curriculum=HOTS_WHEEL&grade=3&skill=wp-sum-difference");

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.curriculumMismatch.replace(
        "{{curriculum}}",
        "HOTS Constellation"
      )
    );
    const recoverBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Open Sum & Difference Model")
    );
    expect(recoverBtn).toBeDefined();
    await act(async () => {
      recoverBtn!.click();
    });
    await flush();

    expect(container.querySelector('[data-focused-skill="true"]')?.getAttribute("data-skill-row")).toBe(
      "wp-sum-difference"
    );
  });

  it("shows post-fetch recovery card when a ready skill is missing from the loaded track list", async () => {
    mocks.apiClient.getSkills.mockImplementation(async (curriculum: string, grade: number) => ({
      skills:
        curriculum === "ALL" && grade === 0
          ? SKILLS
          : SKILLS.filter(
              (sk) =>
                sk.code !== "num-div-remainder" &&
                sk.curricula.includes(curriculum) &&
                sk.grade === grade
            ),
    }));

    await mountAt("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder");

    expect(container.querySelector('[data-focused-skill="true"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.missingSkillInTrack
        .replace("{{skill}}", "Division with Remainders")
        .replace("{{curriculum}}", "Kurikulum Merdeka")
    );
    const fallbackBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Singapore Math MOE")
    );
    expect(fallbackBtn).toBeDefined();
  });

  it("surfaces localized recovery for JSON-parsed invalid query params (true, false, null, 1e500)", async () => {
    await mountAt("/en/training?curriculum=KURIKULUM_MERDEKA&grade=true&skill=num-div-remainder");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.invalidGrade.replace("{{grade}}", "true")
    );

    queryClient.clear();
    await mountAt("/en/training?curriculum=KURIKULUM_MERDEKA&grade=1e500&skill=num-div-remainder");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.invalidGrade.replace("{{grade}}", "Infinity")
    );

    queryClient.clear();
    await mountAt("/en/training?curriculum=false&grade=3&skill=num-div-remainder");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.invalidCurriculum.replace("{{curriculum}}", "false")
    );

    queryClient.clear();
    await mountAt("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=null");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.missingSkill.replace("{{skill}}", "null")
    );
  });

  it("ignores stale in-flight start and answer responses and clears open session on context change", async () => {
    const startDef = makeDeferred<{
      sessionId: string;
      skillCode: string;
      skillName: string;
      questions: AcademyLessonDetail["doAndLearn"][number]["question"][];
      answered: number;
      correct: number;
      starsEarned: number;
    }>();
    const submitDef = makeDeferred<{
      result: { isCorrect: boolean; workedSolution: null };
      session: {
        sessionId: string;
        skillCode: string;
        answered: number;
        correct: number;
        starsEarned: number;
      };
    }>();
    const sampleQ = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!
      .question;
    mocks.apiClient.startPracticeSession.mockReturnValueOnce(startDef.promise);
    mocks.apiClient.submitPracticeAnswer.mockReturnValueOnce(submitDef.promise);

    const { router, i18n } = await mountAt(
      "/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder"
    );
    mocks.setAppLocale.mockImplementationOnce(async (next: Locale) => {
      await i18n.changeLanguage(next);
    });

    const practiceBtn = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.en.training.practiceBtn))!;

    await act(async () => {
      practiceBtn.click();
    });

    // Switch locale before start resolves -> stale start must be ignored
    const switchBtn = container.querySelector('button[aria-label*="Bahasa Indonesia"]') as HTMLButtonElement;
    await act(async () => {
      switchBtn.click();
    });
    await flush();

    await act(async () => {
      startDef.resolve({
        sessionId: "stale-sess-1",
        skillCode: "num-div-remainder",
        skillName: "Division with Remainders",
        questions: [sampleQ],
        answered: 0,
        correct: 0,
        starsEarned: 0,
      });
    });
    await flush();

    expect(container.textContent).not.toContain("Question 1 of 1");
    expect(container.querySelector('[data-focused-skill="true"]')).not.toBeNull();

    // Now start a live session and navigate away while submit is in flight
    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
      sessionId: "live-sess-2",
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      questions: [sampleQ],
      answered: 0,
      correct: 0,
      starsEarned: 0,
    });
    const idPracticeBtn = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.id.training.practiceBtn))!;
    await act(async () => {
      idPracticeBtn.click();
    });
    await flush();

    expect(container.textContent).toContain("Soal 1 dari 1");
    const input = container.querySelector(
      'input[type="text"], input[inputmode="decimal"], input'
    ) as HTMLInputElement | null;
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submitBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.id.player.submitAnswer
    );
    expect(submitBtn).toBeDefined();
    await act(async () => {
      submitBtn!.click();
    });
    await flush();

    // Verify submitPracticeAnswer was actually fired BEFORE navigating away
    expect(mocks.apiClient.submitPracticeAnswer).toHaveBeenCalledWith(
      "live-sess-2",
      1,
      { answer: "2" },
      "id"
    );

    // Navigate to bare /en/training -> clears activeSession and discards stale answer
    await act(async () => {
      await router.navigate({ to: "/$locale/training", params: { locale: "en" } });
    });
    await flush();
    await act(async () => {
      submitDef.resolve({
        result: { isCorrect: true, workedSolution: null },
        session: {
          sessionId: "live-sess-2",
          skillCode: "num-div-remainder",
          answered: 1,
          correct: 1,
          starsEarned: 3,
        },
      });
    });
    await flush();

    expect(container.textContent).not.toContain("Soal 1 dari 1");
    expect(container.textContent).not.toContain("Question 1 of 1");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("uses URL as single source of truth when returning to bare /training and avoids extra queries on error", async () => {
    const { router } = await mountAt("/en/training");

    const g3Btn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Grade 3"
    )!;
    await act(async () => {
      g3Btn.click();
    });
    await flush();
    expect(router.state.location.href).toBe("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3");

    await act(async () => {
      await router.navigate({ to: "/$locale/training", params: { locale: "en" } });
    });
    await flush();
    // Back on bare /en/training -> default user grade 1, NOT sticky Grade 3
    expect(mocks.apiClient.getSkills).toHaveBeenLastCalledWith("KURIKULUM_MERDEKA", 1, "en");

    // Invalid curriculum without skill must NOT fetch allSkills
    mocks.apiClient.getSkills.mockClear();
    await mountAt("/en/training?curriculum=BAD_TRACK");
    expect(mocks.apiClient.getSkills).not.toHaveBeenCalled();

    // Curricula load error must NOT fire skillsQuery
    queryClient.clear();
    mocks.apiClient.getCurricula.mockRejectedValueOnce(new ApiError(503, "down"));
    mocks.apiClient.getSkills.mockClear();
    await mountAt("/en/training");
    expect(mocks.apiClient.getSkills).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.loadError
    );

    // Skill with no supported curriculum uses dedicated copy instead of blank curriculum name
    queryClient.clear();
    mocks.apiClient.getCurricula.mockImplementation(async () => ({ curricula: CURRICULA }));
    await mountAt("/en/training?skill=orphan-skill");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.recovery.noSupportedCurriculum.replace("{{skill}}", "orphan-skill")
    );
  });

  it("resets sticky topic filters when navigating to bare /training or another grade", async () => {
    const { router } = await mountAt("/en/training");

    const g3Btn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Grade 3"
    )!;
    await act(async () => {
      g3Btn.click();
    });
    await flush();

    // Pick Grade 3 topic in sidebar
    const topicBtn = Array.from(container.querySelectorAll("aside button")).find((b) =>
      b.textContent?.includes("Multiplication & Division")
    ) as HTMLButtonElement;
    await act(async () => {
      topicBtn.click();
    });
    await flush();
    expect(container.querySelector('[data-skill-row="num-div-remainder"]')).not.toBeNull();

    // Navigate to bare /en/training -> must show Grade 1 skills, NOT empty filter state
    await act(async () => {
      await router.navigate({ to: "/$locale/training", params: { locale: "en" } });
    });
    await flush();
    expect(container.textContent).not.toContain(resources.en.training.emptySkills);
    expect(container.querySelector('[data-skill-row="num-add-within-20"]')).not.toBeNull();
  });

  it("unlocks Practice immediately after switching locale while a prior start request is still pending", async () => {
    const staleStartDef = makeDeferred<{
      sessionId: string;
      skillCode: string;
      skillName: string;
      questions: AcademyLessonDetail["doAndLearn"][number]["question"][];
      answered: number;
      correct: number;
      starsEarned: number;
    }>();
    const sampleQ = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!
      .question;
    mocks.apiClient.startPracticeSession.mockReturnValueOnce(staleStartDef.promise);

    const { i18n } = await mountAt(
      "/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder"
    );
    mocks.setAppLocale.mockImplementationOnce(async (next: Locale) => {
      await i18n.changeLanguage(next);
    });

    const enPracticeBtn = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.en.training.practiceBtn))!;
    await act(async () => {
      enPracticeBtn.click();
    });

    // Switch locale BEFORE staleStartDef settles
    const switchBtn = container.querySelector('button[aria-label*="Bahasa Indonesia"]') as HTMLButtonElement;
    await act(async () => {
      switchBtn.click();
    });
    await flush();

    // ID Practice button must be enabled immediately even though EN start is still pending!
    const idPracticeBtn = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.id.training.practiceBtn)) as HTMLButtonElement;
    expect(idPracticeBtn.disabled).toBe(false);

    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
      sessionId: "fresh-id-session",
      skillCode: "num-div-remainder",
      skillName: "Pembagian dengan Sisa",
      questions: [sampleQ],
      answered: 0,
      correct: 0,
      starsEarned: 0,
    });
    await act(async () => {
      idPracticeBtn.click();
    });
    await flush();

    expect(container.textContent).toContain("Pembagian dengan Sisa");

    // Late resolution of abandoned EN start request must NOT replace the active ID session
    await act(async () => {
      staleStartDef.resolve({
        sessionId: "stale-en-session",
        skillCode: "num-div-remainder",
        skillName: "STALE_EN_SESSION",
        questions: [sampleQ],
        answered: 0,
        correct: 0,
        starsEarned: 0,
      });
    });
    await flush();

    expect(container.textContent).toContain("Pembagian dengan Sisa");
    expect(container.textContent).not.toContain("STALE_EN_SESSION");
  });

  it("shows noSupportedCurriculum (never blank actualGrade) for orphan skill with mismatched grade", async () => {
    for (const loc of ["en", "id"] as const) {
      queryClient.clear();
      await mountAt(`/${loc}/training?grade=1&skill=orphan-skill`, loc);
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        resources[loc].training.recovery.noSupportedCurriculum.replace("{{skill}}", "orphan-skill")
      );
    }
  });

  it("skips /api/v1/training/hots on standard tracks for dual-listed skills even when HOTS fails", async () => {
    mocks.apiClient.getHotsWheel.mockClear();
    mocks.apiClient.getHotsWheel.mockRejectedValue(new ApiError(503, "hots down"));

    await mountAt("/en/training?curriculum=SINGAPORE_MOE&grade=3&skill=wp-sum-difference");
    expect(mocks.apiClient.getHotsWheel).not.toHaveBeenCalled();
    expect(container.querySelector('[data-focused-skill="true"]')?.getAttribute("data-skill-row")).toBe(
      "wp-sum-difference"
    );

    queryClient.clear();
    await mountAt("/en/academy?curriculum=SINGAPORE_MOE&grade=3&lesson=g3-n10k-l6");
    expect(mocks.apiClient.getHotsWheel).not.toHaveBeenCalled();
    const extraLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes(resources.en.academy.extraPractice)
    );
    expect(extraLink?.getAttribute("href")).toContain("curriculum=SINGAPORE_MOE");
    expect(extraLink?.getAttribute("href")).toContain("skill=wp-sum-difference");
  });

  it("shows localized Academy hub invalid-grade notice with fallback grade and no warning when omitted", async () => {
    for (const loc of ["en", "id"] as const) {
      queryClient.clear();
      await mountAt(`/${loc}/academy?grade=99`, loc);
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        resources[loc].academy.invalidGradeNotice
          .replace("{{requestedGrade}}", "99")
          .replace("{{grade}}", "1")
      );

      queryClient.clear();
      await mountAt(`/${loc}/academy`, loc);
      expect(container.querySelector('[role="alert"]')).toBeNull();
    }
  });

  it("returns to the open question without stale mutation errors on close/reopen while preserving saved drafts", async () => {
    const twoQLesson: AcademyLessonDetail = {
      ...makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders"),
      doAndLearn: [
        makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!,
        {
          ...makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!,
          index: 2,
        },
      ],
    };
    const errDef = makeDeferred<AcademyLessonDetail>();
    mocks.apiClient.getAcademyLesson.mockResolvedValue(twoQLesson);
    mocks.apiClient.saveAcademyDraft.mockReturnValueOnce(errDef.promise);

    const { history } = await mountAt("/en/academy?grade=3&curriculum=KURIKULUM_MERDEKA&lesson=g3-md-l1");

    // Select Q2 and trigger a slow failing save
    const q2Btn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Question 2"
    )!;
    await act(async () => {
      q2Btn.click();
    });
    const input = container.querySelector("form input") as HTMLInputElement;
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "7");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.player.saveDraft
    )!;
    await act(async () => {
      saveBtn.click();
    });

    // Close lesson via Back to Topics before save rejects
    const backBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.academy.backToTopics
    )!;
    await act(async () => {
      backBtn.click();
    });
    await flush();

    // Late rejection must NOT return onto the reopened lesson
    await act(async () => {
      errDef.reject(new ApiError(503, "save failed"));
    });
    await flush();

    await act(async () => {
      history.back();
    });
    await flush();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    const reopenedQ2 = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Question 2"
    )!;
    expect(reopenedQ2.className).toContain("bg-[#6366F1]");

    // Saved draft cached on academy-lesson survives close/reopen
    const savedLesson: AcademyLessonDetail = {
      ...twoQLesson,
      doAndLearn: [
        twoQLesson.doAndLearn[0]!,
        { ...twoQLesson.doAndLearn[1]!, draftAnswer: { answer: "4" } },
      ],
    };
    mocks.apiClient.saveAcademyDraft.mockResolvedValueOnce(savedLesson);
    mocks.apiClient.getAcademyLesson.mockResolvedValue(savedLesson);
    queryClient.setQueryData(["academy-lesson", "stu-1", "g3-md-l1", "en"], savedLesson);
    await act(async () => {
      history.forward();
    });
    await flush();
    await act(async () => {
      history.back();
    });
    await flush();
    const reopenedInput = container.querySelector("form input") as HTMLInputElement;
    expect(reopenedInput?.value).toBe("4");
  });

  it("keeps the visible question in the address for reload and back", async () => {
    const base = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders");
    const items = [1, 2, 3].map((index) => ({ ...base.doAndLearn[0]!, index, solved: index === 1 }));
    mocks.apiClient.getAcademyLesson.mockResolvedValue({ ...base, doAndLearn: items });
    const { router, history } = await mountAt("/en/academy?grade=3&lesson=g3-md-l1");
    const question = () => (router.state.location.search as { question?: number }).question;
    const tab = (n: number) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === `Question ${n}`)!;
    const open = () => [1, 2, 3].find((n) => tab(n).className.includes("bg-[#6366F1]"));

    // Without a question in the link, the first unsolved one opens and is named.
    expect([open(), Number(question())]).toEqual([2, 2]);
    await act(async () => tab(3).click());
    await flush();
    expect([open(), Number(question())]).toEqual([3, 3]);
    await act(async () => history.back());
    await flush();
    expect([open(), Number(question())]).toEqual([2, 2]);
    expect(mocks.apiClient.getAcademyLesson).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("preserves curriculum through Academy navigation (delayed catalog: %s)", async (delayed) => {
    const catalog = makeDeferred<{ curricula: CurriculumSummary[] }>();
    if (delayed) mocks.apiClient.getCurricula.mockReturnValue(catalog.promise);
    const { router } = await mountAt(
      "/en/academy?grade=3&curriculum=KURIKULUM_MERDEKA&lesson=g3-md-l1&skill=tampered-skill"
    );

    const backBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.academy.backToTopics
    )!;
    await act(async () => {
      backBtn.click();
    });
    await flush();
    expect(router.state.location.href).toBe("/en/academy?curriculum=KURIKULUM_MERDEKA&grade=3");
    expect(router.state.location.href).not.toContain("tampered-skill");

    // Grade switch preserves validated curriculum
    const g1Btn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Grade 1"
    )!;
    await act(async () => {
      g1Btn.click();
    });
    await flush();
    expect(router.state.location.href).toBe("/en/academy?curriculum=KURIKULUM_MERDEKA&grade=1");

    // Open Lesson preserves validated curriculum
    const openBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.academy.openLesson
    )!;
    await act(async () => {
      openBtn.click();
    });
    await flush();
    expect(router.state.location.href).toBe(
      "/en/academy?curriculum=KURIKULUM_MERDEKA&grade=1&lesson=g1-wn-l1"
    );
    if (delayed) {
      await act(async () => catalog.resolve({ curricula: CURRICULA }));
      await flush();
    }
  });

  it("uses submitError for failed submitPracticeAnswer and keeps grade when switching through HOTS", async () => {
    const { router } = await mountAt("/en/training?curriculum=SINGAPORE_MOE&grade=3");

    // Switch into HOTS -> preserves grade=3 in URL while fetching all-grade wheel
    const hotsBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("HOTS Constellation")
    )!;
    await act(async () => {
      hotsBtn.click();
    });
    await flush();
    expect(router.state.location.href).toBe("/en/training?curriculum=HOTS_WHEEL&grade=3");
    expect(mocks.apiClient.getHotsWheel).toHaveBeenCalledWith("ALL", "en");

    // Switch back to Kurikulum Merdeka -> still on grade=3
    const merdekaBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Kurikulum Merdeka")
    )!;
    await act(async () => {
      merdekaBtn.click();
    });
    await flush();
    expect(router.state.location.href).toBe("/en/training?curriculum=KURIKULUM_MERDEKA&grade=3");

    // Verify submitError copy on failed answer submission
    const sampleQ = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!
      .question;
    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
      sessionId: "err-sess-1",
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      questions: [sampleQ],
      answered: 0,
      correct: 0,
      starsEarned: 0,
    });
    mocks.apiClient.submitPracticeAnswer.mockRejectedValueOnce(new ApiError(500, "boom"));

    const practiceBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.training.practiceBtn)
    )!;
    await act(async () => {
      practiceBtn.click();
    });
    await flush();

    const input = container.querySelector("form input") as HTMLInputElement;
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submitBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.player.submitAnswer
    )!;
    await act(async () => {
      submitBtn.click();
    });
    await flush();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.submitError
    );
    expect(container.querySelector('[role="alert"]')?.textContent).not.toBe(
      resources.en.training.startError
    );
  });

  it("confirms locale switch during unfinished active practice and skips warning for pending start or completed session", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const startDef = makeDeferred<{
      sessionId: string;
      skillCode: string;
      skillName: string;
      questions: AcademyLessonDetail["doAndLearn"][number]["question"][];
      answered: number;
      correct: number;
      starsEarned: number;
    }>();
    const sampleQ = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!
      .question;
    mocks.apiClient.startPracticeSession.mockReturnValueOnce(startDef.promise);

    const { router, i18n } = await mountAt(
      "/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder"
    );
    mocks.setAppLocale.mockImplementation(async (next: Locale) => {
      await i18n.changeLanguage(next);
    });

    // 1. Pending start (no active session yet) -> NO confirm warning
    const practiceBtn = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.en.training.practiceBtn))!;
    await act(async () => {
      practiceBtn.click();
    });
    const desktopSwitch = container.querySelector(
      'button[aria-label*="Bahasa Indonesia"]'
    ) as HTMLButtonElement;
    await act(async () => {
      desktopSwitch.click();
    });
    await flush();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/id/training");

    // 2. Active unfinished session -> cancel keeps language, URL, draft, and position
    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
      sessionId: "guard-sess-1",
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      questions: [sampleQ],
      answered: 0,
      correct: 0,
      starsEarned: 0,
    });
    const idPracticeBtn = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.id.training.practiceBtn))!;
    await act(async () => {
      idPracticeBtn.click();
    });
    await flush();

    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "9");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const idSwitch = container.querySelector(
      'button[aria-label*="English"]'
    ) as HTMLButtonElement;
    await act(async () => {
      idSwitch.click();
    });
    await flush();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenLastCalledWith(resources.id.training.leavePracticeConfirm);
    expect(i18n.language).toBe("id");
    expect(router.state.location.pathname).toBe("/id/training");
    expect((container.querySelector("input") as HTMLInputElement).value).toBe("9");

    // 3. Overflow menu control also respects confirm cancel
    const moreBtn = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${resources.id.common.nav.moreMenu}"]`
    );
    expect(moreBtn).toBeTruthy();
    await act(async () => {
      moreBtn!.click();
    });
    const overflowLangBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes(resources.id.common.language.label) && b.textContent.includes("English")
    );
    expect(overflowLangBtn).toBeTruthy();
    await act(async () => {
      overflowLangBtn!.click();
    });
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(router.state.location.pathname).toBe("/id/training");

    // 4. Confirming switches locale and clears session
    confirmSpy.mockReturnValue(true);
    await act(async () => {
      idSwitch.click();
    });
    await flush();
    expect(i18n.language).toBe("en");
    expect(router.state.location.href).toBe(
      "/en/training?curriculum=KURIKULUM_MERDEKA&grade=3&skill=num-div-remainder"
    );

    // 5. Completed session (last question graded) -> NO confirm warning
    confirmSpy.mockClear();
    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
      sessionId: "done-sess-1",
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      questions: [sampleQ],
      answered: 0,
      correct: 0,
      starsEarned: 0,
    });
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: { isCorrect: true, workedSolution: null },
      session: {
        sessionId: "done-sess-1",
        skillCode: "num-div-remainder",
        answered: 1,
        correct: 1,
        starsEarned: 3,
      },
    });
    const enPracticeAgain = Array.from(
      container.querySelector('[data-focused-skill="true"]')!.querySelectorAll("button")
    ).find((b) => b.textContent?.includes(resources.en.training.practiceBtn))!;
    await act(async () => {
      enPracticeAgain.click();
    });
    await flush();
    const doneInput = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(doneInput, "2");
      doneInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const doneSubmit = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.player.submitAnswer
    )!;
    await act(async () => {
      doneSubmit.click();
    });
    await flush();
    const switchAfterDone = container.querySelector(
      'button[aria-label*="Bahasa Indonesia"]'
    ) as HTMLButtonElement;
    await act(async () => {
      switchAfterDone.click();
    });
    await flush();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/id/training");
  });

  it.each(["en", "id"] as const)(
    "hides PlanetLogi Avg when null and renders it when a numeric value is provided (%s)",
    async (locale) => {
      const nullSkill: SkillView = {
        ...SKILLS[1]!, // num-div-remainder: 8/10 (80% MASTERY)
        nationalAvgPct: null,
      };
      const numericSkill: SkillView = {
        ...SKILLS[2]!, // geo-area-perimeter-rect: 0/0 (0% INCOMPLETE)
        nationalAvgPct: 76,
      };
      mocks.apiClient.getSkills.mockResolvedValue({ skills: [nullSkill, numericSkill] });

      const { router } = await mountAt(
        `/${locale}/training?curriculum=SINGAPORE_MOE&grade=3`,
        locale
      );
      expect(router.state.location.pathname).toBe(`/${locale}/training`);

      const profBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(resources[locale].training.modeProficiency)
      );
      expect(profBtn).toBeTruthy();
      await act(async () => {
        profBtn!.click();
      });
      await flush();

      const nullRow = container.querySelector('[data-skill-row="num-div-remainder"]');
      const numericRow = container.querySelector('[data-skill-row="geo-area-perimeter-rect"]');
      expect(nullRow).toBeTruthy();
      expect(numericRow).toBeTruthy();

      const expectedPrefix =
        locale === "en" ? "PlanetLogi Avg:" : "Rata-rata PlanetLogi:";
      const expectedOwnPrefix =
        locale === "en" ? "Your Proficiency: 80% (8 of 10 correct)" : "Kemahiranmu: 80% (8 dari 10 benar)";

      expect(nullRow!.textContent).not.toContain(expectedPrefix);
      expect(nullRow!.textContent).not.toContain("•");
      expect(nullRow!.textContent).toContain(expectedOwnPrefix);

      expect(numericRow!.textContent).toContain(`${expectedPrefix} 76%`);
      expect(numericRow!.textContent).toContain("•");
      expect(numericRow!.textContent).toContain(resources[locale].training.unassessed);
      expect(numericRow!.textContent).not.toContain("0%");
    }
  );

  it.each(["en", "id"] as const)(
    "auto-starts an independent mastery check from the lesson CTA and keeps guided help reachable (%s)",
    async (locale) => {
      const sampleQ = {
        ...makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!.question,
        hints: ["Legacy mastery hint."],
        stagedHints: ["Staged mastery hint one.", "Staged mastery hint two."],
      };
      mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
        sessionId: "mastery-sess-1",
        skillCode: "num-div-remainder",
        skillName: "Division with Remainders",
        questions: [sampleQ],
        answered: 0,
        correct: 0,
        starsEarned: 0,
      });

      await mountAt(
        `/${locale}/training?curriculum=SINGAPORE_MOE&grade=3&skill=num-div-remainder&mode=mastery-check`,
        locale
      );
      await flush();

      expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledTimes(1);
      expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledWith(
        "num-div-remainder",
        locale,
        undefined,
        "SINGAPORE_MOE",
        false
      );
      expect(container.textContent).toContain(resources[locale].training.masteryCheck.title);
      expect(container.textContent).toContain(
        resources[locale].training.masteryCheck.activeNote
      );
      const backLink = Array.from(container.querySelectorAll("a")).find((a) =>
        a.textContent?.includes(resources[locale].training.masteryCheck.backToGuided)
      );
      expect(backLink).toBeDefined();
      expect(backLink!.getAttribute("href")).toContain(`/${locale}/academy`);
      expect(backLink!.getAttribute("href")).toContain("curriculum=SINGAPORE_MOE");
      expect(backLink!.getAttribute("href")).toContain("lesson=g3-md-l1");
      expect(backLink!.className).toContain("min-h-11");
      const hintLabels = Array.from(container.querySelectorAll("button")).map((button) =>
        button.textContent?.trim()
      );
      expect(hintLabels).not.toContain(resources[locale].player.hint);
      expect(hintLabels).not.toContain(resources[locale].player.nextHint);
      expect(container.textContent).not.toContain(sampleQ.stagedHints[0]);
      expect(container.textContent).not.toContain(sampleQ.hints[0]);
    }
  );

  it("blocks review during submission and skips answers submitted before returning from review", async () => {
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
    const base = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders").doAndLearn[0]!.question;
    const questions = [base, { ...base, id: "q-2", stem: "Question two" }, { ...base, id: "q-3", stem: "Question three" }];
    const sessionId = "out-of-order";
    mocks.apiClient.getActivePracticeSession.mockResolvedValueOnce({
      sessionId, skillCode: "num-div-remainder", skillName: "Remainders", questions,
      answered: 0, answeredIndexes: [], correct: 0, starsEarned: 0,
    });
    let finishThird!: () => void;
    const thirdPending = new Promise<void>((resolve) => { finishThird = resolve; });
    mocks.apiClient.submitPracticeAnswer.mockImplementation(async (_session, index) => {
      if (index === 3) await thirdPending;
      return {
        result: { isCorrect: true, workedSolution: null },
        session: { sessionId, answered: index === 1 ? 1 : index === 3 ? 2 : 3, correct: 1, starsEarned: 0 },
      };
    });
    const review = (answered: number[]) => ({
      sessionId, skillCode: "num-div-remainder", skillName: "Remainders", answered: answered.length,
      correct: answered.length, starsEarned: 0, totalQuestions: 3, bookmarkedIndexes: [],
      items: questions.map((question, i) => ({ questionIndex: i + 1, question, bookmarked: false, answered: answered.includes(i + 1), isCorrect: true })),
    });
    mocks.apiClient.getPracticeReview.mockResolvedValueOnce(review([1])).mockResolvedValueOnce(review([1, 3])).mockResolvedValue(review([1, 2, 3]));
    await mountAt("/en/training");
    const click = async (button: HTMLButtonElement) => { expect(button).toBeDefined(); await act(async () => button.click()); await flush(); };
    const button = (label: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes(label))!;
    const answer = async () => {
      const input = container.querySelector("form input") as HTMLInputElement;
      expect(input).not.toBeNull();
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "2");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await click(button(resources.en.player.submitAnswer));
    };
    await click(button("Continue"));
    await answer();
    await click(button(resources.en.training.bookmark.reviewBtn.replace("{{count}}", "0")));
    let resumes = Array.from(container.querySelectorAll("button")).filter((b) => b.textContent?.trim() === resources.en.training.bookmark.resumeQuestionBtn);
    await click(resumes[1]!);
    expect(container.textContent).toContain("Question three");
    await answer();
    const reviewButton = button(resources.en.training.bookmark.reviewBtn.replace("{{count}}", "0"));
    expect(reviewButton.disabled).toBe(true);
    expect(button(resources.en.training.backToSkills).disabled).toBe(true);
    await act(async () => reviewButton.click());
    expect(mocks.apiClient.getPracticeReview).toHaveBeenCalledTimes(1);
    await act(async () => finishThird());
    await flush();
    expect(reviewButton.disabled).toBe(false);
    await click(reviewButton);
    expect(mocks.apiClient.getPracticeReview).toHaveBeenCalledTimes(2);
    resumes = Array.from(container.querySelectorAll("button")).filter((b) => b.textContent?.trim() === resources.en.training.bookmark.resumeQuestionBtn);
    await click(resumes[0]!);
    expect(container.textContent).toContain("Question two");
    await answer();
    await click(button(resources.en.player.nextQuestion));
    expect(mocks.apiClient.submitPracticeAnswer.mock.calls.map((call) => call[1])).toEqual([1, 3, 2]);
    expect(container.textContent).toContain(resources.en.training.bookmark.reviewTitle);
    expect(container.querySelector("form input")).toBeNull();
  });

  it("keeps the mastery result summary after grading, opening Review, and resuming an unanswered question", async () => {
    const lesson = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders");
    const firstQ = lesson.doAndLearn[0]!.question;
    const secondQ = {
      ...firstQ,
      id: "q-2",
      seed: 2,
      stem: "2 + 2 = ?",
      ttsText: "2 plus 2 equals?",
    };
    mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
      sessionId: "mastery-resume-1",
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      questions: [firstQ, secondQ],
      answered: 0,
      correct: 0,
      starsEarned: 0,
    });
    mocks.apiClient.submitPracticeAnswer.mockResolvedValueOnce({
      result: { isCorrect: true, workedSolution: null },
      session: {
        sessionId: "mastery-resume-1",
        skillCode: "num-div-remainder",
        answered: 1,
        correct: 1,
        starsEarned: 3,
      },
    });
    mocks.apiClient.getPracticeReview.mockResolvedValueOnce({
      sessionId: "mastery-resume-1",
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      answered: 1,
      correct: 1,
      starsEarned: 3,
      totalQuestions: 2,
      bookmarkedIndexes: [],
      items: [
        {
          questionIndex: 1,
          question: firstQ,
          bookmarked: false,
          answered: true,
          isCorrect: true,
          submittedAnswer: { answer: "2" },
        },
        {
          questionIndex: 2,
          question: secondQ,
          bookmarked: false,
          answered: false,
        },
      ],
    });

    await mountAt(
      "/en/training?curriculum=SINGAPORE_MOE&grade=3&skill=num-div-remainder&mode=mastery-check"
    );
    await flush();

    const input = container.querySelector("form input") as HTMLInputElement;
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submitBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.player.submitAnswer
    )!;
    await act(async () => {
      submitBtn.click();
    });
    await flush();
    expect(container.textContent).toContain(
      resources.en.training.masteryCheck.result
        .replace("{{correct}}", "1")
        .replace("{{answered}}", "1")
    );

    const reviewBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(
        resources.en.training.bookmark.reviewBtn.replace("{{count}}", "0")
      )
    )!;
    expect(reviewBtn).toBeDefined();
    await act(async () => {
      reviewBtn.click();
    });
    await flush();

    const resumeBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.training.bookmark.resumeQuestionBtn
    )!;
    expect(resumeBtn).toBeDefined();
    await act(async () => {
      resumeBtn.click();
    });
    await flush();

    expect(container.textContent).toContain(secondQ.stem);
    expect(container.textContent).toContain(
      resources.en.training.masteryCheck.result
        .replace("{{correct}}", "1")
        .replace("{{answered}}", "1")
    );
  });

  it.each(["en", "id"] as const)(
    "never shows a fake 0%% Training mastery value for an unassessed skill (%s)",
    async (locale) => {
      await mountAt(`/${locale}/training?curriculum=SINGAPORE_MOE&grade=3`, locale);

      const row = container.querySelector('[data-skill-row="geo-area-perimeter-rect"]');
      expect(row).toBeTruthy();
      expect(row!.textContent).toContain(resources[locale].training.masteryLabel);
      expect(row!.textContent).toContain(resources[locale].training.unassessed);
      expect(row!.textContent).not.toContain("0%");
      expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
    }
  );

  it.each(["en", "id"] as const)(
    "gives the pre-start backToGuided link a visible focus ring (%s)",
    async (locale) => {
      mocks.apiClient.startPracticeSession.mockReturnValueOnce(
        new Promise<never>(() => {})
      );

      await mountAt(
        `/${locale}/training?curriculum=SINGAPORE_MOE&grade=3&skill=num-div-remainder&mode=mastery-check`,
        locale
      );
      await flush();

      const banner = container.querySelector('[data-testid="mastery-check-banner"]');
      expect(banner).not.toBeNull();
      const backLink = Array.from(banner!.querySelectorAll("a")).find((a) =>
        a.textContent?.includes(resources[locale].training.masteryCheck.backToGuided)
      );
      expect(backLink).toBeDefined();
      expect(backLink!.className).toContain("focus-visible:outline-none");
      expect(backLink!.className).toContain("focus-visible:ring-2");
      expect(backLink!.className).toContain("focus-visible:ring-[#22D3EE]");
    }
  );

  it("auto-starts mastery check with all difficulties even when a saved difficulty exists", async () => {
    window.localStorage.setItem("pl_training_difficulty", "hard");
    try {
      const sampleQ = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders")
        .doAndLearn[0]!.question;
      mocks.apiClient.startPracticeSession.mockResolvedValueOnce({
        sessionId: "mastery-sess-all",
        skillCode: "num-div-remainder",
        skillName: "Division with Remainders",
        questions: [sampleQ],
        answered: 0,
        correct: 0,
        starsEarned: 0,
      });

      await mountAt(
        "/en/training?curriculum=SINGAPORE_MOE&grade=3&skill=num-div-remainder&mode=mastery-check"
      );
      await flush();

      expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledTimes(1);
      expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledWith(
        "num-div-remainder",
        "en",
        undefined,
        "SINGAPORE_MOE",
        false
      );
    } finally {
      window.localStorage.removeItem("pl_training_difficulty");
    }
  });

  it.each(["en", "id"] as const)(
    "allows retrying a failed mastery-check auto-start in place without leaving the page (%s)",
    async (locale) => {
      const sampleQ = makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders")
        .doAndLearn[0]!.question;
      mocks.apiClient.startPracticeSession
        .mockRejectedValueOnce(new ApiError(503, "unavailable"))
        .mockResolvedValueOnce({
          sessionId: "mastery-retry-1",
          skillCode: "num-div-remainder",
          skillName: "Division with Remainders",
          questions: [sampleQ],
          answered: 0,
          correct: 0,
          starsEarned: 0,
        });

      const { router } = await mountAt(
        `/${locale}/training?curriculum=SINGAPORE_MOE&grade=3&skill=num-div-remainder&mode=mastery-check`,
        locale
      );
      await flush();

      expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        resources[locale].training.startError
      );
      expect(router.state.location.href).toContain("mode=mastery-check");

      const retryBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === resources[locale].common.common.retry
      );
      expect(retryBtn).toBeDefined();

      await act(async () => {
        retryBtn!.click();
      });
      await flush();

      expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledTimes(2);
      expect(mocks.apiClient.startPracticeSession).toHaveBeenLastCalledWith(
        "num-div-remainder",
        locale,
        undefined,
        "SINGAPORE_MOE",
        false
      );
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(container.querySelector('[data-testid="mastery-check-active"]')).not.toBeNull();
      expect(router.state.location.href).toContain("mode=mastery-check");
    }
  );
});
