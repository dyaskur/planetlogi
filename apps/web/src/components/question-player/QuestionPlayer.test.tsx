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
  isNeuralTtsReady: () => false,
  playAudioUrl: vi.fn(),
  prefetchTts: vi.fn(),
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
    ns: ["player"],
    defaultNS: "player",
  });
  return i18n;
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
    props: Omit<QuestionPlayerProps, "locale" | "onSubmit"> & { onSubmit?: QuestionPlayerProps["onSubmit"] }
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
