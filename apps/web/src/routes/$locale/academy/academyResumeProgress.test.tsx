// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useParams,
} from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { normalizeLocale, resources, type Locale } from "@planetlogi/i18n";
import type {
  AcademyLessonDetail,
  AcademyTopicsResponse,
  AcademyTopicSummary,
  SkillView,
} from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAcademySearch } from "../training/practiceContext";
import { SpaceAcademyPage } from "./SpaceAcademyPage";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getAcademyTopics: vi.fn(),
    getAcademyLesson: vi.fn(),
    getCurricula: vi.fn(),
    getSkills: vi.fn(),
    getHotsWheel: vi.fn(),
    saveAcademyDraft: vi.fn(),
    checkAcademyAnswer: vi.fn(),
    toggleAcademySelfCheck: vi.fn(),
    retryAcademyScroll: vi.fn(),
  },
  authState: {
    user: { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 3 } as {
      id: string;
      role: string;
      displayName: string;
      grade: number;
    } | null,
    openLoginModal: vi.fn(),
  },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  currentSessionGeneration: () => 1,
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

async function flush(times = 8) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["academy", "common", "player", "training"],
    defaultNS: "academy",
  });
  return i18n;
}

function makeRouter(initialUrl: string) {
  const rootRoute = createRootRoute();
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$locale",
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
  return createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([academyRoute])]),
    history: createMemoryHistory({ initialEntries: [initialUrl] }),
  });
}

function makeLessonDetail(code: string): AcademyLessonDetail {
  return {
    code,
    topicCode: "g3-mul-div",
    title: "Remainders",
    ageBand: "8-10",
    skillCode: "num-div-remainder",
    storyVideoTitle: "Story",
    conceptVideoTitle: "Concept",
    completionPct: 25,
    scrollEarned: false,
    doAndLearn: [1, 2, 3, 4].map((index) => ({
      index,
      question: {
        id: `q-${index}`,
        templateCode: "g3_div_with_remainder",
        seed: index,
        skillCode: "num-div-remainder",
        skillName: "Remainders",
        curriculumCode: "SINGAPORE_MOE",
        grade: 3,
        difficulty: 3,
        inputType: "single_numeric",
        locale: "en",
        stem: `${index} + 1 = ?`,
        ttsText: `${index} plus 1`,
        hints: [],
      },
      solved: false,
      lastWrong: false,
    })),
    selfCheck: [{ key: "c1", label: "I can solve it", checked: false }],
  };
}

function makeTopics(overrides?: Partial<AcademyTopicsResponse>): AcademyTopicsResponse {
  const topics: AcademyTopicSummary[] = [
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
  ];
  return {
    topics,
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
      updatedAt: "2026-12-28T06:00:00Z",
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

describe("Space Academy resume and skill progress (#114)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0, retry: false } },
    });
    mocks.authState.user = { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 3 };
    mocks.apiClient.getAcademyTopics.mockReset();
    mocks.apiClient.getAcademyLesson.mockReset();
    mocks.apiClient.getCurricula.mockReset();
    mocks.apiClient.getSkills.mockReset();
    mocks.apiClient.getHotsWheel.mockReset();
    mocks.apiClient.saveAcademyDraft.mockReset();
    mocks.apiClient.checkAcademyAnswer.mockReset();
    mocks.apiClient.toggleAcademySelfCheck.mockReset();
    mocks.apiClient.retryAcademyScroll.mockReset();
    mocks.apiClient.getCurricula.mockResolvedValue({ curricula: [] });
    mocks.apiClient.getSkills.mockResolvedValue({ skills: [] });
    mocks.apiClient.getHotsWheel.mockResolvedValue({ quadrants: [] });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function renderAt(initialUrl: string, locale: Locale) {
    const i18n = await makeI18n(locale);
    const router = makeRouter(initialUrl);
    await act(async () => {
      await router.load();
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
    return { router, i18n };
  }

  it.each(["en", "id"] as const)(
    "renders one bounded batch request, resume metadata, and separated skill progress (%s)",
    async (locale) => {
      mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());

      const { router } = await renderAt(`/${locale}/academy?grade=3`, locale);
      const panel = container.querySelector('[data-testid="academy-progress-resume"]');
      expect(panel).not.toBeNull();
      expect(panel!.textContent).toContain(resources[locale].academy.resume.title);
      expect(panel!.textContent).toContain("Remainders");

      const continueLink = Array.from(container.querySelectorAll("a")).find(
        (a) => a.textContent?.trim() === resources[locale].academy.resume.continueLesson
      );
      expect(continueLink).toBeDefined();
      expect(continueLink!.getAttribute("href")).toContain("lesson=g3-md-l1");
      expect(continueLink!.getAttribute("href")).toContain("question=2");
      expect(continueLink!.className).toContain("min-h-11");

      const startedSkill = container.querySelector(
        '[data-skill-progress="num-div-remainder"]'
      );
      const unstartedSkill = container.querySelector(
        '[data-skill-progress="num-div-facts"]'
      );
      expect(startedSkill?.textContent).toContain("Division with Remainders");
      expect(startedSkill?.textContent).toContain("25%");
      expect(unstartedSkill?.textContent).toContain(
        resources[locale].academy.skillProgress.unassessed
      );
      expect(unstartedSkill?.textContent).not.toContain("0%");
      expect(unstartedSkill?.textContent).not.toContain("0 of");
      expect(container.textContent).toContain(
        resources[locale].academy.skillProgress.separateNote
      );

      expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledTimes(1);
      expect(mocks.apiClient.getAcademyLesson).not.toHaveBeenCalled();
      expect(router.state.location.pathname).toBe(`/${locale}/academy`);
    }
  );

  it("lists three skills below the lessons until the child asks for all", async () => {
    const base = makeTopics();
    const [worked, fresh] = base.skillProgress!;
    const skillProgress = [
      ...Array.from({ length: 35 }, (_, i) => ({ ...fresh!, skillCode: `fresh-${i}`, skillName: `Fresh ${i}` })),
      worked!,
    ];
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ ...base, skillProgress });
    await renderAt("/en/academy?grade=3", "en");
    const cards = () => [...container.querySelectorAll("[data-skill-progress]")];
    const buttons = () => [...container.querySelectorAll("button")].filter((b) => b.textContent === "View all skills (36)");

    expect(cards()).toHaveLength(3);
    expect(cards()[0]!.getAttribute("data-skill-progress")).toBe("num-div-remainder");
    const row = container.querySelector("[data-lesson-row]")!;
    expect(row.compareDocumentPosition(cards()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await act(async () => buttons()[0]!.click()); // the short way from the top of the page
    expect(cards()).toHaveLength(36);
    const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle.click());
    expect(cards()).toHaveLength(3);
  });

  it("describes the lesson to continue, not the totals of another grade", async () => {
    const base = makeTopics();
    base.topics[0]!.lessons[0]!.completionPct = 0;
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ ...base, resume: { ...base.resume!, grade: 5, completionPct: 0 } });
    await renderAt("/en/academy?grade=3", "en");
    const panel = container.querySelector('[data-testid="academy-progress-resume"]')!;
    expect(panel.querySelector('[data-testid="academy-resume-lesson"]')?.textContent).toBe("Grade 5 • In progress");
    expect(panel.textContent).not.toContain("of 2 completed");
    expect(container.querySelector('[data-lesson-row="g3-md-l1"]')?.textContent).not.toContain("0%");
  });

  it("links a started lesson row to the saved lesson and first unsolved question", async () => {
    mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLessonDetail("g3-md-l1"));

    const { router } = await renderAt("/en/academy?grade=3", "en");
    const row = container.querySelector('[data-lesson-row="g3-md-l1"]');
    expect(row).not.toBeNull();
    const openBtn = Array.from(row!.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === resources.en.academy.openLesson
    )!;
    expect(openBtn.className).toContain("min-h-11");
    await act(async () => {
      openBtn.click();
    });
    await flush();

    expect(router.state.location.pathname).toBe("/en/academy");
    expect(router.state.location.search).toMatchObject({
      grade: 3,
      lesson: "g3-md-l1",
      question: 2,
    });
    expect(mocks.apiClient.getAcademyLesson).toHaveBeenCalledTimes(1);
    expect(mocks.apiClient.getAcademyLesson).toHaveBeenCalledWith("g3-md-l1", "en");
    const q2Btn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Question 2"
    )!;
    expect(q2Btn.className).toContain("bg-[#6366F1]");
  });

  it.each([
    ["the question in the address", "&question=2", "2"],
    ["the first unsolved question", "", "1"],
  ])("opens %s when the address changes while the lesson loads", async (_name, query, expected) => {
    let resolveLesson!: (value: AcademyLessonDetail) => void;
    mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());
    mocks.apiClient.getAcademyLesson.mockReturnValue(
      new Promise<AcademyLessonDetail>((resolve) => {
        resolveLesson = resolve;
      })
    );
    const { router } = await renderAt("/en/academy?grade=3&lesson=g3-md-l1", "en");
    if (query) {
      await act(async () => {
        await router.navigate({ to: `/en/academy?grade=3&lesson=g3-md-l1${query}` as never });
      });
    }
    await act(async () => {
      resolveLesson(makeLessonDetail("g3-md-l1"));
    });
    await flush();

    expect(container.textContent).toContain(`${expected} + 1 = ?`);
    expect(String((router.state.location.search as { question?: unknown }).question)).toBe(expected);
  });

  it("focuses the self-check again when the browser goes back to it", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLessonDetail("g3-md-l1"));
    const { router } = await renderAt("/en/academy?grade=3&lesson=g3-md-l1&step=SELF_CHECK", "en");
    const heading = document.activeElement;
    expect(heading?.tagName).toMatch(/^H\d$/);

    const tab = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === "Question 2");
    await act(async () => {
      tab!.focus();
      tab!.click();
    });
    await flush();
    expect(document.activeElement).not.toBe(heading);

    await act(async () => router.history.back());
    await flush();
    expect(document.activeElement).toBe(heading);
  });

  it("keeps question feedback and worked solution visible after answering without ?question=", async () => {
    const lesson = makeLessonDetail("g3-md-l1");
    const updatedLesson: AcademyLessonDetail = {
      ...lesson,
      doAndLearn: lesson.doAndLearn.map((item) =>
        item.index === 1
          ? {
              ...item,
              solved: true,
              draftAnswer: { answer: "2" },
              workedSolution: {
                correctAnswers: { answer: "2" },
                steps: [{ text: "1 + 1 = 2" }],
              },
            }
          : item
      ),
    };
    mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());
    mocks.apiClient.getAcademyLesson.mockResolvedValue(lesson);
    mocks.apiClient.checkAcademyAnswer.mockResolvedValue({
      result: {
        isCorrect: true,
        correctAnswers: { answer: "2" },
        workedSolution: updatedLesson.doAndLearn[0]!.workedSolution,
      },
      lesson: updatedLesson,
    });

    await renderAt("/en/academy?grade=3&lesson=g3-md-l1", "en");

    const input = container.querySelector("#ans-answer") as HTMLInputElement | null;
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const checkButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === resources.en.player.checkAnswer
    );
    expect(checkButton).toBeDefined();
    await act(async () => {
      checkButton!.click();
    });
    await flush();

    expect(mocks.apiClient.checkAcademyAnswer).toHaveBeenCalledWith(
      "g3-md-l1",
      1,
      { answer: "2" },
      "en"
    );
    expect(container.textContent).toContain(resources.en.player.correctBanner);
    expect(container.textContent).toContain(resources.en.player.workedSolution);
    expect(container.textContent).toContain("1 + 1 = 2");
    expect(container.textContent).toContain("1 + 1 = ?");
    expect(container.textContent).not.toContain("2 + 1 = ?");
    const q1Button = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Question 1"
    );
    expect(q1Button?.className).toContain("bg-[#6366F1]");
  });

  it("updates the hub resume target after saving a draft on another lesson", async () => {
    const initialTopics = makeTopics();
    const updatedTopics = makeTopics({
      resume: {
        ...initialTopics.resume!,
        lessonCode: "g3-md-l2",
        title: "Division Facts",
        skillCode: "num-div-facts",
        nextQuestionIndex: 1,
        completionPct: 25,
      },
    });
    mocks.apiClient.getAcademyTopics
      .mockResolvedValueOnce(initialTopics)
      .mockResolvedValue(updatedTopics);
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLessonDetail("g3-md-l2"));
    mocks.apiClient.saveAcademyDraft.mockResolvedValue(makeLessonDetail("g3-md-l2"));

    const { router } = await renderAt("/en/academy?grade=3", "en");
    const row = container.querySelector('[data-lesson-row="g3-md-l2"]');
    expect(row).not.toBeNull();
    const openBtn = Array.from(row!.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === resources.en.academy.openLesson
    );
    expect(openBtn).toBeDefined();
    await act(async () => {
      openBtn!.click();
    });
    await flush();

    expect(router.state.location.search).toMatchObject({ lesson: "g3-md-l2" });
    const saveButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === resources.en.player.saveDraft
    );
    expect(saveButton).toBeDefined();
    await act(async () => {
      saveButton!.click();
    });
    await flush();

    expect(mocks.apiClient.saveAcademyDraft).toHaveBeenCalledWith(
      "g3-md-l2",
      1,
      {},
      "en"
    );
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledTimes(2);

    const backButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === resources.en.academy.backToTopics
    );
    expect(backButton).toBeDefined();
    await act(async () => {
      backButton!.click();
    });
    await flush();

    const panel = container.querySelector('[data-testid="academy-progress-resume"]');
    expect(panel).not.toBeNull();
    expect(panel!.textContent).toContain("Division Facts");
    const continueLink = Array.from(panel!.querySelectorAll("a")).find(
      (link) => link.textContent?.trim() === resources.en.academy.resume.continueLesson
    );
    expect(continueLink).toBeDefined();
    expect(continueLink!.getAttribute("href")).toContain("lesson=g3-md-l2");
  });

  it.each(["en", "id"] as const)(
    "shows a friendly first-visit action without presenting missing evidence as 0%% (%s)",
    async (locale) => {
      mocks.apiClient.getAcademyTopics.mockResolvedValue(
        makeTopics({
          resume: null,
          progress: {
            lessonsTotal: 2,
            lessonsStarted: 0,
            lessonsCompleted: 0,
            scrollsEarned: 0,
            scrollsTotal: 2,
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
        })
      );

      await renderAt(`/${locale}/academy?grade=3`, locale);
      const panel = container.querySelector('[data-testid="academy-progress-first-visit"]');
      expect(panel).not.toBeNull();
      expect(panel!.textContent).toContain(resources[locale].academy.resume.firstVisitTitle);
      const startLink = Array.from(panel!.querySelectorAll("a")).find(
        (a) => a.textContent?.includes(resources[locale].academy.resume.firstVisitAction)
      );
      expect(startLink).toBeDefined();
      expect(startLink!.getAttribute("href")).toContain("lesson=g3-md-l1");
      expect(container.textContent).not.toContain("0%");
    }
  );

  it.each(["en", "id"] as const)(
    "shows a completed state when all started lessons are finished (%s)",
    async (locale) => {
      mocks.apiClient.getAcademyTopics.mockResolvedValue(
        makeTopics({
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
          skillProgress: [
            {
              skillCode: "num-div-remainder",
              skillName: "Division with Remainders",
              grade: 3,
              lessonsTotal: 1,
              lessonsStarted: 1,
              lessonsCompleted: 1,
              scrollsEarned: 1,
              scrollsTotal: 1,
              completionPct: 100,
              hasEvidence: true,
            },
          ],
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
        })
      );

      await renderAt(`/${locale}/academy?grade=3`, locale);
      const panel = container.querySelector('[data-testid="academy-progress-completed"]');
      expect(panel).not.toBeNull();
      expect(panel!.textContent).toContain(resources[locale].academy.resume.completedTitle);
      expect(panel!.textContent).toContain(
        resources[locale].academy.skillProgress.completionPct.replace("{{pct}}", "100")
      );
    }
  );

  it.each(["en", "id"] as const)(
    "shows an unavailable-data fallback when progress metadata is missing, never 0%% (%s)",
    async (locale) => {
      mocks.apiClient.getAcademyTopics.mockResolvedValue({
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
              },
            ],
          },
        ],
      });

      await renderAt(`/${locale}/academy?grade=3`, locale);
      const panel = container.querySelector('[data-testid="academy-progress-unavailable"]');
      expect(panel).not.toBeNull();
      expect(panel!.textContent).toContain(resources[locale].academy.resume.unavailableTitle);
      expect(container.textContent).not.toContain("0%");
      expect(container.querySelector('[data-testid="academy-skill-progress"]')).toBeNull();
    }
  );

  it.each(["en", "id"] as const)(
    "shows Academy completion and Training mastery as separate labeled values with unassessed state (%s)",
    async (locale) => {
      const masterySkill: SkillView = {
        code: "num-div-remainder",
        name: "Division with Remainders",
        grade: 3,
        topicCode: "mul-div",
        topicName: "Multiplication & Division",
        curricula: ["SINGAPORE_MOE"],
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
      };
      const unassessedSkill: SkillView = {
        ...masterySkill,
        code: "num-div-facts",
        name: "Division Facts",
        attemptsCount: 0,
        correctCount: 0,
        proficiencyPct: 0,
        proficiencyTier: "INCOMPLETE",
        bestSessionScore: 0,
        bestStars: 0,
      };
      mocks.apiClient.getSkills.mockResolvedValue({
        skills: [masterySkill, unassessedSkill],
      });
      mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());

      await renderAt(`/${locale}/academy?grade=3`, locale);

      const startedSkill = container.querySelector(
        '[data-skill-progress="num-div-remainder"]'
      );
      expect(startedSkill?.textContent).toContain(
        resources[locale].academy.skillProgress.completionPct.replace("{{pct}}", "25")
      );
      expect(startedSkill?.textContent).toContain(
        resources[locale].academy.skillProgress.trainingMasteryValue
          .replace("{{tier}}", resources[locale].common.proficiency.mastery)
          .replace("{{pct}}", "80")
          .replace("{{correct}}", "8")
          .replace("{{attempts}}", "10")
      );

      const unassessed = container.querySelector('[data-skill-progress="num-div-facts"]');
      expect(unassessed?.textContent).toContain(
        resources[locale].academy.skillProgress.trainingMasteryUnassessed
      );
      expect(unassessed?.textContent).not.toContain("0%");
      expect(
        container.querySelector('[data-testid="training-mastery-summary"]')?.textContent
      ).toContain(
        resources[locale].academy.resume.trainingMasterySummary
          .replace("{{mastered}}", "1")
          .replace("{{total}}", "2")
      );
      const checkLink = container.querySelector(
        'a[href*="mode=mastery-check"][href*="skill=num-div-remainder"]'
      );
      expect(checkLink).not.toBeNull();
      expect(checkLink?.className).toContain("min-h-11");
      expect(mocks.apiClient.getSkills).toHaveBeenCalledWith("ALL", 0, locale);
    }
  );

  it.each(["en", "id"] as const)(
    "renders a localized unavailable state instead of Not assessed yet when Training skills fail (%s)",
    async (locale) => {
      mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());
      mocks.apiClient.getSkills.mockRejectedValue(new Error("skills unavailable"));

      await renderAt(`/${locale}/academy?grade=3`, locale);

      const summary = container.querySelector('[data-testid="training-mastery-summary"]');
      expect(summary).not.toBeNull();
      expect(summary!.textContent).toContain(
        resources[locale].academy.resume.trainingMasteryUnavailable
      );
      expect(summary!.textContent).not.toContain(
        resources[locale].academy.resume.trainingMasteryUnassessed
      );

      const unavailableValues = container.querySelectorAll(
        '[data-testid="training-mastery-unavailable"]'
      );
      expect(unavailableValues.length).toBe(2);
      unavailableValues.forEach((value) => {
        expect(value.textContent).toContain(
          resources[locale].academy.skillProgress.trainingMasteryUnavailable
        );
      });
      expect(container.querySelector('[data-testid="training-mastery-unassessed"]')).toBeNull();
    }
  );

  it.each(["en", "id"] as const)(
    "shows a loading indicator instead of Not assessed yet while Training skills load (%s)",
    async (locale) => {
      let resolveSkills!: (value: { skills: SkillView[] }) => void;
      const pendingSkills = new Promise<{ skills: SkillView[] }>((resolve) => {
        resolveSkills = resolve;
      });
      mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());
      mocks.apiClient.getSkills.mockReturnValue(pendingSkills);

      await renderAt(`/${locale}/academy?grade=3`, locale);

      const summary = container.querySelector('[data-testid="training-mastery-summary"]');
      expect(summary).not.toBeNull();
      expect(summary!.textContent).toContain(resources[locale].academy.masteryCheck.loading);
      expect(summary!.textContent).not.toContain(
        resources[locale].academy.resume.trainingMasteryUnassessed
      );
      expect(container.querySelector('[data-testid="training-mastery-loading"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="training-mastery-unassessed"]')).toBeNull();

      await act(async () => {
        resolveSkills({ skills: [] });
      });
      await flush();
    }
  );

  it.each(["en", "id"] as const)(
    "preserves the active curriculum on independent mastery check links (%s)",
    async (locale) => {
      mocks.apiClient.getCurricula.mockResolvedValue({
        curricula: [
          {
            code: "SINGAPORE_MOE",
            name: "Singapore Math MOE",
            description: "CPA",
            skillCount: 2,
          },
        ],
      });
      mocks.apiClient.getAcademyTopics.mockResolvedValue(makeTopics());
      mocks.apiClient.getSkills.mockResolvedValue({ skills: [] });

      await renderAt(`/${locale}/academy?grade=3&curriculum=SINGAPORE_MOE`, locale);

      const checkLink = container.querySelector(
        'a[href*="mode=mastery-check"][href*="skill=num-div-remainder"]'
      );
      expect(checkLink).not.toBeNull();
      expect(checkLink!.getAttribute("href")).toContain("curriculum=SINGAPORE_MOE");
    }
  );

  it.each(["en", "id"] as const)(
    "shows a localized unavailable state in the lesson view when Training skills fail (%s)",
    async (locale) => {
      mocks.apiClient.getCurricula.mockResolvedValue({
        curricula: [
          {
            code: "SINGAPORE_MOE",
            name: "Singapore Math MOE",
            description: "CPA",
            skillCount: 1,
          },
        ],
      });
      mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLessonDetail("g3-md-l1"));
      mocks.apiClient.getSkills.mockRejectedValue(new Error("skills unavailable"));

      await renderAt(`/${locale}/academy?grade=3&lesson=g3-md-l1`, locale);

      const unavailable = container.querySelector(
        '[data-testid="academy-training-mastery-unavailable"]'
      );
      expect(unavailable).not.toBeNull();
      expect(unavailable!.textContent).toContain(
        resources[locale].academy.masteryCheck.loadError
      );
      expect(container.querySelector('[data-testid="academy-training-mastery-unassessed"]')).toBeNull();
      expect(container.textContent).not.toContain(
        resources[locale].academy.masteryCheck.unassessed
      );
    }
  );
});
