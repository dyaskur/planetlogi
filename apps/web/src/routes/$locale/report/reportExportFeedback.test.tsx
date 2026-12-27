// @vitest-environment jsdom

import { act, type ReactNode } from "react";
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
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError, type CsvDownloadResult } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ParentPortalPage } from "../parent/ParentPortalPage";
import { TeacherPortalPage } from "../teacher/TeacherPortalPage";
import { ReportPage } from "./ReportPage";

vi.mock("./downloadCsv", () => ({ triggerCsvDownload: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;

async function renderRoute(element: ReactNode): Promise<{ container: HTMLElement }> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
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
      blankRoute("/report/print"),
      blankRoute("/parent"),
      blankRoute("/teacher"),
      blankRoute("/teacher/classes/$classId/report/print"),
      blankRoute("/assignments"),
      blankRoute("/training"),
      blankRoute("/academy"),
    ]),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/en/view"] }),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return { container };
}

function childProfile(studentId: string, firstName: string, grade: number) {
  return {
    studentId,
    firstName,
    grade,
    schoolName: "",
    nextPromotionDate: "",
    birthday: "",
    gender: "",
    avatarItemId: "astro_fox",
  };
}

function deferredCsv() {
  let resolve!: (value: CsvDownloadResult) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<CsvDownloadResult>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

it("does not show child A's CSV completion under child B after switching mid-export", async () => {
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [
      childProfile("child-a", "Raka", 3),
      childProfile("child-b", "Dina", 1),
    ],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getParentOverview").mockImplementation(async (_locale, childId) => ({
    child: childId === "child-b" ? childProfile("child-b", "Dina", 1) : childProfile("child-a", "Raka", 3),
    streakDays: 0,
    cryoShields: 0,
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    focusSkills: [],
    strengthSkills: [],
  }));
  const pending = deferredCsv();
  vi.spyOn(apiClient, "downloadStudentReportCsv").mockReturnValue(pending.promise);

  const { container } = await renderRoute(<ParentPortalPage locale="en" />);
  const exportButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.reports.actions.downloadCsv)
    );
  await vi.waitFor(() => expect(exportButton()).toBeTruthy());
  await act(async () => {
    exportButton()!.click();
  });

  const select = container.querySelector<HTMLSelectElement>("#parent-portal-child");
  await vi.waitFor(() => expect(select).toBeTruthy());
  await act(async () => {
    select!.value = "child-b";
    select!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    pending.resolve({ blob: new Blob(["Date\r\n"]), filename: "planetlogi-student-progress-all-en.csv" });
    await pending.promise;
  });

  expect(container.textContent).not.toContain(resources.en.reports.actions.csvReady);
  expect(container.querySelector('[role="status"]')?.textContent ?? "").not.toContain(
    resources.en.reports.actions.csvReady
  );
});

it("does not show child A's CSV error under child B after switching mid-export", async () => {
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [
      childProfile("child-a", "Raka", 3),
      childProfile("child-b", "Dina", 1),
    ],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getParentOverview").mockImplementation(async (_locale, childId) => ({
    child: childId === "child-b" ? childProfile("child-b", "Dina", 1) : childProfile("child-a", "Raka", 3),
    streakDays: 0,
    cryoShields: 0,
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    focusSkills: [],
    strengthSkills: [],
  }));
  const pending = deferredCsv();
  vi.spyOn(apiClient, "downloadStudentReportCsv").mockReturnValue(pending.promise);

  const { container } = await renderRoute(<ParentPortalPage locale="en" />);
  const exportButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.reports.actions.downloadCsv)
    );
  await vi.waitFor(() => expect(exportButton()).toBeTruthy());
  await act(async () => {
    exportButton()!.click();
  });

  const select = container.querySelector<HTMLSelectElement>("#parent-portal-child");
  await vi.waitFor(() => expect(select).toBeTruthy());
  await act(async () => {
    select!.value = "child-b";
    select!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    pending.reject(new ApiError(500, "export failed"));
    await pending.promise.catch(() => undefined);
  });

  expect(container.textContent).not.toContain(resources.en.reports.actions.exportError);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").not.toContain(
    resources.en.reports.actions.exportError
  );
});

it("does not show class A's CSV completion under class B after switching mid-export", async () => {
  useAuthStore.getState().setUser({ id: "teacher-1", role: "TEACHER" } as User);
  const classroom = (id: string, name: string, grade: number) => ({
    id,
    schoolId: "school-a",
    schoolName: "School A",
    name,
    grade,
    teacherId: "teacher-1",
    academicYear: 2026,
    rolloverMonth: 7,
    rolloverDay: 1,
    timezone: "Asia/Jakarta",
    currentCalendarAcademicYear: 2026,
    nextRolloverDate: "2027-07-01",
    rolloverEligible: false,
    students: [],
  });
  vi.spyOn(apiClient, "getTeacherClasses").mockResolvedValue({
    classes: [classroom("class-a", "3-Alpha", 3), classroom("class-b", "3-Beta", 3)],
  });
  vi.spyOn(apiClient, "getTeacherClassHeatmap").mockResolvedValue({ cells: [], assignments: [] });
  const pending = deferredCsv();
  vi.spyOn(apiClient, "downloadClassReportCsv").mockReturnValue(pending.promise);

  const { container } = await renderRoute(<TeacherPortalPage locale="en" />);
  const exportButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.reports.actions.exportClassCsv)
    );
  await vi.waitFor(() => expect(exportButton()).toBeTruthy());
  await act(async () => {
    exportButton()!.click();
  });

  const select = container.querySelector<HTMLSelectElement>("select");
  await vi.waitFor(() => expect(select).toBeTruthy());
  await act(async () => {
    select!.value = "class-b";
    select!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    pending.resolve({ blob: new Blob(["Date\r\n"]), filename: "planetlogi-class-progress-g3-en.csv" });
    await pending.promise;
  });

  expect(container.textContent).not.toContain(resources.en.reports.actions.csvReady);
});

it("does not show child A's CSV completion under child B on the report page", async () => {
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [
      childProfile("child-a", "Raka", 3),
      childProfile("child-b", "Dina", 1),
    ],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getProficiencyReport").mockImplementation(
    async (_curriculum, _grade, _locale, childId) => ({
      studentId: childId,
      masteryCount: 0,
      competentCount: 0,
      beginningCount: 0,
      incompleteCount: 0,
      skills: [],
    })
  );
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
  const pending = deferredCsv();
  vi.spyOn(apiClient, "downloadStudentReportCsv").mockReturnValue(pending.promise);

  const { container } = await renderRoute(<ReportPage locale="en" />);
  const exportButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.reports.actions.downloadCsv)
    );
  await vi.waitFor(() => expect(exportButton()).toBeTruthy());
  const picker = () =>
    container.querySelector<HTMLSelectElement>('option[value="child-b"]')?.closest("select");
  await vi.waitFor(() => expect(picker()).toBeTruthy());
  await act(async () => {
    exportButton()!.click();
  });
  await act(async () => {
    const select = picker()!;
    select.value = "child-b";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    pending.resolve({ blob: new Blob(["Date\r\n"]), filename: "planetlogi-student-progress-all-en.csv" });
    await pending.promise;
  });

  expect(container.textContent).not.toContain(resources.en.reports.actions.csvReady);
});
