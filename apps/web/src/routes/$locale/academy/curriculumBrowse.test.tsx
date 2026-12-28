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
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAcademySearch, parseTrainingSearch } from "../training/practiceContext";
import { academyCurriculumStorageKey } from "./curriculumPreference";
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

const CURRICULA_EN = [
  { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "CPA", skillCount: 154 },
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka (Indonesia)", description: "Merdeka", skillCount: 120 },
  { code: "CAMBRIDGE_0096", name: "Cambridge Primary 0096", description: "Cambridge", skillCount: 104 },
  { code: "HOTS_WHEEL", name: "HOTS Constellation", description: "HOTS", skillCount: 23 },
];

const CURRICULA_ID = [
  { code: "SINGAPORE_MOE", name: "Matematika Singapura (MOE)", description: "CPA", skillCount: 154 },
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka (SD)", description: "Merdeka", skillCount: 120 },
  { code: "CAMBRIDGE_0096", name: "Cambridge Primary 0096", description: "Cambridge", skillCount: 104 },
  { code: "HOTS_WHEEL", name: "HOTS (Strategi Pemecahan Masalah)", description: "HOTS", skillCount: 23 },
];

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(times = 6) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["academy", "common", "training"],
    defaultNS: "academy",
  });
  return i18n;
}

function makeAcademyRouter(initialUrl: string) {
  const rootRoute = createRootRoute();
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$locale",
  });
  const academyRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/academy",
    validateSearch: parseAcademySearch,
    component: function AcademyRouteView() {
      const { locale } = useParams({ strict: false }) as { locale?: string };
      return <SpaceAcademyPage locale={normalizeLocale(locale)} />;
    },
  });
  const trainingRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/training",
    validateSearch: parseTrainingSearch,
    component: () => <div data-testid="training-stub">Training Stub</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([academyRoute, trainingRoute])]),
    history: createMemoryHistory({ initialEntries: [initialUrl] }),
  });
  return router;
}

describe("SpaceAcademyPage curriculum browsing (#113)", () => {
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
    window.localStorage.clear();
    mocks.apiClient.getAcademyTopics.mockReset();
    mocks.apiClient.getAcademyLesson.mockReset();
    mocks.apiClient.getCurricula.mockReset();
    mocks.apiClient.getSkills.mockReset();
    mocks.apiClient.getHotsWheel.mockReset();
    mocks.apiClient.getCurricula.mockImplementation(async (locale: string) => ({
      curricula: locale === "id" ? CURRICULA_ID : CURRICULA_EN,
    }));
    mocks.apiClient.getSkills.mockResolvedValue({ skills: [] });
    mocks.apiClient.getHotsWheel.mockResolvedValue({ quadrants: [] });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    window.localStorage.clear();
  });

  async function renderAt(initialUrl: string, locale: Locale = "en") {
    const i18n = await makeI18n(locale);
    const router = makeAcademyRouter(initialUrl);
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

  function findButton(label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === label
    );
  }

  it("defaults to grade-only browsing when no URL or saved preference exists", async () => {
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    await renderAt("/en/academy", "en");

    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(3, "en");
    const allBtn = findButton(resources.en.academy.curriculumFilter.allTracks);
    expect(allBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(allBtn?.className).toContain("min-h-11");

    const sgBtn = findButton("Singapore Math MOE");
    expect(sgBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(sgBtn?.className).toContain("min-h-11");
  });

  it("explicit URL param takes precedence over saved preference, including ALL override", async () => {
    window.localStorage.setItem(academyCurriculumStorageKey("stu-1"), "SINGAPORE_MOE");
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    // Explicit URL track beats saved SINGAPORE_MOE.
    await renderAt("/en/academy?grade=2&curriculum=KURIKULUM_MERDEKA", "en");
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(2, "en", "KURIKULUM_MERDEKA");
    expect(findButton("Kurikulum Merdeka (Indonesia)")?.getAttribute("aria-pressed")).toBe("true");
    expect(findButton("Singapore Math MOE")?.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    queryClient.clear();
    mocks.apiClient.getAcademyTopics.mockClear();

    // Explicit URL ALL overrides saved SINGAPORE_MOE to grade-only browsing.
    await renderAt("/en/academy?grade=2&curriculum=ALL", "en");
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(2, "en");
    expect(findButton(resources.en.academy.curriculumFilter.allTracks)?.getAttribute("aria-pressed")).toBe("true");
  });

  it("uses saved preference when URL omits curriculum and survives missing storage", async () => {
    window.localStorage.setItem(academyCurriculumStorageKey("stu-1"), "CAMBRIDGE_0096");
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    await renderAt("/id/academy?grade=4", "id");
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(4, "id", "CAMBRIDGE_0096");
    expect(findButton("Cambridge Primary 0096")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders safely and falls back to grade-only when localStorage.getItem throws", async () => {
    const getItemSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    try {
      await renderAt("/id/academy?grade=4", "id");
      expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(4, "id");
      expect(
        findButton(resources.id.academy.curriculumFilter.allTracks)?.getAttribute("aria-pressed")
      ).toBe("true");
    } finally {
      getItemSpy.mockRestore();
    }
  });

  it("keeps valid curriculum when switching grades and renders localized names in ID", async () => {
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (grade: number, locale: string, curriculum?: string) => ({
        topics: [
          {
            code: `g${grade}-topic`,
            grade,
            title: locale === "id" ? `Topik ${curriculum ?? "ALL"} K${grade}` : `Topic ${curriculum ?? "ALL"} G${grade}`,
            ageBand: "8-10",
            scrollsEarned: 1,
            totalScrolls: 2,
            lessons: [
              {
                code: `g${grade}-l1`,
                title: "Shared Lesson",
                ageBand: "8-10",
                completionPct: 100,
                scrollEarned: true,
                skillCode: "num-mul-6-7-8-9",
              },
            ],
          },
        ],
      })
    );

    const { router } = await renderAt("/id/academy?grade=3&curriculum=SINGAPORE_MOE", "id");
    // Indonesian localized curriculum name is rendered without changing track code.
    expect(findButton("Matematika Singapura (MOE)")?.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Topik SINGAPORE_MOE K3");

    const grade4Btn = findButton("Kelas 4");
    expect(grade4Btn?.className).toContain("min-h-11");
    await act(async () => {
      grade4Btn!.click();
    });
    await flush();

    expect(router.state.location.search).toMatchObject({
      grade: 4,
      curriculum: "SINGAPORE_MOE",
    });
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(4, "id", "SINGAPORE_MOE");
    expect(container.textContent).toContain("Topik SINGAPORE_MOE K4");
  });

  it("keeps track when switching language EN -> ID and never infers curriculum from locale", async () => {
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (grade: number, locale: string, curriculum?: string) => ({
        topics: [
          {
            code: `g${grade}-t1`,
            grade,
            title: locale === "id" ? `Judul ID (${curriculum})` : `Title EN (${curriculum})`,
            ageBand: "8-10",
            scrollsEarned: 0,
            totalScrolls: 1,
            lessons: [],
          },
        ],
      })
    );

    const { router } = await renderAt("/en/academy?grade=3&curriculum=SINGAPORE_MOE", "en");
    expect(container.textContent).toContain("Singapore Math MOE");
    expect(container.textContent).toContain("Title EN (SINGAPORE_MOE)");

    // Navigate to ID preserving curriculum query param.
    await act(async () => {
      await router.navigate({
        to: "/$locale/academy",
        params: { locale: "id" },
        search: { grade: 3, curriculum: "SINGAPORE_MOE" },
      });
    });
    await flush();

    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(3, "id", "SINGAPORE_MOE");
    expect(container.textContent).toContain("Matematika Singapura (MOE)");
    expect(container.textContent).toContain("Judul ID (SINGAPORE_MOE)");
    // Verify API was NOT switched to KURIKULUM_MERDEKA just because locale is "id".
    const kmCalls = mocks.apiClient.getAcademyTopics.mock.calls.filter(
      (args) => args[2] === "KURIKULUM_MERDEKA"
    );
    expect(kmCalls).toHaveLength(0);
  });

  it("isolates stale responses when switching curriculum tracks rapidly", async () => {
    const sgDeferred = deferred<{ topics: Array<Record<string, unknown>> }>();
    const kmDeferred = deferred<{ topics: Array<Record<string, unknown>> }>();

    mocks.apiClient.getAcademyTopics.mockImplementation(
      (_grade: number, _locale: string, curriculum?: string) => {
        if (curriculum === "SINGAPORE_MOE") return sgDeferred.promise;
        if (curriculum === "KURIKULUM_MERDEKA") return kmDeferred.promise;
        return Promise.resolve({ topics: [] });
      }
    );

    const { router } = await renderAt("/en/academy?grade=3&curriculum=SINGAPORE_MOE", "en");
    // Rapidly switch to Kurikulum Merdeka while Singapore request is still pending.
    await act(async () => {
      await router.navigate({
        to: "/$locale/academy",
        params: { locale: "en" },
        search: { grade: 3, curriculum: "KURIKULUM_MERDEKA" },
      });
    });
    await flush(2);

    // Resolve Kurikulum Merdeka FIRST.
    await act(async () => {
      kmDeferred.resolve({
        topics: [
          {
            code: "km-topic",
            grade: 3,
            title: "Merdeka Fresh Topic",
            ageBand: "8-10",
            scrollsEarned: 0,
            totalScrolls: 1,
            lessons: [],
          },
        ],
      });
    });
    await flush();
    expect(container.textContent).toContain("Merdeka Fresh Topic");

    // Now resolve the STALE Singapore response LATER — must NOT overwrite Merdeka view.
    await act(async () => {
      sgDeferred.resolve({
        topics: [
          {
            code: "sg-stale-topic",
            grade: 3,
            title: "Singapore Stale Topic",
            ageBand: "8-10",
            scrollsEarned: 0,
            totalScrolls: 1,
            lessons: [],
          },
        ],
      });
    });
    await flush();

    expect(container.textContent).toContain("Merdeka Fresh Topic");
    expect(container.textContent).not.toContain("Singapore Stale Topic");
  });

  it("shows shared-skill scroll preserved across tracks and unique progress", async () => {
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (_grade: number, _locale: string, curriculum?: string) => ({
        topics: [
          {
            code: "g3-mul-div",
            grade: 3,
            title: "Multiplication & Division",
            ageBand: "8-10",
            scrollsEarned: 1,
            totalScrolls: curriculum === "KURIKULUM_MERDEKA" ? 2 : 3,
            lessons: [
              {
                code: "g3-md-l1",
                title: "Shared Times Tables",
                ageBand: "8-10",
                completionPct: 100,
                scrollEarned: true,
                skillCode: "num-mul-6-7-8-9",
              },
            ],
          },
        ],
      })
    );

    const { router } = await renderAt("/en/academy?grade=3&curriculum=SINGAPORE_MOE", "en");
    expect(container.textContent).toContain("1 / 3 Star Scrolls");
    expect(container.textContent).toContain("Shared Times Tables");

    await act(async () => {
      findButton("Kurikulum Merdeka (Indonesia)")!.click();
    });
    await flush();

    expect(router.state.location.search).toMatchObject({
      grade: 3,
      curriculum: "KURIKULUM_MERDEKA",
    });
    expect(container.textContent).toContain("1 / 2 Star Scrolls");
    expect(container.textContent).toContain("Shared Times Tables");
  });

  it("shows specialized HOTS Constellation Wheel link when HOTS_WHEEL is selected", async () => {
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    await renderAt("/en/academy?grade=5&curriculum=HOTS_WHEEL", "en");

    expect(container.textContent).toContain(resources.en.academy.hotsBanner.title);
    const hotsLink = container.querySelector('a[href*="/en/training"]') as HTMLAnchorElement | null;
    expect(hotsLink).not.toBeNull();
    expect(hotsLink?.getAttribute("href")).toContain("curriculum=HOTS_WHEEL");
    expect(hotsLink?.getAttribute("href")).toContain("grade=5");
    expect(hotsLink?.className).toContain("min-h-11");
  });

  it("shows localized notice for invalid curriculum URL param and falls back to grade-only", async () => {
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    await renderAt("/en/academy?grade=2&curriculum=BAD_TRACK", "en");

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("BAD_TRACK");
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(2, "en");
    expect(findButton(resources.en.academy.curriculumFilter.allTracks)?.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows localized empty state and reset button when a valid track has no matches", async () => {
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    const { router } = await renderAt("/id/academy?grade=4&curriculum=CAMBRIDGE_0096", "id");

    expect(container.textContent).toContain(resources.id.academy.curriculumFilter.emptyTitle);
    const resetBtn = findButton("Tampilkan Semua Topik Kelas 4");
    expect(resetBtn).toBeDefined();
    expect(resetBtn?.className).toContain("min-h-11");

    await act(async () => {
      resetBtn!.click();
    });
    await flush();
    expect(router.state.location.search.curriculum).toBeUndefined();
  });

  it("degrades gracefully to grade-only browsing when curricula list fails", async () => {
    mocks.apiClient.getCurricula.mockRejectedValue(new Error("network down"));
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    await renderAt("/en/academy?grade=1", "en");

    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(1, "en");
    expect(container.textContent).toContain(
      resources.en.academy.curriculumFilter.loadError.replace("{{grade}}", "1")
    );
    expect(findButton(resources.en.common.common.retry)).toBeDefined();
  });

  it("falls back to all grade topics when curricula list fails with a valid URL curriculum", async () => {
    mocks.apiClient.getCurricula.mockRejectedValue(new Error("network down"));
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (grade: number, _locale: string, curriculum?: string) => ({
        topics: curriculum
          ? [
              {
                code: `g${grade}-filtered`,
                grade,
                title: "Filtered Only Topic",
                ageBand: "8-10",
                scrollsEarned: 0,
                totalScrolls: 1,
                lessons: [],
              },
            ]
          : [
              {
                code: `g${grade}-all`,
                grade,
                title: "All Grade Topics Fallback",
                ageBand: "8-10",
                scrollsEarned: 0,
                totalScrolls: 2,
                lessons: [],
              },
            ],
      })
    );

    await renderAt("/en/academy?grade=3&curriculum=SINGAPORE_MOE", "en");

    expect(container.textContent).toContain(
      resources.en.academy.curriculumFilter.loadError.replace("{{grade}}", "3")
    );
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(3, "en");
    expect(container.textContent).toContain("All Grade Topics Fallback");
    expect(container.textContent).not.toContain("Filtered Only Topic");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("falls back to all grade topics without invalid-curriculum banner when curricula list fails with an invalid URL curriculum", async () => {
    mocks.apiClient.getCurricula.mockRejectedValue(new Error("network down"));
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (grade: number, _locale: string, curriculum?: string) => ({
        topics: curriculum
          ? []
          : [
              {
                code: `g${grade}-all`,
                grade,
                title: "All Grade Topics Recovered",
                ageBand: "8-10",
                scrollsEarned: 0,
                totalScrolls: 2,
                lessons: [],
              },
            ],
      })
    );

    await renderAt("/en/academy?grade=3&curriculum=UNKNOWN_TRACK", "en");

    expect(container.textContent).toContain(
      resources.en.academy.curriculumFilter.loadError.replace("{{grade}}", "3")
    );
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(3, "en");
    expect(container.textContent).toContain("All Grade Topics Recovered");
    expect(container.textContent).not.toContain(
      resources.en.academy.curriculumFilter.emptyTitle
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).not.toContain("UNKNOWN_TRACK");
  });

  it("falls back to grade-only topics and hides stale pills when curricula refetch fails with saved preference", async () => {
    window.localStorage.setItem(academyCurriculumStorageKey("stu-1"), "SINGAPORE_MOE");
    mocks.apiClient.getCurricula.mockResolvedValueOnce({ curricula: CURRICULA_EN });
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (grade: number, _locale: string, curriculum?: string) => ({
        topics: curriculum
          ? [
              {
                code: `g${grade}-sg`,
                grade,
                title: "Singapore Saved Topic",
                ageBand: "8-10",
                scrollsEarned: 0,
                totalScrolls: 1,
                lessons: [],
              },
            ]
          : [
              {
                code: `g${grade}-all`,
                grade,
                title: "Grade-Only Fallback Topics",
                ageBand: "8-10",
                scrollsEarned: 0,
                totalScrolls: 2,
                lessons: [],
              },
            ],
      })
    );

    await renderAt("/en/academy?grade=3", "en");
    expect(findButton("Singapore Math MOE")?.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Singapore Saved Topic");

    // Simulate a failed background refetch while stale curricula data remains cached.
    mocks.apiClient.getCurricula.mockRejectedValue(new Error("refresh failed"));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["training-curricula", "en"] });
    });
    await flush();

    expect(container.textContent).toContain(
      resources.en.academy.curriculumFilter.loadError.replace("{{grade}}", "3")
    );
    expect(findButton("Singapore Math MOE")).toBeUndefined();
    expect(findButton("Kurikulum Merdeka (Indonesia)")).toBeUndefined();
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(3, "en");
    expect(container.textContent).toContain("Grade-Only Fallback Topics");
    expect(container.textContent).not.toContain("Singapore Saved Topic");
  });

  it("preserves URL curriculum across grade switch during curricula failure and restores on retry", async () => {
    mocks.apiClient.getCurricula.mockRejectedValue(new Error("network down"));
    mocks.apiClient.getAcademyTopics.mockImplementation(
      async (grade: number, _locale: string, curriculum?: string) => ({
        topics: curriculum
          ? [
              {
                code: `g${grade}-${curriculum}`,
                grade,
                title: `Filtered G${grade} ${curriculum}`,
                ageBand: "9-11",
                scrollsEarned: 0,
                totalScrolls: 1,
                lessons: [],
              },
            ]
          : [
              {
                code: `g${grade}-all`,
                grade,
                title: `All G${grade} Topics`,
                ageBand: "9-11",
                scrollsEarned: 0,
                totalScrolls: 2,
                lessons: [],
              },
            ],
      })
    );

    const { router } = await renderAt("/en/academy?grade=3&curriculum=SINGAPORE_MOE", "en");
    expect(container.textContent).toContain(
      resources.en.academy.curriculumFilter.loadError.replace("{{grade}}", "3")
    );
    expect(container.textContent).toContain("All G3 Topics");

    // Switch to Grade 4 while curricula catalog is still failing.
    await act(async () => {
      findButton("Grade 4")!.click();
    });
    await flush();

    expect(router.state.location.search).toMatchObject({
      grade: 4,
      curriculum: "SINGAPORE_MOE",
    });
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(4, "en");
    expect(container.textContent).toContain("All G4 Topics");
    expect(container.textContent).not.toContain("Filtered G4 SINGAPORE_MOE");

    // Retry succeeds -> SINGAPORE_MOE is restored automatically for Grade 4.
    mocks.apiClient.getCurricula.mockResolvedValue({ curricula: CURRICULA_EN });
    await act(async () => {
      findButton(resources.en.common.common.retry)!.click();
    });
    await flush();

    expect(findButton("Singapore Math MOE")?.getAttribute("aria-pressed")).toBe("true");
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledWith(4, "en", "SINGAPORE_MOE");
    expect(container.textContent).toContain("Filtered G4 SINGAPORE_MOE");
    expect(container.textContent).not.toContain("All G4 Topics");
  });

  it("supports keyboard focus and native button activation with >=44px touch targets", async () => {
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });

    await renderAt("/en/academy?grade=1", "en");

    const kmBtn = findButton("Kurikulum Merdeka (Indonesia)");
    expect(kmBtn?.tagName).toBe("BUTTON");
    expect(kmBtn?.getAttribute("type")).toBe("button");
    expect(kmBtn?.className).toContain("min-h-11");
    expect(kmBtn?.className).toContain("focus-visible:ring-2");
    expect(kmBtn!.tabIndex).toBe(0);

    for (const key of ["Enter", " "]) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      kmBtn!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }

    await act(async () => {
      kmBtn!.focus();
      expect(document.activeElement).toBe(kmBtn);
      kmBtn!.click();
    });
    await flush();

    expect(kmBtn?.getAttribute("aria-pressed")).toBe("true");
  });
});
