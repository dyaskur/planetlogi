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
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewQueueCard } from "./ReviewQueueCard";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getReviewQueue: vi.fn(),
  },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  useAccountScope: () => "stu-1",
}));

function makeI18n(locale: Locale) {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources: structuredClone(resources),
    ns: Object.keys(resources.en),
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });
  return instance;
}

async function flush(ticks = 4) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe("Issue #121 ReviewQueueCard", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function mount(node: React.ReactNode, locale: Locale = "en") {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const localeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "$locale",
      component: () => <Outlet />,
    });
    const trainingRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: "training",
      component: () => <>{node}</>,
    });
    const academyRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: "academy",
      component: () => <div>Academy</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([
        localeRoute.addChildren([trainingRoute, academyRoute]),
      ]),
      history: createMemoryHistory({ initialEntries: [`/${locale}/training`] }),
    });
    await act(async () => {
      await router.load();
      root.render(
        <I18nextProvider i18n={makeI18n(locale)}>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
  }

  it("renders a distinct empty-queue state without a failure alert or retry", async () => {
    mocks.apiClient.getReviewQueue.mockResolvedValue({
      localDate: "2026-12-28",
      timezone: "Asia/Jakarta",
      dueCount: 0,
      skills: [],
    });

    await mount(<ReviewQueueCard locale="en" onPractice={vi.fn()} />, "en");

    expect(container.textContent).toContain(resources.en.training.reviewQueue.title);
    expect(container.textContent).toContain(resources.en.training.reviewQueue.empty);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some((b) =>
        b.textContent?.includes(resources.en.common.common.retry)
      )
    ).toBe(false);
  });

  it("renders a distinct failed-request state with retry that reloads the queue", async () => {
    const retryLabel = resources.en.common.common.retry;
    mocks.apiClient.getReviewQueue
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce({
        localDate: "2026-12-28",
        timezone: "Asia/Jakarta",
        dueCount: 1,
        skills: [
          {
            skillCode: "num-add-within-20",
            skillName: "Addition within 20",
            grade: 1,
            topicCode: "whole-numbers",
            topicName: "Whole Numbers",
            nextReviewDate: "2026-12-28",
            intervalDays: 1,
            successStreak: 1,
            overdueDays: 0,
            lessonCode: "g1-wn-l1",
            openMistakeRefs: [],
          },
        ],
      });

    await mount(<ReviewQueueCard locale="en" onPractice={vi.fn()} />, "en");

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain(resources.en.training.reviewQueue.loadError);
    expect(container.textContent).not.toContain(resources.en.training.reviewQueue.empty);

    const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(retryLabel)
    );
    expect(retryBtn).toBeDefined();
    expect(retryBtn?.className).toContain("min-h-11");

    await act(async () => {
      retryBtn!.click();
    });
    await flush();

    expect(mocks.apiClient.getReviewQueue).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Addition within 20");
  });

  it("renders Indonesian due skills with practice, tutorial, overdue, and merged mistake references", async () => {
    const onPractice = vi.fn();
    mocks.apiClient.getReviewQueue.mockResolvedValue({
      localDate: "2026-12-28",
      timezone: "Asia/Jakarta",
      dueCount: 1,
      skills: [
        {
          skillCode: "num-add-within-20",
          skillName: "Penjumlahan sampai 20",
          grade: 1,
          topicCode: "whole-numbers",
          topicName: "Bilangan Bulat",
          nextReviewDate: "2026-12-26",
          intervalDays: 1,
          successStreak: 0,
          overdueDays: 2,
          lessonCode: "g1-wn-l1",
          openMistakeRefs: [{ id: "mistake-1", wrongCount: 2 }],
        },
      ],
    });

    await mount(<ReviewQueueCard locale="id" onPractice={onPractice} />, "id");

    expect(container.textContent).toContain(resources.id.training.reviewQueue.title);
    expect(container.textContent).toContain("Penjumlahan sampai 20");
    expect(container.textContent).toContain("Terlambat 2 hari");
    expect(container.textContent).toContain("1 catatan salah terbuka");

    const tutorialLink = container.querySelector("a[href*='/id/academy']") as HTMLAnchorElement | null;
    expect(tutorialLink).not.toBeNull();
    expect(tutorialLink?.getAttribute("href")).toContain("lesson=g1-wn-l1");
    expect(tutorialLink?.className).toContain("min-h-11");

    const practiceBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.id.training.practiceBtn)
    );
    expect(practiceBtn?.className).toContain("min-h-11");
    await act(async () => {
      practiceBtn!.click();
    });
    expect(onPractice).toHaveBeenCalledWith("num-add-within-20");
  });
});
