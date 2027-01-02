// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RenderedQuestion, WorkedSolution } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionPlayer, type QuestionPlayerProps } from "./QuestionPlayer";

vi.mock("../ttsAudio", () => ({
  cancelWebSpeechIfActive: vi.fn(),
  isNeuralTtsReady: () => false,
  playAudioUrl: vi.fn(),
  prefetchTts: vi.fn(),
  speakWebSpeech: vi.fn(),
  stopSharedAudio: vi.fn(),
  unlockSharedAudio: vi.fn(),
  warmTtsCapability: () => Promise.resolve(false),
}));

async function makeI18n(locale: Locale) {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["player"],
    defaultNS: "player",
    interpolation: { escapeValue: false },
  });
  return instance;
}

const numericQuestion: RenderedQuestion = {
  id: "q-1",
  templateCode: "g1_add_within_20",
  seed: 1,
  grade: 1,
  skillCode: "num-add-within-20",
  skillName: "Addition within 20",
  curriculumCode: "SINGAPORE_MOE",
  difficulty: 2,
  inputType: "single_numeric",
  locale: "en",
  stem: "3 + 4 = ?",
  ttsText: "3 plus 4",
  hints: [],
};

const mcqQuestion: RenderedQuestion = {
  ...numericQuestion,
  id: "q-mcq",
  templateCode: "g1_mcq",
  inputType: "mcq",
  stem: "Which number is 3 + 4?",
  options: [
    { key: "A", label: "5" },
    { key: "B", label: "7" },
    { key: "C", label: "9" },
  ],
};

const solution: WorkedSolution = {
  correctAnswers: { answer: "7" },
  steps: [{ text: "3 + 4 = 7" }],
};

const mcqSolution: WorkedSolution = {
  correctAnswers: { choice: "B" },
  steps: [{ text: "3 + 4 = 7, so choose B." }],
};

describe("QuestionPlayer submitted answer visibility", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderPlayer(
    locale: Locale,
    props: Omit<QuestionPlayerProps, "locale" | "onSubmit"> & {
      onSubmit?: QuestionPlayerProps["onSubmit"];
    }
  ) {
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            locale={locale}
            onSubmit={props.onSubmit ?? vi.fn()}
            {...props}
            question={{ ...props.question, locale }}
          />
        </I18nextProvider>
      );
    });
  }

  async function typeInto(input: HTMLInputElement, value: string) {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function findButtonContaining(text: string) {
    return Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(text)
    );
  }

  it("keeps the draft value visible while submitting and does not blank it", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: numericQuestion,
      locked: false,
      submitting: false,
    });

    const input = container.querySelector("#ans-answer") as HTMLInputElement;
    await typeInto(input, "9");
    expect(input.value).toBe("9");

    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: numericQuestion,
      locked: false,
      submitting: true,
    });

    expect(input.value).toBe("9");
    expect(input.disabled).toBe(true);
  });

  it("falls back to submittedAnswer while submitting when no draft was typed", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: numericQuestion,
      locked: false,
      submitting: true,
      submittedAnswer: { answer: "9" },
    });

    const input = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(input.value).toBe("9");
    expect(input.disabled).toBe(true);
  });

  it("shows the submitted answer in the box once locked", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: numericQuestion,
      locked: true,
      isCorrect: false,
      submittedAnswer: { answer: "9" },
      workedSolution: solution,
    });

    const input = container.querySelector("#ans-answer") as HTMLInputElement;
    expect(input.value).toBe("9");
    expect(input.disabled).toBe(true);
  });

  it.each(["en", "id"] as const)(
    "shows Your answer above Correct answer in wrong feedback (%s)",
    async (locale) => {
      await renderPlayer(locale, {
        mode: "GALAXY_TRAINING",
        question: numericQuestion,
        locked: true,
        isCorrect: false,
        submittedAnswer: { answer: "9" },
        workedSolution: solution,
      });

      const copy = resources[locale].player;
      const text = container.textContent ?? "";
      const yourAnswerIndex = text.indexOf(`${copy.yourAnswer}: 9`);
      const correctAnswerIndex = text.indexOf(`${copy.correctAnswer}: 7`);

      expect(yourAnswerIndex).toBeGreaterThanOrEqual(0);
      expect(correctAnswerIndex).toBeGreaterThan(yourAnswerIndex);
    }
  );

  it.each([
    ["en", "Tens", "Ones"],
    ["id", "Puluhan", "Satuan"],
  ] as const)("names the parts in the order of the boxes in both answers (%s)", async (locale, tens, ones) => {
    await renderPlayer(locale, {
      mode: "DAILY_ORBIT",
      question: {
        ...numericQuestion,
        inputType: "multi_numeric",
        parts: [
          { key: "tens", label: tens },
          { key: "ones", label: ones },
        ],
      },
      locked: true,
      isCorrect: false,
      // As the server sends them: in alphabetical order.
      submittedAnswer: { ones: "3", tens: "8" },
      workedSolution: { correctAnswers: { ones: "8", tens: "3" }, steps: [] },
    });

    const copy = resources[locale].player;
    expect(container.textContent).toContain(`${copy.yourAnswer}: ${tens}: 8, ${ones}: 3`);
    expect(container.textContent).toContain(`${copy.correctAnswer}: ${tens}: 3, ${ones}: 8`);
  });

  it.each(["en", "id"] as const)(
    "marks both the chosen and correct MCQ options after submission (%s)",
    async (locale) => {
      await renderPlayer(locale, {
        mode: "GALAXY_TRAINING",
        question: mcqQuestion,
        locked: true,
        isCorrect: false,
        submittedAnswer: { choice: "C" },
        workedSolution: mcqSolution,
      });

      const copy = resources[locale].player;
      const chosen = findButtonContaining("9")!;
      const correct = findButtonContaining("7")!;
      const neutral = findButtonContaining("5")!;

      expect(chosen.disabled).toBe(true);
      expect(chosen.getAttribute("aria-pressed")).toBe("true");
      expect(chosen.className).toContain("border-red-400");
      expect(chosen.textContent).toContain(copy.yourAnswer);

      expect(correct.disabled).toBe(true);
      expect(correct.getAttribute("aria-pressed")).toBe("false");
      expect(correct.className).toContain("border-emerald-500");
      expect(correct.textContent).toContain(copy.correctAnswer);

      expect(neutral.className).not.toContain("border-emerald-500");
      expect(neutral.className).not.toContain("border-red-400");
      expect(neutral.textContent).not.toContain(copy.correctAnswer);
      expect(neutral.textContent).not.toContain(copy.yourAnswer);
    }
  );

  it("marks the chosen option as correct when the MCQ answer is right", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: mcqQuestion,
      locked: true,
      isCorrect: true,
      submittedAnswer: { choice: "B" },
      workedSolution: mcqSolution,
    });

    const copy = resources.en.player;
    const correct = findButtonContaining("7")!;
    expect(correct.getAttribute("aria-pressed")).toBe("true");
    expect(correct.className).toContain("border-emerald-500");
    expect(correct.textContent).toContain(copy.correctAnswer);
  });

  it("does not reveal the correct MCQ option when no solution is shown", async () => {
    await renderPlayer("en", {
      mode: "SPACE_ACADEMY",
      question: mcqQuestion,
      locked: true,
      isCorrect: false,
      submittedAnswer: { choice: "C" },
      workedSolution: null,
    });

    const copy = resources.en.player;
    const correct = findButtonContaining("7")!;
    expect(correct.className).not.toContain("border-emerald-500");
    expect(container.textContent).not.toContain(copy.correctAnswer);
    expect(container.textContent).not.toContain(copy.workedSolution);
  });
});
