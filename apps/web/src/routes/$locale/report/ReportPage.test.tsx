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
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError, type HighScoreReport, type SkillView } from "@planetlogi/api-client";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ReportPage } from "./ReportPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

async function renderReportPage(
  locale: "en" | "id" = "en"
): Promise<{ container: HTMLElement; queryClient: QueryClient }> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <ReportPage locale={locale} /> }),
    history: createMemoryHistory(),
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
  return { container, queryClient };
}

it("shows a parent the selected child's numbers on screen, not only in the export", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [
      { studentId: "child-1", firstName: "Raka", grade: 3 },
      { studentId: "child-2", firstName: "Dina", grade: 1 },
    ],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  const prof = vi
    .spyOn(apiClient, "getProficiencyReport")
    .mockImplementation(async (_curriculum, _grade, _locale, childId) => ({
      studentId: childId,
      masteryCount: 0,
      competentCount: 0,
      beginningCount: 0,
      incompleteCount: 0,
      skills: [],
    }));
  const high = vi
    .spyOn(apiClient, "getHighScoreReport")
    .mockImplementation(async (_curriculum, _grade, _locale, childId) => ({
      studentId: childId,
      tier9To10: [],
      tier6To8: [],
      tier4To5: [],
      tier1To3: [],
      unplayed: [],
    }));

  const { container } = await renderReportPage();

  const picker = () => container.querySelector<HTMLSelectElement>('option[value="child-2"]')?.closest("select");
  await vi.waitFor(() => expect(picker()).toBeTruthy());
  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", "child-1"));

  await act(async () => {
    const select = picker()!;
    select.value = "child-2";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", "child-2"));
  await vi.waitFor(() => expect(high).toHaveBeenLastCalledWith("ALL", 0, "en", "child-2"));
  // Never queries the parent's own (empty) stats first.
  expect(prof).toHaveBeenCalledTimes(2);
});

it.each([
  ["missing", undefined],
  ["mismatched", "child-other"],
] as const)("rejects a parent view when studentId is %s", async (_label, reportedId) => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [{ studentId: "child-1", firstName: "Raka", grade: 3 }],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    studentId: reportedId,
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    skills: [],
  } as Awaited<ReturnType<typeof apiClient.getProficiencyReport>>);
  vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    studentId: "child-1",
    tier9To10: [],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    unplayed: [],
  });

  const { container } = await renderReportPage();

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.reports.actions.childMismatch)
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    resources.en.reports.actions.childMismatch
  );
});

it("falls back to parent B's linked child after switching accounts from parent A", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-a", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockImplementation(async () => {
    const userId = useAuthStore.getState().user?.id;
    return {
      children:
        userId === "parent-b"
          ? [{ studentId: "child-b", firstName: "Bima", grade: 2 }]
          : [
              { studentId: "child-a", firstName: "Raka", grade: 3 },
              { studentId: "child-a2", firstName: "Dina", grade: 1 },
            ],
    } as unknown as Awaited<ReturnType<typeof apiClient.getProfileChildren>>;
  });
  const prof = vi
    .spyOn(apiClient, "getProficiencyReport")
    .mockImplementation(async (_curriculum, _grade, _locale, childId) => {
      if (useAuthStore.getState().user?.id === "parent-b" && childId === "child-a") {
        throw new ApiError(403, "not authorized to access this report");
      }
      return {
        studentId: childId,
        masteryCount: 0,
        competentCount: 0,
        beginningCount: 0,
        incompleteCount: 0,
        skills: [],
      };
    });
  vi.spyOn(apiClient, "getHighScoreReport").mockImplementation(
    async (_curriculum, _grade, _locale, childId) => ({
      studentId: childId,
      tier9To10: [],
      tier6To8: [],
      tier4To5: [],
      tier1To3: [],
      unplayed: [],
    })
  );

  const { container } = await renderReportPage();
  const pickerA = () =>
    container.querySelector<HTMLSelectElement>('option[value="child-a"]')?.closest("select");
  await vi.waitFor(() => expect(pickerA()).toBeTruthy());
  await act(async () => {
    const select = pickerA()!;
    select.value = "child-a";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", "child-a"));

  await act(async () => {
    useAuthStore.getState().setUser({ id: "parent-b", role: "PARENT" } as User);
  });

  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", "child-b"));
  expect(prof.mock.calls.some((call) => call[3] === "child-a" && prof.mock.calls.indexOf(call) > 1)).toBe(
    false
  );
  expect(container.textContent).not.toContain(resources.en.reports.actions.childMismatch);
  expect(container.textContent).not.toContain(resources.en.reports.actions.unauthorized);
});

it("does not fetch parent reports when linked children fail to load", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockRejectedValue(new ApiError(500, "failed"));
  const prof = vi.spyOn(apiClient, "getProficiencyReport");
  const high = vi.spyOn(apiClient, "getHighScoreReport");

  const { container } = await renderReportPage();

  await vi.waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      resources.en.reports.actions.loadError
    )
  );
  expect(prof).not.toHaveBeenCalled();
  expect(high).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain(resources.en.common.proficiency.mastery);
  expect(container.textContent).not.toContain(resources.en.common.proficiency.competent);
  expect(container.textContent).not.toContain(resources.en.common.proficiency.beginning);
  expect(container.querySelectorAll(".planetlogi-tabular")).toHaveLength(0);
  expect(container.textContent).not.toContain(resources.en.reports.actions.downloadCsv);
  expect(container.textContent).not.toContain(resources.en.reports.actions.printReportCard);
});

it("does not fetch parent reports when the parent has no linked children", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  const prof = vi.spyOn(apiClient, "getProficiencyReport");
  const high = vi.spyOn(apiClient, "getHighScoreReport");

  const { container } = await renderReportPage();

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.reports.actions.noLinkedChildren)
  );
  expect(prof).not.toHaveBeenCalled();
  expect(high).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain(resources.en.common.proficiency.mastery);
  expect(container.textContent).not.toContain(resources.en.reports.actions.downloadCsv);
  expect(container.textContent).not.toContain(resources.en.reports.actions.printReportCard);
});

it("hides cached parent report data when a profile-children refetch fails", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren")
    .mockResolvedValueOnce({
      children: [{ studentId: "child-a", firstName: "Raka", grade: 3 }],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>)
    .mockRejectedValueOnce(new ApiError(500, "children failed"));
  const cachedSkill = {
    code: "num-mul-6-7-8-9",
    name: "Cached Multiplication Skill",
    grade: 3,
    topicCode: "mul-div",
    topicName: "Multiplication",
    curricula: ["SINGAPORE_MOE"],
    category: "CORE",
    difficulty: 3,
    templateCode: "g3_mul_6789",
    attemptsCount: 10,
    correctCount: 9,
    proficiencyPct: 90,
    proficiencyTier: "MASTERY",
    bestSessionScore: 9,
    bestStars: 3,
    nationalAvgPct: null,
  } as Awaited<ReturnType<typeof apiClient.getProficiencyReport>>["skills"][number];
  vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    studentId: "child-a",
    masteryCount: 1,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    skills: [cachedSkill],
  });
  vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    studentId: "child-a",
    tier9To10: [cachedSkill],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    unplayed: [],
  });

  const { container, queryClient } = await renderReportPage();
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Cached Multiplication Skill")
  );
  expect(container.textContent).toContain(resources.en.common.proficiency.mastery);
  expect(container.textContent).toContain(resources.en.reports.actions.downloadCsv);
  expect(container.textContent).toContain(resources.en.reports.actions.printReportCard);

  const tabButton = (label: string) =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(label)
    );
  await act(async () => {
    tabButton(resources.en.training.reports.tabHighScore)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Cached Multiplication Skill")
  );

  await act(async () => {
    await queryClient
      .refetchQueries({ queryKey: ["profile-children"] })
      .catch(() => undefined);
  });
  await vi.waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      resources.en.reports.actions.loadError
    )
  );
  expect(container.textContent).not.toContain("Cached Multiplication Skill");
  expect(container.textContent).not.toContain(resources.en.reports.actions.downloadCsv);
  expect(container.textContent).not.toContain(resources.en.reports.actions.printReportCard);

  await act(async () => {
    tabButton(resources.en.training.reports.tabProficiency)!.click();
  });
  expect(container.textContent).not.toContain("Cached Multiplication Skill");
  expect(container.textContent).not.toContain(resources.en.common.proficiency.mastery);
  expect(container.querySelectorAll(".planetlogi-tabular")).toHaveLength(0);
});

it("opens a student's report on their own grade while keeping all grades selectable", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 3 } as User);
  const prof = vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    studentId: "student-1",
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    skills: [],
  });
  const high = vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    studentId: "student-1",
    tier9To10: [],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    unplayed: [],
  });

  const { container } = await renderReportPage();

  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 3, "en", undefined));
  await vi.waitFor(() => expect(high).toHaveBeenLastCalledWith("ALL", 3, "en", undefined));
  const gradeSelect = container.querySelector<HTMLSelectElement>(
    'select[aria-label="Grade filter"]'
  );
  expect(gradeSelect?.value).toBe("3");
  expect(gradeSelect?.querySelector('option[value="0"]')).toBeTruthy();

  await act(async () => {
    gradeSelect!.value = "0";
    gradeSelect!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", undefined));
});

it("keeps all grades selected when the signed-in user has no grade", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "teacher-1", role: "TEACHER" } as User);
  const prof = vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    studentId: "teacher-1",
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    skills: [],
  });
  vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    studentId: "teacher-1",
    tier9To10: [],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    unplayed: [],
  });

  const { container } = await renderReportPage();

  await vi.waitFor(() => expect(prof).toHaveBeenLastCalledWith("ALL", 0, "en", undefined));
  const gradeSelect = container.querySelector<HTMLSelectElement>(
    'select[aria-label="Grade filter"]'
  );
  expect(gradeSelect?.value).toBe("0");
});

it("localizes curriculum options and filter labels for Indonesian", async () => {
  vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    studentId: "guest",
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    skills: [],
  } as Awaited<ReturnType<typeof apiClient.getProficiencyReport>>);
  vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    studentId: "guest",
    tier9To10: [],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    unplayed: [],
  });

  const { container } = await renderReportPage("id");

  const curriculumSelect = container.querySelector<HTMLSelectElement>(
    `select[aria-label="${resources.id.reports.filters.curriculum}"]`
  );
  const gradeSelect = container.querySelector<HTMLSelectElement>(
    `select[aria-label="${resources.id.reports.filters.grade}"]`
  );
  expect(curriculumSelect).toBeTruthy();
  expect(gradeSelect).toBeTruthy();

  const curriculumLabels = Array.from(curriculumSelect!.querySelectorAll("option")).map(
    (option) => option.textContent?.trim()
  );
  expect(curriculumLabels).toEqual([
    resources.id.training.reports.allCurricula,
    resources.id.reports.studentCard.curricula.KURIKULUM_MERDEKA,
    resources.id.reports.studentCard.curricula.SINGAPORE_MOE,
    resources.id.reports.studentCard.curricula.CAMBRIDGE_0096,
    resources.id.reports.studentCard.curricula.CHALLENGING_MATHS,
    resources.id.reports.studentCard.curricula.HOTS_WHEEL,
    resources.id.reports.studentCard.curricula.EXPLORER_SERIES,
  ]);
  expect(curriculumLabels).toContain("HOTS (Strategi Heuristik)");
  expect(curriculumLabels).toContain("Seri Eksplorasi Dunia Nyata");
  expect(container.textContent).not.toContain("HOTS Constellation");
  expect(container.textContent).not.toContain("Real-World Explorer Series");
});

function reportSkill(overrides: Partial<SkillView> & Pick<SkillView, "code" | "name">): SkillView {
  return {
    grade: 1,
    topicCode: "g1-add-sub",
    topicName: "Addition & Subtraction",
    curricula: ["SINGAPORE_MOE", "HOTS_WHEEL"],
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
    hasFullSession: false,
    ...overrides,
  };
}

function mockStudentReport(skills: SkillView[], scores: Partial<HighScoreReport> = {}) {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 1 } as User);
  vi.spyOn(apiClient, "getProficiencyReport").mockResolvedValue({
    studentId: "student-1",
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: skills.length,
    skills,
  });
  vi.spyOn(apiClient, "getHighScoreReport").mockResolvedValue({
    studentId: "student-1",
    tier9To10: [],
    tier6To8: [],
    tier4To5: [],
    tier1To3: [],
    practiced: [],
    unplayed: [],
    ...scores,
  });
}

it("links each Practice Now button to its own skill", async () => {
  mockStudentReport([
    reportSkill({ code: "num-add-within-20", name: "Addition within 20" }),
    reportSkill({ code: "measure-money-coins", name: "Counting Coins" }),
  ]);
  const { container } = await renderReportPage();
  const searches = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href*="/training"]')).map((link) =>
      Object.fromEntries(new URL(link.href).searchParams)
    );
  await vi.waitFor(() => expect(searches()).toHaveLength(2));
  expect(searches()).toEqual([
    { grade: "1", skill: "num-add-within-20" },
    { grade: "1", skill: "measure-money-coins" },
  ]);

  const pickCurriculum = async (code: string) =>
    act(async () => {
      const select = container.querySelector<HTMLSelectElement>(
        `select[aria-label="${resources.en.reports.filters.curriculum}"]`
      )!;
      select.value = code;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  await pickCurriculum("SINGAPORE_MOE");
  await vi.waitFor(() =>
    expect(searches()[1]).toEqual({
      curriculum: "SINGAPORE_MOE",
      grade: "1",
      skill: "measure-money-coins",
    })
  );
  // Not every HOTS skill sits on the wheel, so Training chooses the track itself.
  await pickCurriculum("HOTS_WHEEL");
  await vi.waitFor(() => expect(searches()[1]).toEqual({ grade: "1", skill: "measure-money-coins" }));
});

it("never calls a skill with answers not done, and shows a real 0 of 10", async () => {
  mockStudentReport([], {
    tier1To3: [
      reportSkill({ code: "zero", name: "Pengurangan sampai 20", attemptsCount: 10, hasFullSession: true }),
    ],
    practiced: [
      reportSkill({ code: "practiced", name: "Penjumlahan sampai 20", attemptsCount: 14, correctCount: 12 }),
    ],
    unplayed: [reportSkill({ code: "untouched", name: "Membaca Jam" })],
  });
  const { container } = await renderReportPage("id");
  const text = resources.id.training.reports;
  await act(async () => {
    Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === text.tabHighScore)!
      .click();
  });
  const group = (title: string) =>
    Array.from(container.querySelectorAll("h2")).find((h) => h.textContent?.startsWith(title))
      ?.parentElement?.parentElement;

  await vi.waitFor(() => expect(group(text.practiced)).toBeTruthy());
  expect(group(text.practiced)!.textContent).toContain("Penjumlahan sampai 20 (12 dari 14 benar)");
  expect(group(text.practiced)!.textContent).not.toContain("/10");
  expect(group(text.practiced)!.querySelector('[role="img"]')).toBeNull();
  expect(group(text.tier1To3)!.textContent).toContain("Pengurangan sampai 20 (0/10)");
  expect(group(text.unplayed)!.textContent).toContain("Membaca Jam");
  expect(group(text.unplayed)!.textContent).not.toContain("0/10");
});
