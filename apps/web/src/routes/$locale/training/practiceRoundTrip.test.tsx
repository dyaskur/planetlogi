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
  type HOTSQuadrant,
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
    getSkills: vi.fn(),
    getHotsWheel: vi.fn(),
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
  setAppLocale: vi.fn(async () => {}),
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
    nationalAvgPct: 82,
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
    nationalAvgPct: 64,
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
    nationalAvgPct: 69,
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
    nationalAvgPct: 58,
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
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    mocks.apiClient.getNotifications.mockResolvedValue({ items: [] });
    mocks.apiClient.getBonusGift.mockResolvedValue({ claimed: true, rewardAc: 2 });
    mocks.apiClient.getCurricula.mockImplementation(async () => ({ curricula: CURRICULA }));
    mocks.apiClient.getSkills.mockImplementation(async (curriculum: string, grade: number) => ({
      skills: SKILLS.filter(
        (sk) =>
          (curriculum === "ALL" || sk.curricula.includes(curriculum)) &&
          (grade === 0 || sk.grade === grade)
      ),
    }));
    mocks.apiClient.getHotsWheel.mockImplementation(async (): Promise<{ quadrants: HOTSQuadrant[] }> => ({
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
    }));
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
      if (code === "g3-removed-l1") {
        return makeLesson("g3-removed-l1", "deleted-skill-999", 3, "Removed Skill Lesson");
      }
      throw new ApiError(404, "lesson not found");
    });
    mocks.apiClient.startPracticeSession.mockReset();
    mocks.setAppLocale.mockClear();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function mountAt(initialEntry: string, locale: Locale = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: ["training", "academy", "common", "social", "auth"],
      defaultNS: "training",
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

  it("keeps ordinary Training visits clean without fetching all skills or focusing a row", async () => {
    await mountAt("/en/training");

    expect(container.querySelector('[data-focused-skill="true"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(mocks.apiClient.getSkills).toHaveBeenCalledWith("SINGAPORE_MOE", 1, "en");
    expect(mocks.apiClient.getSkills).not.toHaveBeenCalledWith("ALL", 0, "en");
    expect(mocks.apiClient.startPracticeSession).not.toHaveBeenCalled();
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

    const notice = container.querySelector('[role="status"]');
    expect(notice?.textContent).toBe(resources.en.academy.contextCorrectedNotice);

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

    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      resources.id.academy.extraPracticeUnavailable
    );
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
    expect(mocks.apiClient.startPracticeSession).toHaveBeenCalledWith("num-div-remainder", "en");

    await act(async () => {
      startDef.reject(new ApiError(503, "unavailable"));
    });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en.training.startError
    );
  });
});
