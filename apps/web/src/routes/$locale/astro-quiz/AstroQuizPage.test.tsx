// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import type { AstroQuizAttemptView, AstroQuizPaperSummary, RenderedQuestion } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AstroQuizPage } from "./AstroQuizPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type BlockerOptions = {
  disabled?: boolean;
  shouldBlockFn: (args: {
    current: { routeId: string };
    next: { routeId: string };
  }) => boolean | Promise<boolean>;
  enableBeforeUnload?: () => boolean;
};

const mocks = vi.hoisted(() => ({
  blocker: { current: null as unknown },
  apiClient: {
    getAstroQuizPapers: vi.fn(),
    openAstroQuizPaper: vi.fn(),
    saveAstroQuizPaper: vi.fn(),
    submitAstroQuizPaper: vi.fn(),
    retakeAstroQuizPaper: vi.fn(),
  },
  authState: {
    user: { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 3 },
  },
}));

vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: unknown) => {
    mocks.blocker.current = options;
  },
  Link: ({
    to,
    params,
    children,
    "aria-label": label,
  }: {
    to: string;
    params?: { locale?: string; paperCode?: string };
    children: ReactNode;
    "aria-label"?: string;
  }) => (
    <a
      aria-label={label}
      href={to
        .replace("$locale", params?.locale ?? "en")
        .replace("$paperCode", params?.paperCode ?? "")}
    >
      {children}
    </a>
  ),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  resolveApiUrl: (path: string) => path,
  useAccountScope: () => mocks.authState.user.id,
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

const PAPER: AstroQuizPaperSummary = {
  code: "G3-ESS-01",
  grade: 3,
  category: "ESSENTIAL",
  title: "Grade 3 Paper",
  questionCount: 3,
  status: "IN_PROGRESS",
  bestScore: 0,
  weeklyDeadline: "2026-12-31T00:00:00Z",
};

function makeQuestion(
  input: Partial<RenderedQuestion> & {
    id: string;
    inputType: RenderedQuestion["inputType"];
    stem: string;
  }
): RenderedQuestion {
  return {
    templateCode: "tpl",
    seed: 1,
    grade: 3,
    skillCode: "skill",
    skillName: "Skill",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 1,
    locale: "en",
    ttsText: "",
    hints: [],
    ...input,
  };
}

function makeAttemptSubmitted(): AstroQuizAttemptView {
  return {
    ...makeAttempt(),
    status: "SUBMITTED",
    score: 1,
  };
}

function makeAttempt(): AstroQuizAttemptView {
  return {
    paperCode: "G3-ESS-01",
    title: "Grade 3 Paper",
    grade: 3,
    category: "ESSENTIAL",
    status: "IN_PROGRESS",
    elapsedSec: 0,
    score: 0,
    totalQuestions: 3,
    supplyPodAwarded: false,
    supplyPodClaimedThisWeek: false,
    supplyPodRetryable: false,
    questions: [
      {
        index: 1,
        question: makeQuestion({
          id: "q1",
          inputType: "single_numeric",
          stem: "Question one stem",
        }),
        draftAnswer: { answer: "5" },
      },
      {
        index: 2,
        question: makeQuestion({
          id: "q2",
          inputType: "mcq",
          stem: "Question two stem",
          options: [
            { key: "A", label: "Option A" },
            { key: "B", label: "Option B" },
          ],
        }),
      },
      {
        index: 3,
        question: makeQuestion({
          id: "q3",
          inputType: "multi_numeric",
          stem: "Question three stem",
          parts: [
            { key: "first", label: "First" },
            { key: "second", label: "Second" },
          ],
        }),
        draftAnswer: { first: "1", second: "" },
      },
    ],
  };
}

async function flush(times = 8) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("AstroQuizPage", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mocks.apiClient.getAstroQuizPapers.mockReset();
    mocks.apiClient.openAstroQuizPaper.mockReset();
    mocks.apiClient.saveAstroQuizPaper.mockReset();
    mocks.apiClient.submitAstroQuizPaper.mockReset();
    mocks.apiClient.retakeAstroQuizPaper.mockReset();
    mocks.apiClient.getAstroQuizPapers.mockResolvedValue({
      papers: [PAPER],
      supplyPodClaimedThisWeek: false,
    });
    mocks.apiClient.openAstroQuizPaper.mockResolvedValue(makeAttempt());
    mocks.apiClient.saveAstroQuizPaper.mockResolvedValue(makeAttempt());
    mocks.apiClient.submitAstroQuizPaper.mockResolvedValue(makeAttemptSubmitted());
    mocks.apiClient.retakeAstroQuizPaper.mockResolvedValue({
      ...makeAttempt(),
      attemptNumber: 2,
      bestScore: 1,
      latestScore: 1,
    });
    mocks.authState.user = { ...mocks.authState.user, id: "stu-1" };
    mocks.blocker.current = null;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    container.remove();
    queryClient.clear();
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  async function mountPage(locale: Locale = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: ["astro-quiz", "common", "player"],
      defaultNS: "astro-quiz",
      interpolation: { escapeValue: false },
    });
    const render = async (nextLocale: Locale) => {
      act(() => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={queryClient}>
              <AstroQuizPage locale={nextLocale} />
            </QueryClientProvider>
          </I18nextProvider>
        );
      });
      await flush();
    };
    await render(locale);
    return render;
  }

  /** Keeps saved answers the way the API does, so reopening a paper shows what was stored. */
  function storeAnswersLikeTheApi() {
    const stored: Record<number, Record<string, string>> = {};
    const view = (): AstroQuizAttemptView => {
      const attempt = makeAttempt();
      return {
        ...attempt,
        questions: attempt.questions.map((pq) => ({
          ...pq,
          draftAnswer: stored[pq.index] ?? pq.draftAnswer,
        })),
      };
    };
    mocks.apiClient.openAstroQuizPaper.mockImplementation(async () => view());
    mocks.apiClient.saveAstroQuizPaper.mockImplementation(
      async (_code: string, _sec: number, drafts: Record<number, Record<string, string>>) => {
        Object.assign(stored, drafts);
        return view();
      }
    );
  }

  const answerInput = () => container.querySelector<HTMLInputElement>("#ans-answer")!;
  const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
  const saveStatus = () => container.querySelector('[role="status"]')?.textContent;
  const blocker = () => mocks.blocker.current as BlockerOptions;
  const PAGE = { routeId: "/$locale/shell/astro-quiz" };
  const OTHER_PAGE = { routeId: "/$locale/shell/report" };

  async function click(label: string) {
    const button = findButton(label);
    expect(button, `button "${label}"`).toBeTruthy();
    act(() => button!.click());
    await flush();
  }

  async function typeAnswer(value: string) {
    act(() => setInputValue(answerInput(), value));
    await flush(1);
  }

  function findButton(label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === label
    );
  }

  function findButtonContaining(label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(label)
    );
  }

  async function openPaper() {
    const openButton = [resources.en["astro-quiz"], resources.id["astro-quiz"]]
      .flatMap((text) => [text.startPaper, text.resumePaper, text.viewPaper])
      .map(findButton)
      .find(Boolean);
    expect(openButton).toBeTruthy();
    act(() => openButton!.click());
    await flush();
  }

  it("names the button after what it does and prints through a plain link", async () => {
    const paper = (code: string, status: AstroQuizPaperSummary["status"]) => ({ ...PAPER, code, status, title: `Paper ${code}` });
    mocks.apiClient.getAstroQuizPapers.mockResolvedValue({
      papers: [paper("A", "NOT_STARTED"), paper("B", "IN_PROGRESS"), paper("C", "SUBMITTED")],
      supplyPodClaimedThisWeek: false,
    });
    await mountPage("en");
    for (const label of ["Start Paper", "Resume Paper", "See Results"]) {
      expect(findButton(label), label).toBeTruthy();
    }
    expect(container.querySelector("a button, button a")).toBeNull();
    const printLinks = [...container.querySelectorAll("a[aria-label]")].map((a) => a.getAttribute("aria-label"));
    expect(printLinks).toEqual(["A", "B", "C"].map((code) => expect.stringContaining(`: Paper ${code}`)));
  });

  it("lists blank questions in the submit dialog and cancelling sends nothing", async () => {
    await mountPage("en");
    await openPaper();

    const submitButton = findButton("Submit Paper to See Solutions")!;
    submitButton.focus();
    act(() => submitButton.click());

    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.textContent).toContain(
      "2 of 3 questions are not answered yet. Submit now?"
    );
    const blankButtons = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>('button[aria-label^="Go to question"]')
    );
    expect(blankButtons.map((button) => button.textContent)).toEqual(["2", "3"]);
    for (const button of blankButtons) {
      expect(button.className).toContain("min-h-11");
    }

    const cancel = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Check again"
    )!;
    const confirm = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Submit now"
    )!;
    expect(cancel.className).toContain("min-h-11");
    expect(confirm.className).toContain("min-h-11");
    expect(document.activeElement).toBe(cancel);

    act(() => cancel.click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.apiClient.submitAstroQuizPaper).not.toHaveBeenCalled();

    act(() => submitButton.click());
    const reopened = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const questionTwoButton = Array.from(reopened.querySelectorAll("button")).find(
      (button) => button.textContent === "2"
    )!;
    act(() => questionTwoButton.click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("Question two stem");
    expect(mocks.apiClient.submitAstroQuizPaper).not.toHaveBeenCalled();
  });

  it("sends exactly one submit request after confirming", async () => {
    await mountPage("en");
    await openPaper();

    act(() => findButton("Submit Paper to See Solutions")!.click());
    const confirm = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "Submit now")!;
    act(() => {
      confirm.click();
      confirm.click();
    });
    await flush();

    expect(mocks.apiClient.submitAstroQuizPaper).toHaveBeenCalledTimes(1);
    expect(mocks.apiClient.submitAstroQuizPaper).toHaveBeenCalledWith(
      "G3-ESS-01",
      expect.any(Number),
      expect.any(Object),
      "en"
    );
  });

  it("counts unsaved local edits and multi-part answers, with short copy when all answered", async () => {
    await mountPage("en");
    await openPaper();

    act(() => findButton("Q2")!.click());
    await flush();
    const optionB = findButtonContaining("Option B")!;
    act(() => optionB.click());

    act(() => findButton("Q3")!.click());
    await flush();
    const secondInput = container.querySelector<HTMLInputElement>("#ans-second")!;
    expect(secondInput).not.toBeNull();
    act(() => setInputValue(secondInput, "2"));

    const submitButton = findButton("Submit Paper to See Solutions")!;
    act(() => submitButton.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain(
      "Submit your answers? They cannot be changed after this."
    );
    expect(dialog.textContent).not.toContain("questions are not answered yet");
    expect(dialog.querySelectorAll('button[aria-label^="Go to question"]').length).toBe(0);

    const cancel = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Check again"
    )!;
    act(() => cancel.click());
    expect(mocks.apiClient.submitAstroQuizPaper).not.toHaveBeenCalled();
    expect(mocks.apiClient.saveAstroQuizPaper).not.toHaveBeenCalled();

    act(() => setInputValue(secondInput, ""));
    act(() => submitButton.click());
    const partialDialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(partialDialog.textContent).toContain(
      "1 of 3 questions are not answered yet. Submit now?"
    );
    expect(
      Array.from(
        partialDialog.querySelectorAll<HTMLButtonElement>(
          'button[aria-label^="Go to question"]'
        )
      ).map((button) => button.textContent)
    ).toEqual(["3"]);
    expect(mocks.apiClient.submitAstroQuizPaper).not.toHaveBeenCalled();
  });

  it("shows the Indonesian confirmation copy", async () => {
    await mountPage("id");
    await openPaper();

    act(() => findButton("Kirim Kertas untuk Lihat Pembahasan")!.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("2 dari 3 soal belum dijawab. Kirim sekarang?");
    expect(
      Array.from(dialog.querySelectorAll("button")).some(
        (button) => button.textContent === "Periksa lagi"
      )
    ).toBe(true);
    expect(mocks.apiClient.submitAstroQuizPaper).not.toHaveBeenCalled();
  });

  it("saves the answered question straight away and opens the next one", async () => {
    storeAnswersLikeTheApi();
    await mountPage("en");
    await openPaper();

    await typeAnswer("15");
    await click("Save & Next");

    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledTimes(1);
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledWith(
      "G3-ESS-01",
      expect.any(Number),
      { 1: { answer: "15" } },
      "en"
    );
    expect(container.textContent).toContain("Question two stem");
    expect(saveStatus()).toBe("Saved");
  });

  it("moves on without a request when the answer did not change", async () => {
    await mountPage("en");
    await openPaper();
    await click("Save & Next");
    expect(container.textContent).toContain("Question two stem");
    expect(mocks.apiClient.saveAstroQuizPaper).not.toHaveBeenCalled();
  });

  it("names the button for what it does and has no second save button beside it", async () => {
    storeAnswersLikeTheApi();
    await mountPage("id");
    await openPaper();
    expect(findButton("Simpan & Lanjut")).toBeTruthy();
    expect(findButton("Kirim Jawaban")).toBeUndefined();
    expect(findButton("Simpan")).toBeUndefined();

    await click("Q3");
    expect(findButton("Tersimpan")).toBeTruthy();
    act(() => setInputValue(container.querySelector<HTMLInputElement>("#ans-second")!, "2"));
    await flush(1);
    await click("Simpan Jawaban");
    expect(findButton("Tersimpan")).toBeTruthy();
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledTimes(1);
  });

  it("saves open edits before going back, and shows them again when the paper is reopened", async () => {
    storeAnswersLikeTheApi();
    await mountPage("en");
    await openPaper();
    const listLoads = mocks.apiClient.getAstroQuizPapers.mock.calls.length;
    expect(listLoads).toBeGreaterThan(1); // opening a paper refreshes its status in the list

    let finishSave = () => {};
    const save = mocks.apiClient.saveAstroQuizPaper.getMockImplementation()!;
    mocks.apiClient.saveAstroQuizPaper.mockImplementationOnce(async (...args: unknown[]) => {
      await new Promise<void>((resolve) => {
        finishSave = resolve;
      });
      return save(...args);
    });

    await typeAnswer("42");
    await click("Back to Papers");
    expect(mocks.apiClient.saveAstroQuizPaper.mock.calls[0]![2]).toEqual({ 1: { answer: "42" } });
    expect(container.textContent).toContain("Question one stem"); // still open while saving

    finishSave();
    await flush();
    expect(findButton("Resume Paper")).toBeTruthy();

    await openPaper();
    expect(answerInput().value).toBe("42");
  });

  it("keeps the paper and the answer when the save fails, and leaves only on request", async () => {
    mocks.apiClient.saveAstroQuizPaper.mockRejectedValue(new Error("offline"));
    await mountPage("en");
    await openPaper();
    await typeAnswer("42");

    await click("Back to Papers");
    expect(dialog()?.textContent).toContain("Your last answers are not saved yet");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      resources.en["astro-quiz"].actionError
    );

    await click("Stay on this paper");
    expect(dialog()).toBeNull();
    expect(answerInput().value).toBe("42");
    expect(saveStatus()).toBe("Not saved yet");

    await click("Back to Papers");
    await click("Leave without saving");
    expect(findButton("Resume Paper")).toBeTruthy();
  });

  it("sends an answer that failed to save together with the next one", async () => {
    storeAnswersLikeTheApi();
    mocks.apiClient.saveAstroQuizPaper.mockRejectedValueOnce(new Error("offline"));
    await mountPage("en");
    await openPaper();
    await typeAnswer("42");
    await click("Save & Next");
    expect(saveStatus()).toBe("Not saved yet");

    act(() => findButtonContaining("Option B")!.click());
    await flush(1);
    await click("Save & Next");
    expect(mocks.apiClient.saveAstroQuizPaper.mock.calls[1]![2]).toEqual({
      1: { answer: "42" },
      2: { choice: "B" },
    });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("tries to save and reports the failure while the browser is offline", async () => {
    mocks.apiClient.saveAstroQuizPaper.mockRejectedValue(new TypeError("Failed to fetch"));
    await mountPage("en");
    await openPaper();
    act(() => onlineManager.setOnline(false));
    await typeAnswer("42");
    await click("Save & Next");
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledTimes(1);
    expect(saveStatus()).toBe("Not saved yet");
  });

  it("asks instead of waiting forever when the save does not answer", async () => {
    mocks.apiClient.saveAstroQuizPaper.mockReturnValue(new Promise(() => {}));
    await mountPage("en");
    await openPaper();
    await typeAnswer("42");
    vi.useFakeTimers();
    act(() => findButton("Back to Papers")!.click());
    expect(dialog()).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8_000);
    });
    expect(dialog()).not.toBeNull();
  });

  it("saves before another page opens, and holds the page when that fails", async () => {
    storeAnswersLikeTheApi();
    await mountPage("en");
    await openPaper();
    expect(blocker().disabled).toBe(true);

    await typeAnswer("42");
    expect(blocker().disabled).toBe(false);
    expect(blocker().enableBeforeUnload!()).toBe(false);
    let blocked: boolean | undefined;
    act(() => {
      void Promise.resolve(blocker().shouldBlockFn({ current: PAGE, next: OTHER_PAGE })).then(
        (result) => {
          blocked = result;
        }
      );
    });
    await flush();
    expect(blocked).toBe(false);
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledTimes(1);

    mocks.apiClient.saveAstroQuizPaper.mockRejectedValue(new Error("offline"));
    await typeAnswer("43");
    blocked = undefined;
    act(() => {
      void Promise.resolve(blocker().shouldBlockFn({ current: PAGE, next: OTHER_PAGE })).then(
        (result) => {
          blocked = result;
        }
      );
    });
    await flush();
    expect(blocked).toBeUndefined();
    expect(blocker().enableBeforeUnload!()).toBe(true);
    await click("Stay on this paper");
    expect(blocked).toBe(true);
    expect(answerInput().value).toBe("43");
  });

  it("sends open edits when the page is hidden, reloaded or closed", async () => {
    storeAnswersLikeTheApi();
    await mountPage("en");
    await openPaper();

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(mocks.apiClient.saveAstroQuizPaper).not.toHaveBeenCalled(); // nothing to save

    await typeAnswer("42");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledTimes(1);
    expect(mocks.apiClient.saveAstroQuizPaper.mock.calls[0]![2]).toEqual({ 1: { answer: "42" } });

    act(() => {
      window.dispatchEvent(new Event("pageshow"));
    });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flush();
    visibility.mockRestore();
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenCalledTimes(2);
    expect(saveStatus()).toBe("Saved");
  });

  it("keeps an unsaved answer through a language switch", async () => {
    storeAnswersLikeTheApi();
    mocks.apiClient.saveAstroQuizPaper.mockRejectedValueOnce(new Error("offline"));
    const render = await mountPage("en");
    await openPaper();
    await typeAnswer("42");

    let blocked: boolean | undefined;
    act(() => {
      void Promise.resolve(blocker().shouldBlockFn({ current: PAGE, next: PAGE })).then(
        (result) => {
          blocked = result;
        }
      );
    });
    await flush();
    expect(blocked).toBe(false);
    expect(dialog()).toBeNull();

    await render("id");
    expect(answerInput().value).toBe("42");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(mocks.apiClient.saveAstroQuizPaper).toHaveBeenLastCalledWith(
      "G3-ESS-01",
      expect.any(Number),
      { 1: { answer: "42" } },
      "id"
    );
  });

  it("never carries answers over to another child who signs in on the same device", async () => {
    mocks.apiClient.saveAstroQuizPaper.mockRejectedValue(new Error("session expired"));
    const render = await mountPage("en");
    await openPaper();
    await typeAnswer("42");
    await click("Save & Next");
    mocks.apiClient.saveAstroQuizPaper.mockClear();

    mocks.authState.user = { ...mocks.authState.user, id: "stu-2" };
    await render("en");
    expect(findButton("Resume Paper")).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await openPaper();
    expect(answerInput().value).toBe("5");
    expect(mocks.apiClient.saveAstroQuizPaper).not.toHaveBeenCalled();
  });

  it("closes a submitted paper without saving anything", async () => {
    await mountPage("en");
    await openPaper();
    await typeAnswer("42");
    await click("Submit Paper to See Solutions");
    await click("Submit now");
    expect(mocks.apiClient.submitAstroQuizPaper.mock.calls[0]![2]).toEqual({ 1: { answer: "42" } });
    await click("Back to Papers");
    expect(findButton("Resume Paper")).toBeTruthy();
    expect(mocks.apiClient.saveAstroQuizPaper).not.toHaveBeenCalled();
  });

  it("shows best and latest score and starts a retake from submitted view and card", async () => {
    mocks.apiClient.getAstroQuizPapers.mockResolvedValue({
      papers: [
        {
          ...PAPER,
          status: "SUBMITTED",
          bestScore: 3,
          latestScore: 1,
          attemptCount: 2,
        },
      ],
      supplyPodClaimedThisWeek: false,
    });
    await mountPage("id");
    expect(container.textContent).toContain("Terbaik: 3/3 • Terakhir: 1/3");
    expect(findButton("Kerjakan Lagi")).toBeTruthy();

    await click("Kerjakan Lagi");
    expect(mocks.apiClient.retakeAstroQuizPaper).toHaveBeenCalledWith("G3-ESS-01", "id");
    expect(container.textContent).toContain("Question one stem");
  });
});
