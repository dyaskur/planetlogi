// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RenderedQuestion, WorkedSolution } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatAnswerForLocale } from "./answerText";
import { QuestionPlayer, type QuestionPlayerProps } from "./QuestionPlayer";

vi.mock("../ttsAudio", () => ({
  cancelWebSpeechIfActive: vi.fn(),
  isNeuralTtsReady: () => false,
  playAudioUrl: vi.fn(),
  prefetchTts: vi.fn(() => Promise.resolve(null)),
  speakWebSpeech: vi.fn(),
  stopSharedAudio: vi.fn(),
  unlockSharedAudio: vi.fn(),
  warmTtsCapability: () => Promise.resolve(false),
}));

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["player", "common"],
    defaultNS: "player",
    interpolation: { escapeValue: false },
  });
  return i18n;
}

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const question: RenderedQuestion = {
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
  stem: "6 + 5 = ?",
  ttsText: "6 plus 5 equals",
  hints: ["Make 10 first."],
};

const solution: WorkedSolution = {
  correctAnswers: { answer: "11" },
  steps: [{ text: "6 + 5 = 11" }],
};

const baseQuestion: RenderedQuestion = {
  id: "PL-G4-g4_decimal_round_tenth-1",
  templateCode: "g4_decimal_round_tenth",
  seed: 1,
  grade: 4,
  skillCode: "dec-round-tenth",
  skillName: "Membulatkan Desimal",
  curriculumCode: "CAMBRIDGE_0096",
  difficulty: 3,
  inputType: "single_numeric",
  locale: "id",
  stem: "Bulatkan 3,45 ke 1 tempat desimal.",
  ttsText: "Bulatkan 3,45 ke 1 tempat desimal.",
  hints: [],
  parts: [{ key: "answer" }],
};

describe("QuestionPlayer wrong-answer feedback", () => {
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

  function findButton(label: string) {
    return Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === label
    );
  }

  it.each(["en", "id"] as const)("submits ordered inline blanks in %s", async (locale) => {
    const onSubmit = vi.fn();
    await renderPlayer(locale, {
      mode: "GALAXY_TRAINING",
      question: { ...question, inputType: "multi_numeric", stem: "___, 7, ___",
        parts: [{ key: "less" }, { key: "more" }] },
      onSubmit,
    });
    const fields = container.querySelectorAll("input[id^=ans-]");
    expect(fields).toHaveLength(2);
    expect(container.querySelectorAll("p input[id^=ans-]")).toHaveLength(2);
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    for (const [index, value] of ["6", "8"].entries()) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(fields[index], value);
        fields[index]!.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        submit.click();
      });
      if (index === 0) {
        expect(onSubmit).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(fields[1]);
      }
    }
    expect(onSubmit).toHaveBeenCalledWith({ less: "6", more: "8" });
  });

  it.each(["en", "id"] as const)(
    "SPACE_ACADEMY wrong without a solution shows retry text and offers the hint next to Try Again (%s)",
    async (locale) => {
      await renderPlayer(locale, {
        mode: "SPACE_ACADEMY",
        question,
        locked: true,
        isCorrect: false,
        submittedAnswer: { answer: "10" },
        workedSolution: null,
      });

      const copy = resources[locale].player;
      const text = container.textContent ?? "";

      expect(text).toContain(copy.wrongBannerRetry);
      expect(text).not.toContain(copy.wrongBanner);
      expect(text).not.toContain(copy.workedSolution);
      expect(text).not.toMatch(/worked solution|pembahasan/i);
      expect(text).not.toContain(copy.correctAnswer);
      expect(text).not.toContain("11");

      const tryAgainButton = findButton(copy.tryAgain);
      expect(tryAgainButton).toBeDefined();
      const hintButton = Array.from(tryAgainButton!.parentElement!.querySelectorAll("button")).find(
        (button) => button.textContent?.trim() === copy.hint
      );
      expect(hintButton).toBeDefined();

      await act(async () => {
        hintButton!.click();
      });
      expect(container.textContent).toContain(question.hints[0]);
      expect(container.textContent).not.toContain(copy.correctAnswer);

      const input = container.querySelector("#ans-answer") as HTMLInputElement;
      expect(input.disabled).toBe(true);
      await act(async () => {
        tryAgainButton!.click();
      });
      expect(input.disabled).toBe(false);
    }
  );

  it.each(["en", "id"] as const)(
    "GALAXY_TRAINING wrong with a worked solution shows the solution message and steps (%s)",
    async (locale) => {
      await renderPlayer(locale, {
        mode: "GALAXY_TRAINING",
        question,
        locked: true,
        isCorrect: false,
        submittedAnswer: { answer: "10" },
        workedSolution: solution,
      });

      const copy = resources[locale].player;
      const text = container.textContent ?? "";

      expect(text).toContain(copy.wrongBanner);
      expect(text).toContain(copy.workedSolution);
      expect(text).toContain(solution.steps[0]!.text);
      expect(text).not.toContain(copy.wrongBannerRetry);
      expect(findButton(copy.tryAgain)).toBeUndefined();
      expect(copy.wrongBanner.startsWith(locale === "en" ? "Not quite yet" : "Belum tepat")).toBe(
        true
      );
    }
  );
});

describe("QuestionPlayer feedback answer formatting", () => {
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
    vi.clearAllMocks();
  });

  it("formats decimal answers for the locale", () => {
    expect(formatAnswerForLocale("3.5", "id")).toBe("3,5");
    expect(formatAnswerForLocale("23.90", "id")).toBe("23,9");
    expect(formatAnswerForLocale("7.0", "id")).toBe("7");
    expect(formatAnswerForLocale("0.05", "id")).toBe("0,05");
    expect(formatAnswerForLocale("3,5", "id")).toBe("3,5");
    expect(formatAnswerForLocale("3,50", "id")).toBe("3,5");
    expect(formatAnswerForLocale("2.744", "id")).toBe("2.744");
    expect(formatAnswerForLocale("0.125", "id")).toBe("0,125");
    expect(formatAnswerForLocale("1234.567", "id")).toBe("1234,567");
    expect(formatAnswerForLocale("3.5", "en")).toBe("3.5");
  });

  it("renders the Indonesian correct answer with a decimal comma", async () => {
    const i18n = await makeI18n("id");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            mode="SPACE_ACADEMY"
            question={baseQuestion}
            locale="id"
            locked
            isCorrect={false}
            submittedAnswer={{ answer: "3,4" }}
            workedSolution={{
              correctAnswers: { answer: "3.5" },
              steps: [{ text: "3,45 → 3,5" }],
            }}
            onSubmit={vi.fn()}
          />
        </I18nextProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain("Jawaban Benar");
    expect(container.textContent).toContain("3,5");
    expect(container.textContent).not.toContain("3.5");
  });

  it("keeps the English correct answer with a decimal dot", async () => {
    const i18n = await makeI18n("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            mode="SPACE_ACADEMY"
            question={{ ...baseQuestion, locale: "en", stem: "Round 3.45 to 1 decimal place." }}
            locale="en"
            locked
            isCorrect={false}
            submittedAnswer={{ answer: "3.4" }}
            workedSolution={{
              correctAnswers: { answer: "3.5" },
              steps: [{ text: "3.45 → 3.5" }],
            }}
            onSubmit={vi.fn()}
          />
        </I18nextProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain("Correct Answer");
    expect(container.textContent).toContain("3.5");
  });
});
