// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AstroQuizAttemptView, AstroQuizPaperSummary, RenderedQuestion } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AstroQuizPage } from "./AstroQuizPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  apiClient: {
    getAstroQuizPapers: vi.fn(),
    openAstroQuizPaper: vi.fn(),
    saveAstroQuizPaper: vi.fn(),
    submitAstroQuizPaper: vi.fn(),
  },
  authState: {
    user: { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 3 },
  },
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params?: { locale?: string; paperCode?: string };
    children: ReactNode;
  }) => (
    <a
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
  useAccountScope: () => "stu-1",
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

describe("AstroQuizPage submit confirmation", () => {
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
    mocks.apiClient.getAstroQuizPapers.mockResolvedValue({
      papers: [PAPER],
      supplyPodClaimedThisWeek: false,
    });
    mocks.apiClient.openAstroQuizPaper.mockResolvedValue(makeAttempt());
    mocks.apiClient.saveAstroQuizPaper.mockResolvedValue(makeAttempt());
    mocks.apiClient.submitAstroQuizPaper.mockResolvedValue(makeAttemptSubmitted());
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    queryClient.clear();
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
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <AstroQuizPage locale={locale} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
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
    const openButton = findButton("Start / Resume") ?? findButton("Mulai / Lanjutkan");
    expect(openButton).toBeTruthy();
    act(() => openButton!.click());
    await flush();
  }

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
});
