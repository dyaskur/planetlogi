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
import { createInstance, type i18n as I18nInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ParentSkillInsights } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ParentPortalPage } from "./ParentPortalPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().dismissSessionExpired();
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;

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

function emptyOverview(studentId: string, firstName: string, grade: number) {
  return {
    child: childProfile(studentId, firstName, grade),
    streakDays: 0,
    cryoShields: 0,
    masteryCount: 0,
    competentCount: 0,
    beginningCount: 0,
    incompleteCount: 0,
    focusSkills: [],
    strengthSkills: [],
  };
}

async function renderParentPortal(
  locale: Locale = "en"
): Promise<{ container: HTMLElement; i18n: I18nInstance }> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/$locale",
    component: () => <Outlet />,
  });
  const parentRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/parent",
    component: () => <ParentPortalPage locale={i18n.language as Locale} />,
  });
  const blankRoute = (path: string) =>
    createRoute({ getParentRoute: () => localeRoute, path, component: () => null });
  const routeTree = rootRoute.addChildren([
    localeRoute.addChildren([
      parentRoute,
      blankRoute("/login"),
      blankRoute("/report/print"),
      blankRoute("/assignments"),
      blankRoute("/academy"),
      blankRoute("/training"),
    ]),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [`/${locale}/parent`] }),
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
  return { container, i18n };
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

const weakPictographInsights = (studentId: string, locale: Locale): ParentSkillInsights => ({
  studentId,
  studentName: "Raka P.",
  grade: 1,
  locale,
  curriculum: "ALL",
  generatedAt: "2026-12-27T12:00:00Z",
  status: "NEEDS_SUPPORT",
  attemptedSkillsCount: 1,
  weakSkillsCount: 1,
  sparseSkillsCount: 0,
  masteredSkillsCount: 0,
  unattemptedCount: 2,
  prioritySkills: [
    {
      skillCode: "data-pictograph-read",
      skillName: locale === "id" ? "Membaca Grafik Gambar" : "Reading Picture Graphs",
      topicCode: "g1-mul-div-graphs",
      topicName: locale === "id" ? "Grafik & Data" : "Graphs & Data",
      grade: 1,
      proficiencyTier: "BEGINNING",
      proficiencyPct: 40,
      attemptsCount: 10,
      correctCount: 4,
      sampleTarget: 10,
      lastPracticedAt: "2026-12-26",
      priorityReason: "WEAK_BEGINNING",
      explanationKey: "reports:parentInsights.explanations.WEAK_BEGINNING",
      explanation: "",
      activityKind: "PICTURE_GRAPH",
      activityKey: "reports:parentInsights.activities.PICTURE_GRAPH",
      homeActivity: "",
      lessonCode: "g1-sp-l3",
      lessonTitle:
        locale === "id" ? "Menjelajahi Grafik Gambar" : "Exploring Picture Graphs",
      lessonTopicTitle: locale === "id" ? "Bentuk & Grafik" : "Shapes & Graphs",
      lessonGrade: 1,
    },
  ],
  neverAttempted: [
    {
      skillCode: "measure-length-compare",
      skillName: locale === "id" ? "Membandingkan Panjang" : "Comparing Lengths",
      topicCode: "g1-measurement-time-money",
      topicName: locale === "id" ? "Pengukuran" : "Measurement",
      grade: 1,
      proficiencyPct: null,
      activityKind: "LENGTH",
      activityKey: "reports:parentInsights.activities.LENGTH",
      homeActivity: "",
      lessonCode: "g1-mt-l2",
      lessonTitle: locale === "id" ? "Panjang & Penggaris" : "Length & Rulers",
    },
  ],
});

describe("ParentPortalPage weak-skill insights (#122)", () => {
  it("shows concrete counting/comparison home activity for weak picture-graph skill with read-only lesson title", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [childProfile("child-a", "Raka", 1)],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
    vi.spyOn(apiClient, "getParentOverview").mockResolvedValue(emptyOverview("child-a", "Raka", 1));
    vi.spyOn(apiClient, "getParentSkillInsights").mockResolvedValue(
      weakPictographInsights("child-a", "en")
    );

    const { container } = await renderParentPortal("en");
    const section = () => container.querySelector('[data-testid="parent-skill-insights"]');
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );

    const text = section()!.textContent ?? "";
    expect(text).toContain("Reading Picture Graphs");
    expect(text).toContain("4 / 10 correct");
    expect(text).toContain("2026-12-26");
    expect(text.toLowerCase()).toContain("count");
    expect(text.toLowerCase()).toContain("compare");
    expect(text).toContain("Exploring Picture Graphs");

    // Never-attempted skill is separated without any zero percentage badge.
    const unattempted = container.querySelector('[data-testid="unattempted-skill-measure-length-compare"]');
    expect(unattempted).toBeTruthy();
    expect(unattempted!.textContent).toContain(resources.en.reports.parentInsights.neverAttemptedBadge);
    expect(unattempted!.textContent).not.toContain("0%");

    // Verify no scored-attempt button or Academy/Training link is exposed inside insights.
    expect(section()!.querySelectorAll("a, button").length).toBe(0);
  });

  it("clears stale sibling insights immediately when switching children and ignores late responses", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [
        childProfile("child-a", "Raka", 1),
        childProfile("child-b", "Dina", 2),
      ],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
    vi.spyOn(apiClient, "getParentOverview").mockImplementation(async (_loc, cid) =>
      cid === "child-b"
        ? emptyOverview("child-b", "Dina", 2)
        : emptyOverview("child-a", "Raka", 1)
    );

    const childBDeferred = makeDeferred<ParentSkillInsights>();
    vi.spyOn(apiClient, "getParentSkillInsights").mockImplementation(async (params) => {
      if (params.childId === "child-b") {
        return childBDeferred.promise;
      }
      return weakPictographInsights("child-a", "en");
    });

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );

    const select = container.querySelector<HTMLSelectElement>("#parent-portal-child")!;
    await act(async () => {
      select.value = "child-b";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // Immediately after switching, Child A's weak skill must NOT flash or remain visible.
    const section = container.querySelector('[data-testid="parent-skill-insights"]')!;
    expect(section.textContent).not.toContain("Reading Picture Graphs");
    expect(section.textContent).toContain(resources.en.reports.parentInsights.loading);

    // Resolve Child B with ALL_MASTERED state.
    await act(async () => {
      childBDeferred.resolve({
        studentId: "child-b",
        studentName: "Dina M.",
        grade: 2,
        locale: "en",
        curriculum: "ALL",
        generatedAt: "2026-12-27T12:00:00Z",
        status: "ALL_MASTERED",
        attemptedSkillsCount: 2,
        weakSkillsCount: 0,
        sparseSkillsCount: 0,
        masteredSkillsCount: 2,
        unattemptedCount: 0,
        prioritySkills: [],
        neverAttempted: [],
      });
      await childBDeferred.promise;
    });

    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="insights-all-mastered"]')).toBeTruthy()
    );
    expect(section.textContent).not.toContain("Reading Picture Graphs");
  });

  it("ignores a late in-flight response for the previous child after switching siblings", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [
        childProfile("child-a", "Raka", 1),
        childProfile("child-b", "Dina", 2),
      ],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
    vi.spyOn(apiClient, "getParentOverview").mockImplementation(async (_loc, cid) =>
      cid === "child-b"
        ? emptyOverview("child-b", "Dina", 2)
        : emptyOverview("child-a", "Raka", 1)
    );

    const childADeferred = makeDeferred<ParentSkillInsights>();
    vi.spyOn(apiClient, "getParentSkillInsights").mockImplementation(async (params) => {
      if (params.childId === "child-b") {
        return {
          studentId: "child-b",
          studentName: "Dina M.",
          grade: 2,
          locale: "en",
          curriculum: "ALL",
          generatedAt: "2026-12-27T12:00:00Z",
          status: "NO_HISTORY",
          attemptedSkillsCount: 0,
          weakSkillsCount: 0,
          sparseSkillsCount: 0,
          masteredSkillsCount: 0,
          unattemptedCount: 0,
          prioritySkills: [],
          neverAttempted: [],
        };
      }
      return childADeferred.promise;
    });

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector("#parent-portal-child")).toBeTruthy()
    );

    const select = container.querySelector<HTMLSelectElement>("#parent-portal-child")!;
    await act(async () => {
      select.value = "child-b";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="insights-empty-history"]')).toBeTruthy()
    );

    await act(async () => {
      childADeferred.resolve(weakPictographInsights("child-a", "en"));
      await childADeferred.promise;
    });

    expect(container.querySelector('[data-testid="insights-empty-history"]')).toBeTruthy();
    expect(container.textContent).not.toContain("Reading Picture Graphs");
  });

  it("updates all insight labels when switching locale from EN to ID", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [childProfile("child-a", "Raka", 1)],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
    vi.spyOn(apiClient, "getParentOverview").mockImplementation(async () =>
      emptyOverview("child-a", "Raka", 1)
    );
    vi.spyOn(apiClient, "getParentSkillInsights").mockImplementation(async (params) =>
      weakPictographInsights("child-a", params.locale === "id" ? "id" : "en")
    );

    const { container, i18n } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );
    expect(container.textContent).toContain(resources.en.reports.parentInsights.title);
    expect(container.textContent).toContain(resources.en.reports.parentInsights.homeActivityLabel);

    await act(async () => {
      await i18n.changeLanguage("id");
    });

    await vi.waitFor(() => {
      const txt = container.querySelector('[data-testid="parent-skill-insights"]')?.textContent ?? "";
      expect(txt).toContain(resources.id.reports.parentInsights.homeActivityLabel);
    });
    const text = container.querySelector('[data-testid="parent-skill-insights"]')!.textContent ?? "";
    expect(text).toContain(resources.id.reports.parentInsights.title);
    expect(text).toContain(resources.id.reports.parentInsights.homeActivityLabel);
    expect(text).toContain(resources.id.reports.parentInsights.neverAttemptedTitle);
    expect(text).toContain(resources.id.reports.parentInsights.activities.PICTURE_GRAPH);
    expect(text).not.toContain(resources.en.reports.parentInsights.homeActivityLabel);
  });

  it("shows localized unauthorized error when the API rejects an unlinked child", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [childProfile("child-a", "Raka", 1)],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
    vi.spyOn(apiClient, "getParentOverview").mockResolvedValue(emptyOverview("child-a", "Raka", 1));
    vi.spyOn(apiClient, "getParentSkillInsights").mockRejectedValue(
      new ApiError(403, "not authorized")
    );

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="parent-skill-insights"] [role="alert"]')).toBeTruthy()
    );
    expect(container.textContent).toContain(resources.en.reports.parentInsights.unauthorized);
  });

  it("hides cached sibling insights until overview re-validation completes when switching back", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [
        childProfile("child-a", "Raka", 1),
        childProfile("child-b", "Dina", 2),
      ],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);

    let childAOverviewCalls = 0;
    const childARevalidate = makeDeferred<ReturnType<typeof emptyOverview>>();
    vi.spyOn(apiClient, "getParentOverview").mockImplementation(async (_loc, cid) => {
      if (cid === "child-b") {
        return emptyOverview("child-b", "Dina", 2);
      }
      childAOverviewCalls += 1;
      if (childAOverviewCalls >= 2) {
        return childARevalidate.promise;
      }
      return emptyOverview("child-a", "Raka", 1);
    });

    vi.spyOn(apiClient, "getParentSkillInsights").mockImplementation(async (params) => {
      if (params.childId === "child-b") {
        return {
          studentId: "child-b",
          studentName: "Dina M.",
          grade: 2,
          locale: "en",
          curriculum: "ALL",
          generatedAt: "2026-12-27T12:00:00Z",
          status: "ALL_MASTERED",
          attemptedSkillsCount: 2,
          weakSkillsCount: 0,
          sparseSkillsCount: 0,
          masteredSkillsCount: 2,
          unattemptedCount: 0,
          prioritySkills: [],
          neverAttempted: [],
        };
      }
      return weakPictographInsights("child-a", "en");
    });

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );

    const select = container.querySelector<HTMLSelectElement>("#parent-portal-child")!;
    await act(async () => {
      select.value = "child-b";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="insights-all-mastered"]')).toBeTruthy()
    );

    // Switch back to Child A while Child A's overview re-validation is still pending.
    await act(async () => {
      select.value = "child-a";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const section = container.querySelector('[data-testid="parent-skill-insights"]');
    expect(section).toBeTruthy();
    expect(section!.textContent).not.toContain("Reading Picture Graphs");
    expect(section!.textContent).toContain(resources.en.reports.parentInsights.loading);

    // Once overview validation resolves, Child A's insights render again.
    await act(async () => {
      childARevalidate.resolve(emptyOverview("child-a", "Raka", 1));
      await childARevalidate.promise;
    });
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );
  });

  it("hides cached overview and insights immediately when authorization refetch fails", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [
        childProfile("child-a", "Raka", 1),
        childProfile("child-b", "Dina", 2),
      ],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);

    let childAOverviewCalls = 0;
    vi.spyOn(apiClient, "getParentOverview").mockImplementation(async (_loc, cid) => {
      if (cid === "child-b") {
        return emptyOverview("child-b", "Dina", 2);
      }
      childAOverviewCalls += 1;
      if (childAOverviewCalls >= 2) {
        throw new ApiError(403, "not authorized");
      }
      return emptyOverview("child-a", "Raka", 1);
    });
    vi.spyOn(apiClient, "getParentSkillInsights").mockImplementation(async (params) => {
      if (params.childId === "child-b") {
        return {
          studentId: "child-b",
          studentName: "Dina M.",
          grade: 2,
          locale: "en",
          curriculum: "ALL",
          generatedAt: "2026-12-27T12:00:00Z",
          status: "ALL_MASTERED",
          attemptedSkillsCount: 2,
          weakSkillsCount: 0,
          sparseSkillsCount: 0,
          masteredSkillsCount: 2,
          unattemptedCount: 0,
          prioritySkills: [],
          neverAttempted: [],
        };
      }
      return weakPictographInsights("child-a", "en");
    });

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );

    const select = container.querySelector<HTMLSelectElement>("#parent-portal-child")!;
    await act(async () => {
      select.value = "child-b";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="insights-all-mastered"]')).toBeTruthy()
    );

    // Switch back to Child A whose overview authorization refetch now fails with 403.
    await act(async () => {
      select.value = "child-a";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await vi.waitFor(() =>
      expect(container.textContent).toContain(resources.en.portals.parentPortal.loadError)
    );
    expect(container.querySelector('[data-testid="parent-skill-insights"]')).toBeNull();
    expect(container.textContent).not.toContain("Reading Picture Graphs");
  });

  it("hides overview and insights when session is marked expired", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
      children: [childProfile("child-a", "Raka", 1)],
    } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
    vi.spyOn(apiClient, "getParentOverview").mockResolvedValue(emptyOverview("child-a", "Raka", 1));
    vi.spyOn(apiClient, "getParentSkillInsights").mockResolvedValue(
      weakPictographInsights("child-a", "en")
    );

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="priority-skill-data-pictograph-read"]')).toBeTruthy()
    );

    await act(async () => {
      useAuthStore.getState().markSessionExpired();
    });

    expect(container.querySelector('[data-testid="parent-skill-insights"]')).toBeNull();
    expect(container.textContent).not.toContain("Reading Picture Graphs");
  });

  it("hides overview and insights when children query fails", async () => {
    useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT" } as User);
    vi.spyOn(apiClient, "getProfileChildren").mockRejectedValue(
      new ApiError(401, "session expired")
    );
    vi.spyOn(apiClient, "getParentOverview").mockResolvedValue(emptyOverview("child-a", "Raka", 1));
    vi.spyOn(apiClient, "getParentSkillInsights").mockResolvedValue(
      weakPictographInsights("child-a", "en")
    );

    const { container } = await renderParentPortal("en");
    await vi.waitFor(() =>
      expect(container.textContent).toContain(resources.en.portals.parentPortal.loadError)
    );
    expect(container.querySelector('[data-testid="parent-skill-insights"]')).toBeNull();
    expect(container.textContent).not.toContain("Reading Picture Graphs");
  });
});
