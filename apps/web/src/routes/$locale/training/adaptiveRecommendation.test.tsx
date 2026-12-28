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
  type CurriculumSummary,
  type PracticeSession,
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
];

const SKILL: SkillView = {
  code: "num-add-within-20",
  name: "Addition within 20",
  grade: 1,
  topicCode: "whole-numbers",
  topicName: "Whole Numbers",
  curricula: ["SINGAPORE_MOE"],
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
};

const QUESTION: RenderedQuestion = {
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
};

function makeSession(recommendation: NonNullable<PracticeSession["recommendation"]>): PracticeSession {
  return {
    sessionId: "sess-adaptive-1",
    skillCode: "num-add-within-20",
    skillName: "Addition within 20",
    questions: [QUESTION],
    answered: 0,
    correct: 0,
    starsEarned: 0,
    bookmarkedIndexes: [],
    recommendation,
  };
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
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([trainingRoute, academyRoute])]),
    history,
  });
  return router;
}

describe("Training adaptive recommendation UI (Issue #120)", () => {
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
    mocks.apiClient.getSkills.mockResolvedValue({ skills: [SKILL] });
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
    mocks.apiClient.bookmarkPracticeQuestion.mockResolvedValue({ bookmarkedIndexes: [] });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function mountAndStart(locale: Locale, session: PracticeSession, query = "") {
    mocks.apiClient.startPracticeSession.mockResolvedValue(session);
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: Object.keys(resources.en),
      defaultNS: "training",
      interpolation: { escapeValue: false },
    });
    const router = makeTestRouter(
      `/${locale}/training?curriculum=SINGAPORE_MOE&grade=1&skill=num-add-within-20${query}`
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
    const practiceBtn = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(`${resources[locale].training.practiceBtn} →`)
    );
    expect(practiceBtn).toBeDefined();
    await act(async () => {
      practiceBtn!.click();
    });
    await flush();
  }

  it("renders the localized EN recommendation reason", async () => {
    const recommendation = {
      reason: "STRUGGLING_EASIER" as const,
      difficulty: 1,
      adjusted: true,
      tutorialHint: false,
    };
    await mountAndStart("en", makeSession(recommendation));

    const card = container.querySelector('[data-testid="practice-recommendation"]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain(
      resources.en.training.recommendation.reason.STRUGGLING_EASIER
    );
    expect(card!.textContent).toContain(resources.en.training.recommendation.label);
    expect(card!.textContent).not.toContain(
      resources.en.training.recommendation.tutorialHint
    );
    expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledWith(
      "num-add-within-20",
      "en",
      undefined,
      "SINGAPORE_MOE",
      true
    );
  });

  it("renders the localized ID recommendation reason and tutorial link hint", async () => {
    const recommendation = {
      reason: "SINGLE_LEVEL" as const,
      difficulty: 1,
      adjusted: false,
      tutorialHint: true,
      tutorialLessonCode: "g1-wn-l1",
    };
    await mountAndStart("id", makeSession(recommendation), "&difficulty=easy");

    const card = container.querySelector('[data-testid="practice-recommendation"]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain(
      resources.id.training.recommendation.reason.SINGLE_LEVEL
    );
    expect(card!.textContent).toContain(resources.id.training.recommendation.tutorialHint);

    const tutorialLink = card!.querySelector("a");
    expect(tutorialLink).not.toBeNull();
    const href = tutorialLink!.getAttribute("href") ?? "";
    expect(href).toContain("/id/academy");
    expect(href).toContain("lesson=g1-wn-l1");
    expect(tutorialLink!.textContent).toContain(resources.id.training.tutorialBtn);

    expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledWith(
      "num-add-within-20",
      "id",
      "easy",
      "SINGAPORE_MOE",
      true
    );
  });
});
