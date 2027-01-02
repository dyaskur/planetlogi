// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RenderedQuestion } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionPlayer } from "./QuestionPlayer";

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

const fractionQuestion: RenderedQuestion = {
  id: "q-fraction",
  templateCode: "g3_add_like_fractions",
  seed: 1,
  grade: 3,
  skillCode: "num-fractions",
  skillName: "Like Fractions",
  curriculumCode: "SINGAPORE_MOE",
  difficulty: 2,
  inputType: "fraction",
  locale: "en",
  stem: "1/4 + 2/4 = ?",
  ttsText: "one quarter plus two quarters equals",
  hints: [],
};

describe("QuestionPlayer fraction placeholder", () => {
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

  it.each([
    ["en", "e.g. 3/4"],
    ["id", "mis. 3/4"],
  ] as const)("follows the %s locale", async (locale, expectedPlaceholder) => {
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            mode="GALAXY_TRAINING"
            locale={locale}
            question={{ ...fractionQuestion, locale }}
            onSubmit={vi.fn()}
          />
        </I18nextProvider>
      );
    });

    const input = container.querySelector("#ans-answer") as HTMLInputElement | null;
    expect(input).toBeTruthy();
    expect(input!.placeholder).toBe(expectedPlaceholder);
    expect(input!.placeholder).toBe(resources[locale].player.fractionPlaceholder);
  });
});
