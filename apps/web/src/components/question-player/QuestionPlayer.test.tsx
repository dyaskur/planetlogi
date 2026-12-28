// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RenderedQuestion } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatAnswerForLocale, QuestionPlayer } from "./QuestionPlayer";

vi.mock("../ttsAudio", () => ({
  isNeuralTtsReady: () => false,
  playAudioUrl: vi.fn(),
  prefetchTts: vi.fn(() => Promise.resolve(null)),
  speakWebSpeech: vi.fn(),
  stopSharedAudio: vi.fn(),
  unlockSharedAudio: vi.fn(),
  warmTtsCapability: vi.fn(() => Promise.resolve()),
}));

async function makeI18n(locale: "en" | "id") {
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

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe("QuestionPlayer feedback answer formatting", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
