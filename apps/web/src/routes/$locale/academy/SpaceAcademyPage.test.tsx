// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as loadWorkedExampleMod from "./examples/loadWorkedExample";
import type { WorkedExampleDTO } from "./examples/types";
import { SpaceAcademyPage } from "./SpaceAcademyPage";

const mocks = vi.hoisted(() => ({
  apiClient: {
    getAcademyTopics: vi.fn(),
    getAcademyLesson: vi.fn(),
    getCurricula: vi.fn(),
    getSkills: vi.fn(),
    saveAcademyDraft: vi.fn(),
    checkAcademyAnswer: vi.fn(),
    revealAcademyHint: vi.fn(),
    toggleAcademySelfCheck: vi.fn(),
    retryAcademyScroll: vi.fn(),
    freshAcademySet: vi.fn(),
  },
  navigate: vi.fn(),
  openLoginModal: vi.fn(),
  authState: {
    user: null as { id: string; role: string; displayName: string; grade: number } | null,
    openLoginModal: () => {},
  },
  movieFailureTrigger: null as ((failed: boolean) => void) | null,
}));

// Worked-example fixtures must stay media-free as new movies are authored.
vi.mock("./movie/lessonMovies", async (original) => {
  const real = await original<typeof import("./movie/lessonMovies")>();
  return { ...real, isMovieLesson: (code: string) => code !== "g6-ch-l6" && real.isMovieLesson(code) };
});

vi.mock("./movie/LessonMovieSlot", () => ({
  LessonMovieSlot: ({
    lessonCode,
    locale,
    onFailureChange,
  }: {
    lessonCode: string;
    locale: string;
    onFailureChange?: (failed: boolean) => void;
  }) => {
    mocks.movieFailureTrigger = onFailureChange ?? null;
    return (
      <div data-testid="mock-movie-slot" data-lesson={lessonCode} data-locale={locale}>
        Movie {lessonCode} ({locale})
      </div>
    );
  },
}));

mocks.authState.openLoginModal = mocks.openLoginModal;

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    search,
    children,
    className,
  }: {
    to: string;
    params?: { locale?: string; _splat?: string };
    search?: Record<string, string | undefined>;
    children: ReactNode;
    className?: string;
  }) => {
    const base = to
      .replace("$locale", params?.locale ?? "en")
      .replace("$", params?._splat ?? "");
    const qs = search
      ? new URLSearchParams(
          Object.entries(search).filter((e): e is [string, string] => Boolean(e[1]))
        ).toString()
      : "";
    const href = qs ? `${base}?${qs}` : base;
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  },
  useNavigate: () => mocks.navigate,
  useSearch: () => Object.fromEntries(new URLSearchParams(window.location.search).entries()),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  currentSessionGeneration: () => 1,
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["academy", "common", "player"],
    defaultNS: "academy",
  });
  return i18n;
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe("SpaceAcademyPage auth UX", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 } },
    });
    mocks.authState.user = null;
    mocks.openLoginModal.mockClear();
    mocks.navigate.mockReset();
    mocks.apiClient.getAcademyTopics.mockReset();
    mocks.apiClient.getAcademyLesson.mockReset();
    mocks.apiClient.getCurricula.mockReset();
    mocks.apiClient.getSkills.mockReset();
    mocks.apiClient.getSkills.mockResolvedValue({ skills: [] });
    window.history.replaceState({}, "", "/");
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    window.history.replaceState({}, "", "/");
  });

  async function renderPage(locale: Locale) {
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <SpaceAcademyPage locale={locale} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
  }

  for (const locale of ["en", "id"] as const) {
    it(`shows sign-in prompt link and avoids retry storm on guest 401 (${locale})`, async () => {
      mocks.apiClient.getAcademyTopics.mockRejectedValue(new ApiError(401, "authentication required"));

      await renderPage(locale);

      const expectedMsg = resources[locale].academy.signInRequired;
      const unexpectedMsg = resources[locale].academy.loadError;
      const signInLabel = resources[locale].academy.signInAction;

      const alert = container.querySelector('[role="alert"]');
      expect(alert?.textContent).toBe(expectedMsg);
      expect(container.textContent).not.toContain(unexpectedMsg);

      const signInLink = container.querySelector(`a[href="/${locale}/login"]`);
      expect(signInLink?.textContent).toBe(signInLabel);
      expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledTimes(1);
      expect(mocks.openLoginModal).not.toHaveBeenCalled();
    });
  }

  it("keeps login link instead of modal when user is null even if sessionExpired is true", async () => {
    mocks.authState.user = null;
    mocks.apiClient.getAcademyTopics.mockRejectedValue(
      new ApiError(401, "authentication required", undefined, true)
    );

    await renderPage("en");

    expect(container.querySelector('a[href="/en/login"]')?.textContent).toBe("Sign In");
    expect(container.querySelector("button")?.textContent).not.toBe("Sign In");
    expect(mocks.openLoginModal).not.toHaveBeenCalled();
  });

  it("opens login modal when an authenticated user hits sessionExpired 401", async () => {
    mocks.authState.user = { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 1 };
    mocks.apiClient.getAcademyTopics.mockRejectedValue(
      new ApiError(401, "authentication required", undefined, true)
    );

    await renderPage("en");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(resources.en.academy.signInRequired);
    expect(container.querySelector('a[href="/en/login"]')).toBeNull();

    const signInBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "Sign In"
    );
    expect(signInBtn).toBeDefined();
    await act(async () => {
      signInBtn!.click();
    });
    expect(mocks.openLoginModal).toHaveBeenCalledTimes(1);
  });

  it("shows connection loadError and retry button on non-auth 503 error", async () => {
    mocks.apiClient.getAcademyTopics.mockRejectedValue(new ApiError(503, "unavailable"));

    await renderPage("id");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(resources.id.academy.loadError);
    const retryBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === resources.id.common.common.retry
    );
    expect(retryBtn).toBeDefined();
    expect(container.querySelector('a[href="/id/login"]')).toBeNull();
    expect(mocks.apiClient.getAcademyTopics).toHaveBeenCalledTimes(2);
  });

  it("shows sign-in prompt and back button on unauthenticated deep-linked lesson 401", async () => {
    window.history.replaceState({}, "", "/id/academy?lesson=G1-L1");
    mocks.apiClient.getAcademyTopics.mockRejectedValue(new ApiError(401, "authentication required"));
    mocks.apiClient.getAcademyLesson.mockRejectedValue(new ApiError(401, "authentication required"));

    await renderPage("id");

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(resources.id.academy.signInRequired);
    expect(container.querySelector('a[href="/id/login"]')?.textContent).toBe(
      resources.id.academy.signInAction
    );
    const backBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === resources.id.academy.backToTopics
    );
    expect(backBtn).toBeDefined();
    expect(mocks.apiClient.getAcademyLesson).toHaveBeenCalledTimes(1);
  });
});

describe("SpaceAcademyPage media fallbacks & failure handling", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  function makeLesson(code: string, overrides: Record<string, unknown> = {}) {
    return {
      code,
      topicCode: "g1-whole-numbers-1",
      title: "Sample Lesson",
      ageBand: "6-8",
      skillCode: "num-order-within-20",
      storyVideoTitle: "Sample Story",
      conceptVideoTitle: "Sample Concept",
      completionPct: 0,
      scrollEarned: false,
      doAndLearn: [
        {
          index: 1,
          question: {
            id: `q-${code}-1`,
            templateCode: "g1_order_numbers_20",
            seed: 1,
            grade: 1,
            skillCode: "num-order-within-20",
            skillName: "Order Numbers",
            curriculumCode: "SINGAPORE_MOE",
            difficulty: 2,
            inputType: "single_numeric",
            locale: "en",
            stem: "1 + 1 = ?",
            ttsText: "1 plus 1",
            hints: [],
          },
          solved: false,
          lastWrong: false,
        },
      ],
      selfCheck: [{ key: "c1", label: "I can do it", checked: false }],
      ...overrides,
    };
  }

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 } },
    });
    mocks.authState.user = { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 1 };
    mocks.navigate.mockReset();
    mocks.apiClient.getAcademyTopics.mockResolvedValue({ topics: [] });
    mocks.apiClient.getCurricula.mockResolvedValue({ curricula: [] });
    mocks.apiClient.getSkills.mockResolvedValue({ skills: [] });
    mocks.apiClient.saveAcademyDraft.mockReset();
    mocks.apiClient.checkAcademyAnswer.mockReset();
    mocks.apiClient.revealAcademyHint.mockReset();
    mocks.apiClient.toggleAcademySelfCheck.mockReset();
    mocks.apiClient.retryAcademyScroll.mockReset();
    mocks.apiClient.freshAcademySet.mockReset();
    mocks.apiClient.getAcademyLesson.mockReset();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    window.history.replaceState({}, "", "/");
  });

  async function renderLesson(locale: Locale, code: string) {
    window.history.replaceState({}, "", `/${locale}/academy?grade=1&lesson=${code}`);
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <SpaceAcademyPage locale={locale} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
  }

  const screen = {
    async findByRole(role: "button", options: { name: string }) {
      if (role !== "button") {
        throw new Error(`Unsupported role: ${role}`);
      }
      for (let i = 0; i < 100; i++) {
        const match = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
          (btn) => btn.textContent?.trim() === options.name
        );
        if (match) return match;
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
        });
      }
      throw new Error(`Unable to find button named ${options.name}`);
    },
  };

  it("hides empty Story Launch slot and renders read-only worked example with zero mutations when lesson has no media", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLesson("g6-ch-l6"));

    await renderLesson("en", "g6-ch-l6");

    expect(container.textContent).not.toContain(resources.en.academy.stages.storyLaunch.replace("{{num}}. ", ""));
    expect(container.textContent).not.toContain(resources.en.academy.videoPlaceholder);
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();

    const player = container.querySelector('[data-testid="worked-example-player"]');
    expect(player).not.toBeNull();

    const nextBtn = Array.from(player!.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.academy.workedExample.next)
    )!;
    await act(async () => {
      nextBtn.click();
    });

    expect(mocks.apiClient.saveAcademyDraft).not.toHaveBeenCalled();
    expect(mocks.apiClient.checkAcademyAnswer).not.toHaveBeenCalled();
    expect(mocks.apiClient.toggleAcademySelfCheck).not.toHaveBeenCalled();
    expect(mocks.apiClient.retryAcademyScroll).not.toHaveBeenCalled();
  });

  it("keeps real video in Stage 1 and replaces failed concept video in Stage 2 with worked example + retry", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g6-ch-l6", {
        storyVideoUrl: "https://cdn.example.com/story.mp4",
        conceptVideoUrl: "https://cdn.example.com/broken.mp4",
      })
    );

    await renderLesson("en", "g6-ch-l6");

    const videos = container.querySelectorAll("video");
    expect(videos.length).toBe(2);
    expect(container.textContent).toContain(resources.en.academy.media.realVideoBadge);

    // Simulate runtime error on Stage 2 concept clip.
    await act(async () => {
      videos[1]!.dispatchEvent(new Event("error"));
    });
    for (let i = 0; i < 8; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("video").length).toBe(1);
    expect(container.textContent).toContain(resources.en.academy.media.loadFailedWithFallback);
    expect(container.querySelector('[data-testid="worked-example-player"]')).not.toBeNull();

    const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.academy.media.retryVideo)
    );
    expect(retryBtn).toBeDefined();
  });

  it("preserves both real YouTube embeds when healthy and does not render worked example fallback", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g1-wn-l1", {
        storyYoutubeId: "abcdefghijk",
        conceptYoutubeId: "12345678901",
      })
    );

    await renderLesson("en", "g1-wn-l1");

    expect(container.querySelectorAll("iframe").length).toBe(2);
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
    expect(container.textContent).not.toContain(resources.en.academy.stages.watchPlay.replace("{{num}}. ", ""));
  });

  it("explicit YouTube fallback action switches to worked example and retries back to video", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g6-ch-l6", {
        conceptYoutubeId: "12345678901",
      })
    );

    await renderLesson("en", "g6-ch-l6");

    expect(container.querySelectorAll("iframe").length).toBe(1);
    const fallbackBtn = await screen.findByRole("button", {
      name: resources.en.academy.videoFallbackAction,
    });
    expect(fallbackBtn).toBeDefined();
    expect(fallbackBtn.getAttribute("type")).toBe("button");
    expect(fallbackBtn.className).toContain("min-h-[44px]");

    await act(async () => {
      fallbackBtn.click();
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("iframe").length).toBe(0);
    expect(container.querySelector('[data-testid="worked-example-player"]')).not.toBeNull();
    expect(container.textContent).toContain(resources.en.academy.media.loadFailedWithFallback);

    const retryBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes(resources.en.academy.media.retryVideo)
    );
    expect(retryBtn).toBeDefined();

    await act(async () => {
      retryBtn!.click();
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("iframe").length).toBe(1);
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
  });

  it("keeps probing worked-example availability when concept video fails during pending probe", async () => {
    let resolveProbe!: (value: WorkedExampleDTO | null) => void;
    const deferredProbe = new Promise<WorkedExampleDTO | null>((resolve) => {
      resolveProbe = resolve;
    });
    const probeSpy = vi
      .spyOn(loadWorkedExampleMod, "loadWorkedExample")
      .mockReturnValue(deferredProbe);
    const deferredExample: WorkedExampleDTO = {
      lessonCode: "g6-ch-l6",
      grade: 6,
      skillCode: "num-order-within-20",
      title: "Sample Lesson",
      conceptTitle: "Sample Concept",
      source: "mathengine",
      stem: "Deferred worked example prompt",
      conceptSummary: "A summary confirmed after the concept video failed.",
      steps: [{ text: "1 + 1 = 2" }],
      answer: "2",
    };
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g6-ch-l6", {
        conceptYoutubeId: "12345678901",
      })
    );

    try {
      await renderLesson("en", "g6-ch-l6");

      const reloadBtn = await screen.findByRole("button", {
        name: resources.en.academy.videoReloadFallbackAction,
      });
      expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();

      await act(async () => {
        reloadBtn.click();
      });
      for (let i = 0; i < 6; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
        });
      }

      expect(container.querySelectorAll("iframe").length).toBe(0);
      expect(container.textContent).toContain(resources.en.academy.media.loadFailed);
      expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();

      await act(async () => {
        resolveProbe(deferredExample);
        await deferredProbe;
      });
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
        });
      }

      expect(container.querySelector('[data-testid="worked-example-player"]')).not.toBeNull();
      expect(container.textContent).toContain(deferredExample.stem);
      expect(container.textContent).toContain(resources.en.academy.media.loadFailedWithFallback);
    } finally {
      probeSpy.mockRestore();
    }
  });

  it("concept YouTube without walkthrough or worked example never promises worked example fallback", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g9-no-example-l1", {
        conceptYoutubeId: "12345678901",
      })
    );

    await renderLesson("en", "g9-no-example-l1");

    const reloadBtn = await screen.findByRole("button", {
      name: resources.en.academy.videoReloadFallbackAction,
    });
    expect(reloadBtn).toBeDefined();
    expect(container.querySelectorAll("iframe").length).toBe(1);
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some(
        (btn) => btn.textContent?.trim() === resources.en.academy.videoFallbackAction
      )
    ).toBe(false);

    await act(async () => {
      reloadBtn.click();
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("iframe").length).toBe(0);
    expect(container.textContent).toContain(resources.en.academy.media.loadFailed);
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some(
        (btn) => btn.textContent?.trim() === resources.en.academy.videoFallbackAction
      )
    ).toBe(false);

    const retryBtn = await screen.findByRole("button", {
      name: resources.en.academy.media.retryVideo,
    });
    await act(async () => {
      retryBtn.click();
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("iframe").length).toBe(1);
    expect(
      Array.from(container.querySelectorAll("button")).some(
        (btn) => btn.textContent?.trim() === resources.en.academy.videoFallbackAction
      )
    ).toBe(false);
  });

  it("story YouTube reload fallback uses reload copy and restores story iframe on retry", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g6-ch-l6", {
        storyYoutubeId: "abcdefghijk",
      })
    );

    await renderLesson("en", "g6-ch-l6");

    expect(container.querySelectorAll("iframe").length).toBe(1);
    const reloadBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === resources.en.academy.videoReloadFallbackAction
    );
    expect(reloadBtn).toBeDefined();
    const workedExampleFallbackBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === resources.en.academy.videoFallbackAction
    );
    expect(workedExampleFallbackBtn).toBeUndefined();

    await act(async () => {
      reloadBtn!.click();
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("iframe").length).toBe(0);
    expect(container.textContent).toContain(resources.en.academy.media.loadFailed);
    const retryBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes(resources.en.academy.media.retryVideo)
    );
    expect(retryBtn).toBeDefined();

    await act(async () => {
      retryBtn!.click();
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }

    expect(container.querySelectorAll("iframe").length).toBe(1);
  });

  it("hides empty Stage 2 card completely when no worked example exists, and uses compact loadFailed if real video fails", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLesson("g1-unknown-999"));

    await renderLesson("en", "g1-unknown-999");

    expect(container.textContent).not.toContain(resources.en.academy.stages.watchLearn.replace("{{num}}. ", ""));
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();

    // Now test a real concept clip failing when no worked example exists:
    mocks.apiClient.getAcademyLesson.mockResolvedValue(
      makeLesson("g1-unknown-999", {
        conceptVideoUrl: "https://cdn.example.com/broken.mp4",
      })
    );
    queryClient.clear();
    await renderLesson("en", "g1-unknown-999");
    const vid = container.querySelector("video")!;
    await act(async () => {
      vid.dispatchEvent(new Event("error"));
    });
    for (let i = 0; i < 8; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
    expect(container.textContent).toContain(resources.en.academy.media.loadFailed);
    expect(container.textContent).not.toContain(resources.en.academy.media.loadFailedWithFallback);
  });

  it.each([
    ["without a story", {}, ["1. Watch & Learn", "2. Do & Learn (Earn 1 Star Scroll)", "3. Mission Self-Check"]],
    ["with a story", { storyVideoUrl: "https://cdn.example/story.mp4" },
      ["1. Story Launch", "2. Watch & Learn", "3. Do & Learn (Earn 1 Star Scroll)", "4. Mission Self-Check"]],
  ])("numbers the steps from 1 %s", async (_name, media, steps) => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLesson("g6-ch-l6", media));
    await renderLesson("en", "g6-ch-l6");
    const texts = [...container.querySelectorAll("h2, p")].map((n) => n.textContent ?? "").filter((x) => /^\d\. /.test(x));
    expect(texts).toEqual(steps);
  });

  it("focuses the Do & Learn heading (not an empty div) when jumping to Guided Practice", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLesson("g6-ch-l6"));

    await renderLesson("en", "g6-ch-l6");

    const practiceBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.academy.workedExample.goToPractice)
    )!;
    await act(async () => {
      practiceBtn.click();
    });
    expect(document.activeElement?.tagName).toBe("H2");
    expect(document.activeElement?.textContent).toBe("2. Do & Learn (Earn 1 Star Scroll)");
  });

  it("falls back on movie failure and clears stale movieFailed across EN -> ID -> EN round-trip", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLesson("g1-wn-l2"));

    await renderLesson("en", "g1-wn-l2");
    expect(container.querySelector('[data-testid="mock-movie-slot"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();

    // Simulate movie failure in EN -> fallback worked example appears.
    await act(async () => {
      mocks.movieFailureTrigger?.(true);
    });
    for (let i = 0; i < 8; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
    expect(container.querySelector('[data-testid="worked-example-player"]')).not.toBeNull();

    // Switch to ID -> clean retry, no duplicate Stage 2 fallback.
    await renderLesson("id", "g1-wn-l2");
    expect(container.querySelector('[data-testid="mock-movie-slot"]')?.getAttribute("data-locale")).toBe("id");
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();

    // Switch back to EN -> stale movieFailed MUST be cleared (no duplicate Stage 2 fallback).
    await renderLesson("en", "g1-wn-l2");
    expect(container.querySelector('[data-testid="mock-movie-slot"]')?.getAttribute("data-locale")).toBe("en");
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
  });

  it("reopening a lesson with a wrong last answer allows typing a new answer", async () => {
    const baseLesson = makeLesson("g1-wn-l4");
    mocks.apiClient.getAcademyLesson.mockResolvedValue({
      ...baseLesson,
      doAndLearn: [
        {
          ...baseLesson.doAndLearn[0]!,
          solved: false,
          lastWrong: true,
          draftAnswer: { answer: "" },
        },
      ],
    });

    await renderLesson("en", "g1-wn-l4");

    const input = container.querySelector("#ans-answer") as HTMLInputElement | null;
    expect(input).not.toBeNull();
    expect(input!.disabled).toBe(false);
    expect(input!.value).toBe("");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "12");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input!.value).toBe("12");

    const tryAgainButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === resources.en.player.tryAgain
    );
    expect(tryAgainButton).toBeUndefined();
    expect(container.textContent).toContain(resources.en.player.wrongBannerRetry);
    expect(container.textContent).not.toContain(resources.en.player.workedSolution);
    expect(container.textContent).not.toMatch(/worked solution/i);
  });

  for (const locale of ["en", "id"] as const) {
    it(`shows localized Try a fresh set action after completion and requests it with the set ID (${locale})`, async () => {
      const base = makeLesson("g1-wn-l4", {
        scrollEarned: true,
        setId: "g1-wn-l4:v1",
        setVersion: 1,
        doAndLearn: [1, 2, 3, 4].map((index) => ({
          index,
          question: {
            id: `q-g1-wn-l4-${index}`,
            templateCode: "g1_order_numbers_20",
            seed: index,
            grade: 1,
            skillCode: "num-order-within-20",
            skillName: "Order Numbers",
            curriculumCode: "SINGAPORE_MOE",
            difficulty: 2,
            inputType: "single_numeric",
            locale,
            stem: `Old question ${index}`,
            ttsText: `old question ${index}`,
            hints: [],
          },
          solved: true,
          lastWrong: false,
          workedSolution: { correctAnswers: { answer: "2" }, steps: [{ text: "1 + 1 = 2" }] },
        })),
      });
      const fresh = {
        ...base,
        setId: "g1-wn-l4:v2",
        setVersion: 2,
        doAndLearn: base.doAndLearn.map((item, i) => ({
          ...item,
          question: { ...item.question, seed: 100 + i, stem: `Fresh question ${i + 1}` },
          solved: false,
          lastWrong: false,
          workedSolution: undefined,
        })),
      };
      mocks.apiClient.getAcademyLesson.mockResolvedValue(base);
      mocks.apiClient.freshAcademySet.mockResolvedValue(fresh);

      await renderLesson(locale, "g1-wn-l4");

      const label = resources[locale].academy.freshSet.action;
      const freshBtn = await screen.findByRole("button", { name: label });
      expect(freshBtn.getAttribute("type")).toBe("button");
      expect(freshBtn.className).toContain("min-h-11");
      expect(container.textContent).toContain(resources[locale].academy.freshSet.hint);
      expect(container.textContent).toContain("Old question 1");

      await act(async () => {
        freshBtn.click();
      });
      for (let i = 0; i < 8; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
        });
      }

      expect(mocks.apiClient.freshAcademySet).toHaveBeenCalledWith(
        "g1-wn-l4",
        locale,
        "g1-wn-l4:v1"
      );
      expect(container.textContent).toContain("Fresh question 1");
    });
  }

  it("hides the fresh-set action until all four questions are solved", async () => {
    mocks.apiClient.getAcademyLesson.mockResolvedValue(makeLesson("g1-wn-l4"));
    await renderLesson("en", "g1-wn-l4");
    expect(
      Array.from(container.querySelectorAll("button")).some(
        (btn) => btn.textContent?.trim() === resources.en.academy.freshSet.action
      )
    ).toBe(false);
  });

  for (const locale of ["en", "id"] as const) {
    it(`reveals Academy hints one server-tracked stage at a time and keeps the draft (${locale})`, async () => {
      const stagedHints = ["Academy hint one", "Academy hint two", "Academy hint three"];
      const lesson = makeLesson("g2-bm-l1", {
        setId: "g2-bm-l1:v1",
        setVersion: 1,
        doAndLearn: [
          {
            index: 1,
            question: {
              id: "staged-academy-1",
              templateCode: "g2_bar_model_compare",
              seed: 12,
              grade: 2,
              skillCode: "wp-bar-model-compare",
              skillName: "Comparison Word Problems",
              curriculumCode: "HOTS_WHEEL",
              difficulty: 3,
              inputType: "single_numeric",
              locale,
              stem: "Rina has 20 cards. Budi has 8 more. How many does Budi have?",
              ttsText: "Rina has 20 cards, Budi has 8 more",
              hints: ["Existing hint"],
              stagedHints,
              parts: [{ key: "answer" }],
            },
            solved: false,
            lastWrong: false,
            assisted: false,
            hintStage: 0,
          },
        ],
      });
      mocks.apiClient.getAcademyLesson.mockResolvedValue(lesson);
      mocks.apiClient.revealAcademyHint.mockResolvedValue({
        questionIndex: 1,
        hintStage: 1,
        totalStages: 3,
        assisted: true,
        hint: stagedHints[0],
      });

      await renderLesson(locale, "g2-bm-l1");

      const input = container.querySelector("#ans-answer") as HTMLInputElement;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value"
        )!.set!;
        setter.call(input, "28");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });

      const copy = resources[locale].player;
      const hintButton = await screen.findByRole("button", { name: copy.hint });
      await act(async () => {
        hintButton.click();
        hintButton.click();
      });
      for (let i = 0; i < 8; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
        });
      }

      expect(mocks.apiClient.revealAcademyHint).toHaveBeenCalledTimes(1);
      expect(mocks.apiClient.revealAcademyHint).toHaveBeenCalledWith(
        "g2-bm-l1",
        1,
        0,
        locale,
        "g2-bm-l1:v1"
      );
      expect(container.textContent).toContain(stagedHints[0]);
      expect(container.textContent).not.toContain(stagedHints[1]);
      expect(container.textContent).toContain(copy.hintUsed);
      expect(input.value).toBe("28");
      expect(mocks.apiClient.checkAcademyAnswer).not.toHaveBeenCalled();
      expect(mocks.apiClient.saveAcademyDraft).not.toHaveBeenCalled();
    });

    it(`ignores a stale hint response after the lesson set changes (${locale})`, async () => {
      const stagedHints = ["Stale hint one", "Stale hint two", "Stale hint three"];
      const baseLesson = makeLesson("g2-bm-l1", {
        setId: "g2-bm-l1:v1",
        setVersion: 1,
        doAndLearn: [
          {
            index: 1,
            question: {
              id: "staged-academy-v1",
              templateCode: "g2_bar_model_compare",
              seed: 12,
              grade: 2,
              skillCode: "wp-bar-model-compare",
              skillName: "Comparison Word Problems",
              curriculumCode: "HOTS_WHEEL",
              difficulty: 3,
              inputType: "single_numeric",
              locale,
              stem: "Version one question",
              ttsText: "Version one question",
              hints: [],
              stagedHints,
              parts: [{ key: "answer" }],
            },
            solved: false,
            lastWrong: false,
            assisted: false,
            hintStage: 0,
          },
        ],
      });
      const nextLesson = makeLesson("g2-bm-l1", {
        setId: "g2-bm-l1:v2",
        setVersion: 2,
        doAndLearn: [
          {
            index: 1,
            question: {
              ...baseLesson.doAndLearn[0]!.question,
              id: "staged-academy-v2",
              seed: 99,
              stem: "Version two question",
              ttsText: "Version two question",
            },
            solved: false,
            lastWrong: false,
            assisted: false,
            hintStage: 0,
          },
        ],
      });
      mocks.apiClient.getAcademyLesson
        .mockResolvedValueOnce(baseLesson)
        .mockResolvedValue(nextLesson);
      let resolveHint!: (value: {
        questionIndex: number;
        hintStage: number;
        totalStages: number;
        assisted: boolean;
        hint: string;
      }) => void;
      mocks.apiClient.revealAcademyHint.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveHint = resolve;
          })
      );

      await renderLesson(locale, "g2-bm-l1");
      const copy = resources[locale].player;
      const hintButton = await screen.findByRole("button", { name: copy.hint });
      await act(async () => {
        hintButton.click();
      });
      expect(mocks.apiClient.revealAcademyHint).toHaveBeenCalledTimes(1);

      await act(async () => {
        await queryClient.refetchQueries({ queryKey: ["academy-lesson"] });
      });
      for (let i = 0; i < 8; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
        });
      }
      expect(container.textContent).toContain("Version two question");

      await act(async () => {
        resolveHint({
          questionIndex: 1,
          hintStage: 1,
          totalStages: 3,
          assisted: true,
          hint: stagedHints[0]!,
        });
        await Promise.resolve();
      });
      for (let i = 0; i < 8; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
        });
      }

      expect(container.textContent).toContain("Version two question");
      expect(container.textContent).not.toContain(stagedHints[0]);
      const cached = queryClient
        .getQueryCache()
        .findAll({ queryKey: ["academy-lesson"] })
        .map(
          (query) =>
            query.state.data as
              | {
                  code: string;
                  setId?: string;
                  doAndLearn: Array<{ hintStage?: number; assisted?: boolean }>;
                }
              | undefined
        )
        .find((lesson) => lesson?.code === "g2-bm-l1");
      expect(cached?.setId).toBe("g2-bm-l1:v2");
      expect(cached?.doAndLearn[0]?.hintStage).toBe(0);
      expect(cached?.doAndLearn[0]?.assisted).toBe(false);
    });

    it(`restores Academy assistance status after refresh (${locale})`, async () => {
      const stagedHints = ["Restored hint one", "Restored hint two", "Restored hint three"];
      const lesson = makeLesson("g2-bm-l1", {
        setId: "g2-bm-l1:v1",
        setVersion: 1,
        doAndLearn: [
          {
            index: 1,
            question: {
              id: "staged-academy-refresh",
              templateCode: "g2_bar_model_compare",
              seed: 12,
              grade: 2,
              skillCode: "wp-bar-model-compare",
              skillName: "Comparison Word Problems",
              curriculumCode: "HOTS_WHEEL",
              difficulty: 3,
              inputType: "single_numeric",
              locale,
              stem: "Rina has 20 cards. Budi has 8 more. How many does Budi have?",
              ttsText: "Rina has 20 cards, Budi has 8 more",
              hints: [],
              stagedHints,
              parts: [{ key: "answer" }],
            },
            draftAnswer: { answer: "28" },
            solved: false,
            lastWrong: false,
            assisted: true,
            hintStage: 2,
          },
        ],
      });
      mocks.apiClient.getAcademyLesson.mockResolvedValue(lesson);

      await renderLesson(locale, "g2-bm-l1");

      expect(container.textContent).toContain(stagedHints[0]);
      expect(container.textContent).toContain(stagedHints[1]);
      expect(container.textContent).not.toContain(stagedHints[2]);
      expect(container.textContent).toContain(resources[locale].player.hintUsed);
      const input = container.querySelector("#ans-answer") as HTMLInputElement;
      expect(input.value).toBe("28");
    });
  }

  for (const locale of ["en", "id"] as const) {
    it(`separates Academy completion from Training mastery and offers an independent check (${locale})`, async () => {
      const base = makeLesson("g1-wn-l4", { completionPct: 25 });
      mocks.apiClient.getAcademyLesson.mockResolvedValue({
        ...base,
        doAndLearn: base.doAndLearn.map((item, idx) =>
          idx === 0 ? { ...item, assisted: true } : item
        ),
      });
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
      mocks.apiClient.getSkills.mockResolvedValue({
        skills: [
          {
            code: "num-order-within-20",
            name: "Order Numbers",
            grade: 1,
            topicCode: "whole-numbers",
            topicName: "Whole Numbers",
            curricula: ["SINGAPORE_MOE"],
            category: "CORE",
            difficulty: 2,
            templateCode: "g1_order_numbers_20",
            nationalAvgPct: null,
            attemptsCount: 0,
            correctCount: 0,
            proficiencyPct: 0,
            proficiencyTier: "INCOMPLETE",
            bestSessionScore: 0,
            bestStars: 0,
          },
        ],
      });

      await renderLesson(locale, "g1-wn-l4");

      expect(container.textContent).toContain(
        resources[locale].academy.skillProgress.completionPct.replace("{{pct}}", "25")
      );
      expect(container.textContent).toContain(resources[locale].academy.masteryCheck.unassessed);
      expect(container.textContent).not.toContain("0%");
      expect(container.textContent).toContain(
        resources[locale].academy.masteryCheck.assistedQuestionNote
      );
      expect(container.textContent).toContain(
        resources[locale].academy.masteryCheck.assistedNotice
      );

      const checkLink = container.querySelector(
        'a[href*="mode=mastery-check"][href*="skill=num-order-within-20"]'
      );
      expect(checkLink).not.toBeNull();
      expect(checkLink?.textContent).toContain(
        resources[locale].academy.masteryCheck.action
      );
      expect(checkLink?.className).toContain("min-h-11");
    });
  }
});
