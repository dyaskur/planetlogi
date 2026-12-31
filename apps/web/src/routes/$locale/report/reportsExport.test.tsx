// @vitest-environment jsdom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { queryClient } from "../../../store/queryClient";
import {
  StudentReportCardPrintPage,
  parseStudentReportPrintSearch,
} from "./StudentReportCardPrintPage";
import {
  ClassReportCardPrintPage,
  formatReportOneDecimal,
} from "../teacher/ClassReportCardPrintPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  useAuthStore.getState().setUser(null);
  queryClient.clear();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderPrintRoute(element: ReactNode, lng: "en" | "id" = "en"): Promise<{ root: Root; container: HTMLElement }> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$locale",
    component: () => <Outlet />,
  });
  const viewRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/view",
    component: () => element,
  });
  const blankRoute = (path: string) =>
    createRoute({ getParentRoute: () => localeRoute, path, component: () => null });
  const routeTree = rootRoute.addChildren([
    localeRoute.addChildren([
      viewRoute,
      blankRoute("/login"),
      blankRoute("/report"),
      blankRoute("/parent"),
      blankRoute("/teacher"),
      blankRoute("/academy"),
    ]),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/en/view"] }),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return { root, container };
}

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("Reports i18n namespace & helpers", () => {
  it("provides full EN/ID parity for the dedicated reports namespace without missing or raw labels", () => {
    const enKeys = flattenKeys(resources.en.reports);
    const idKeys = flattenKeys(resources.id.reports);
    expect(enKeys).toEqual(idKeys);
    expect(enKeys.length).toBeGreaterThan(50);

    for (const locale of ["en", "id"] as const) {
      const ns = resources[locale].reports;
      expect(ns.actions.downloadCsv.trim().length).toBeGreaterThan(0);
      expect(ns.actions.printReportCard.trim().length).toBeGreaterThan(0);
      expect(ns.studentCard.weeklyTitle.trim().length).toBeGreaterThan(0);
      expect(ns.studentCard.recommendedTitle.trim().length).toBeGreaterThan(0);
      expect(ns.classCard.privacyNote.trim().length).toBeGreaterThan(0);
      expect(ns.actions.downloadCsv).not.toContain("reports:");
    }
  });

  it("validates print search params safely", () => {
    expect(parseStudentReportPrintSearch({})).toEqual({
      curriculum: "ALL",
      grade: 0,
      childId: undefined,
      from: "report",
    });
    expect(
      parseStudentReportPrintSearch({
        curriculum: "SINGAPORE_MOE",
        grade: "3",
        childId: "child-1",
        from: "parent",
      })
    ).toEqual({
      curriculum: "SINGAPORE_MOE",
      grade: 3,
      childId: "child-1",
      from: "parent",
    });
    expect(parseStudentReportPrintSearch({ grade: "99", from: "evil" })).toEqual({
      curriculum: "ALL",
      grade: 0,
      childId: undefined,
      from: "report",
    });
  });

  it("downloads student CSV with sanitized server filename and falls back when unsafe", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("\uFEFFDate,Student\r\n2026-12-26,Raka P.\r\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="planetlogi-student-progress-g3-id-2026-12-26.csv"',
          },
        })
      )
      .mockResolvedValueOnce(
        new Response("\uFEFFDate,School\r\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="../../raka@evil.csv"',
          },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const res1 = await apiClient.downloadStudentReportCsv({
      curriculum: "SINGAPORE_MOE",
      grade: 3,
      locale: "id",
      childId: "child-1",
    });
    expect(res1.filename).toBe("planetlogi-student-progress-g3-id-2026-12-26.csv");
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/api/v1/reports/export/csv?");
    expect(fetchMock.mock.calls[0]?.[0]).toContain("childId=child-1");

    const res2 = await apiClient.downloadClassReportCsv("cls-3a", "en", 3);
    expect(res2.filename).toBe("planetlogi-class-progress-g3-en.csv");
  });

  it("formats Indonesian decimals with comma grouping", () => {
    expect(formatReportOneDecimal(3.5, "id")).toBe("3,5");
    expect(formatReportOneDecimal(3.5, "en")).toBe("3.5");
  });

  it("rejects CSV downloads with non-csv content type and unsafe filenames", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>not csv</html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        })
      )
      .mockResolvedValueOnce(
        new Response("Date,Student\r\n", {
          status: 200,
          headers: { "Content-Type": "text/csv-malicious" },
        })
      )
      .mockResolvedValueOnce(
        new Response("Date,Student\r\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="planetlogi..csv"',
          },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiClient
      .downloadStudentReportCsv({ curriculum: "ALL", grade: 3, locale: "en" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502 });

    const spoofed = await apiClient
      .downloadStudentReportCsv({ curriculum: "ALL", grade: 3, locale: "en" })
      .catch((e: unknown) => e);
    expect(spoofed).toBeInstanceOf(ApiError);
    expect(spoofed).toMatchObject({ status: 502 });

    const res = await apiClient.downloadClassReportCsv("cls-3a", "en", 3);
    expect(res.filename).toBe("planetlogi-class-progress-g3-en.csv");
  });

  it("refreshes on a 401 and replays the student CSV export", async () => {
    const parentUser = {
      id: "parent-a",
      role: "PARENT" as const,
      displayName: "Parent A",
      preferredLocale: "en" as const,
      timezone: "Asia/Jakarta",
    };
    useAuthStore.getState().setUser(parentUser);
    let csvCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ user: parentUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      csvCalls += 1;
      if (csvCalls === 1) {
        return new Response(JSON.stringify({ detail: "expired" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("\uFEFFDate,Student\r\n2026-12-26,Raka P.\r\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="planetlogi-student-progress-g3-en-2026-12-26.csv"',
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await apiClient.downloadStudentReportCsv({
      curriculum: "ALL",
      grade: 3,
      locale: "en",
    });
    expect(res.filename).toBe("planetlogi-student-progress-g3-en-2026-12-26.csv");
    expect(csvCalls).toBe(2);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("/api/v1/auth/refresh"))).toBe(
      true
    );
    expect(useAuthStore.getState().user?.id).toBe("parent-a");
  });

  it("does not replay a CSV download when the session epoch changes during refresh", async () => {
    const userA = {
      id: "parent-a",
      role: "PARENT" as const,
      displayName: "Parent A",
      preferredLocale: "en" as const,
      timezone: "Asia/Jakarta",
    };
    const userB = { ...userA, id: "parent-b", displayName: "Parent B" };
    useAuthStore.getState().setUser(userA);
    let csvCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        useAuthStore.getState().setUser(userB);
        return new Response(JSON.stringify({ user: userB }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      csvCalls += 1;
      return new Response(JSON.stringify({ detail: "expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiClient
      .downloadStudentReportCsv({ curriculum: "ALL", grade: 3, locale: "en" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401 });
    expect(csvCalls).toBe(1);
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes("/api/v1/auth/refresh"))).toHaveLength(
      1
    );
  });

  it("surfaces 403 unauthorized errors from CSV export without refreshing session", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "not authorized to access this report" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiClient
      .downloadClassReportCsv("cls-other", "en", 4)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("hides loaded print report cards and Print buttons when confirmed session expires", async () => {
    type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getStudentReportCard").mockResolvedValue({
      generatedAt: "2026-12-26T12:00:00Z",
      locale: "en",
      curriculum: "ALL",
      grade: 0,
      studentName: "Raka P.",
      timezone: "Asia/Jakarta",
      localDate: "2026-12-26",
      masteryCount: 0,
      competentCount: 0,
      beginningCount: 0,
      incompleteCount: 0,
      totalSkills: 0,
      attemptedSkills: 0,
      overallProficiencyPct: 0,
      weeklyConsistency: {
        windowDays: 7,
        activeDays: 0,
        orbitCompletedDays: 0,
        frozenDays: 0,
        hasRecordedHistory: false,
        days: [],
      },
      streak: {
        currentStreak: 0,
        longestStreak: 0,
        cryoShields: 0,
        maxCryoShields: 3,
        todayCorrectCount: 0,
        dailyMilestoneTarget: 5,
        hasRecord: false,
      },
      strengths: [],
      focusAreas: [],
      recommendedLessons: [],
      skills: [],
    } as Awaited<ReturnType<typeof apiClient.getStudentReportCard>>);
    const studentKey = ["reports", "student-report-card", "parent-1", "ALL", 0, "", "en"];
    const student = await renderPrintRoute(
      <StudentReportCardPrintPage
        locale="en"
        search={{ curriculum: "ALL", grade: 0, from: "report" }}
      />
    );
    try {
      await vi.waitFor(() =>
        expect(student.container.textContent).toContain("Orbit Learning Progress")
      );
      expect(queryClient.getQueryData(studentKey)).toBeDefined();
      await act(async () => {
        useAuthStore.getState().markSessionExpired();
      });
      await vi.waitFor(() =>
        expect(student.container.textContent).not.toContain("Orbit Learning Progress")
      );
      expect(student.container.textContent).not.toContain("Print / Save as PDF");
      expect(student.container.textContent).toContain(resources.en.reports.actions.sessionExpired);
      expect(queryClient.getQueryData(studentKey)).toBeUndefined();
    } finally {
      await act(async () => student.root.unmount());
    }

    useAuthStore.getState().setUser({ id: "teacher-1", role: "TEACHER" } as User);
    vi.spyOn(apiClient, "getClassReportCard").mockResolvedValue({
      generatedAt: "2026-12-26T12:00:00Z",
      locale: "en",
      schoolName: "SDN Bintang Galaksi 01",
      className: "3-Alpha",
      grade: 3,
      academicYear: 2026,
      timezone: "Asia/Jakarta",
      localDate: "2026-12-26",
      summary: {
        activeStudents: 0,
        alumniStudents: 0,
        attemptedStudents: 0,
        totalSkillCells: 0,
        attemptedSkillCells: 0,
        avgMasteryPct: 0,
        avgWeeklyActiveDays: 0,
        hasWeeklyHistory: false,
        totalFocusTopics: 0,
      },
      students: [],
      heatmap: [],
      strengthTopics: [],
      focusTopics: [],
      recommendedLessons: [],
    } as Awaited<ReturnType<typeof apiClient.getClassReportCard>>);
    const classKey = ["reports", "class-report-card", "teacher-1", "cls-3a", "en"];
    const classPage = await renderPrintRoute(
      <ClassReportCardPrintPage locale="en" classId="cls-3a" />
    );
    try {
      await vi.waitFor(() =>
        expect(classPage.container.textContent).toContain("Class Mastery & Consistency Summary")
      );
      expect(queryClient.getQueryData(classKey)).toBeDefined();
      await act(async () => {
        useAuthStore.getState().markSessionExpired();
      });
      await vi.waitFor(() =>
        expect(classPage.container.textContent).not.toContain("Class Mastery & Consistency Summary")
      );
      expect(classPage.container.textContent).not.toContain("Print / Save as PDF");
      expect(classPage.container.textContent).toContain(resources.en.reports.actions.sessionExpired);
      expect(queryClient.getQueryData(classKey)).toBeUndefined();
    } finally {
      await act(async () => classPage.root.unmount());
    }
  });

  it("marks early weak skills softly and shows a dash without a finished session", async () => {
    type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
    useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 1 } as User);
    const skill = (code: string, attemptsCount: number, correctCount: number, hasFullSession: boolean) => ({
      code,
      name: code,
      grade: 1,
      curricula: ["SINGAPORE_MOE"],
      category: "CORE",
      difficulty: 1,
      templateCode: code,
      nationalAvgPct: null,
      attemptsCount,
      correctCount,
      proficiencyPct: Math.floor((correctCount * 100) / attemptsCount),
      proficiencyTier: attemptsCount < 10 ? ("INCOMPLETE" as const) : ("BEGINNING" as const),
      bestSessionScore: 0,
      bestStars: 0,
      hasFullSession,
    });
    const early = skill("early-weak", 4, 2, false);
    const zero = skill("zero-of-ten", 10, 0, true);
    vi.spyOn(apiClient, "getStudentReportCard").mockResolvedValue({
      grade: 1,
      curriculum: "ALL",
      studentName: "Raka P.",
      localDate: "2026-12-28",
      attemptedSkills: 2,
      totalSkills: 2,
      streak: { hasRecord: false },
      weeklyConsistency: { hasRecordedHistory: false, days: [] },
      strengths: [],
      focusAreas: [zero, early],
      recommendedLessons: [],
      skills: [early, zero],
    } as unknown as Awaited<ReturnType<typeof apiClient.getStudentReportCard>>);
    const { root, container } = await renderPrintRoute(
      <StudentReportCardPrintPage
        locale="en"
        search={{ curriculum: "ALL", grade: 1, from: "report" }}
      />
    );
    try {
      await vi.waitFor(() => expect(container.querySelectorAll("tbody tr")).toHaveLength(2));
      const bestScores = Array.from(container.querySelectorAll("tbody tr")).map(
        (row) => row.lastElementChild?.textContent
      );
      expect(bestScores).toEqual(["–", "0/10"]);
      const focus = Array.from(container.querySelectorAll("li")).map((li) => li.textContent);
      expect(focus).toEqual(["zero-of-ten0%", "early-weakWorth another look: 2 of 4 correct"]);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it.each([
    ["en", "Not practiced yet", "Early data", "Not enough data yet. Practice 3 more skills. Answer 25 more questions.", "1 of 3", "Dec 25"],
    ["id", "Belum dilatih", "Data awal", "Belum cukup data. Latih 3 keterampilan lagi. Jawab 25 soal lagi.", "1 dari 3", "25 Des"],
  ] as const)("tells unpracticed skills and early data apart in %s", async (locale, untouched, early, notEnough, practiced, day) => {
    type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
    useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 1 } as User);
    const skill = (code: string, attemptsCount: number, correctCount: number) => ({
      code,
      name: code,
      grade: 1,
      attemptsCount,
      correctCount,
      proficiencyPct: attemptsCount ? Math.round((correctCount * 100) / attemptsCount) : 0,
      proficiencyTier: "INCOMPLETE" as const,
      bestSessionScore: 0,
      bestStars: 0,
    });
    const base = {
      grade: 1,
      curriculum: "ALL",
      studentName: "Raka P.",
      localDate: "2026-12-28",
      incompleteCount: 3,
      attemptedSkills: 1,
      totalSkills: 3,
      overallProficiencyPct: 100,
      overallCorrectPct: 0,
      hasOverall: false,
      skillsUntilOverall: 3,
      answersUntilOverall: 25,
      streak: { hasRecord: false },
      weeklyConsistency: {
        hasRecordedHistory: true,
        days: [{ date: "2026-12-25", status: "COMPLETED", orbitCompleted: true }],
      },
      strengths: [],
      focusAreas: [],
      recommendedLessons: [],
      skills: [skill("untouched", 0, 0), skill("early", 1, 1), skill("other", 0, 0)],
    };
    const spy = vi.spyOn(apiClient, "getStudentReportCard");
    type Card = Awaited<ReturnType<typeof apiClient.getStudentReportCard>>;
    spy.mockResolvedValue(base as unknown as Card);
    const page = <StudentReportCardPrintPage locale={locale} search={{ curriculum: "ALL", grade: 1, from: "report" }} />;
    const { root, container } = await renderPrintRoute(page, locale);
    try {
      await vi.waitFor(() => expect(container.querySelectorAll("tbody tr")).toHaveLength(3));
      const rows = Array.from(container.querySelectorAll("tbody tr")).map((row) =>
        Array.from(row.children).map((cell) => cell.textContent)
      );
      expect(rows[0]!.slice(3, 5)).toEqual([untouched, "–"]);
      expect(rows[1]!.slice(3, 5)).toEqual([early, "100%"]);
      const box = container.querySelector('[data-testid="practiced-correct"]')!;
      expect(box.textContent).toContain(notEnough);
      expect(box.textContent).not.toContain("%");
      expect(container.textContent).toContain(practiced);
      expect(container.textContent).toContain(day);
      expect(container.textContent).not.toContain("12-25");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("shows the share of correct answers with the number of answers behind it", async () => {
    type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
    useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 1 } as User);
    vi.spyOn(apiClient, "getStudentReportCard").mockResolvedValue({
      grade: 1,
      curriculum: "ALL",
      studentName: "Raka P.",
      localDate: "2026-12-28",
      incompleteCount: 28,
      attemptedSkills: 8,
      totalSkills: 33,
      hasOverall: true,
      overallCorrectPct: 52,
      correctAnswers: 17,
      answeredQuestions: 33,
      streak: { hasRecord: false },
      weeklyConsistency: { hasRecordedHistory: false, days: [] },
      strengths: [],
      focusAreas: [],
      recommendedLessons: [],
      skills: [],
    } as unknown as Awaited<ReturnType<typeof apiClient.getStudentReportCard>>);
    const { root, container } = await renderPrintRoute(
      <StudentReportCardPrintPage locale="en" search={{ curriculum: "ALL", grade: 1, from: "report" }} />
    );
    try {
      await vi.waitFor(() => expect(container.querySelector('[data-testid="practiced-correct"]')?.textContent).toContain("52%"));
      expect(container.querySelector('[data-testid="practiced-correct"]')?.textContent).toContain("17 of the latest 33 answers");
      expect(container.textContent).toContain("8 of 33 skills practiced");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
