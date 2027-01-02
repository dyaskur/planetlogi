// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RenderedQuestion } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const stagedQuestion: RenderedQuestion = {
  id: "staged-q-1",
  templateCode: "g1_add_within_20",
  seed: 9,
  grade: 1,
  skillCode: "num-add-within-20",
  skillName: "Addition within 20",
  curriculumCode: "SINGAPORE_MOE",
  difficulty: 2,
  inputType: "single_numeric",
  locale: "en",
  stem: "6 + 5 = ?",
  ttsText: "6 plus 5 equals",
  hints: ["Legacy safe hint."],
  stagedHints: [
    "Stage one: picture joining 6 and 5.",
    "Stage two: count on from 6 by 5 jumps.",
    "Stage three: say the landing number aloud.",
  ],
  parts: [{ key: "answer" }],
};

const fallbackQuestion: RenderedQuestion = {
  ...stagedQuestion,
  id: "fallback-q-1",
  stagedHints: undefined,
  hints: ["Legacy safe hint."],
};

describe("QuestionPlayer staged hints", () => {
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
    await flush();
  }

  function findButton(label: string) {
    return Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === label
    );
  }

  async function typeInto(input: HTMLInputElement, value: string) {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it.each(["en", "id"] as const)("offers the zero-point answer after both Orbit hints (%s)", async (locale) => {
    const copy = resources[locale].player;
    const onSkip = vi.fn();
    await renderPlayer(locale, {
      mode: "DAILY_ORBIT",
      question: { ...stagedQuestion, stagedHints: stagedQuestion.stagedHints!.slice(0, 2) },
      onSkip,
    });
    expect(findButton(copy.orbitShowAnswer)).toBeUndefined();
    await act(async () => findButton(copy.hint)!.click());
    expect(findButton(copy.orbitShowAnswer)).toBeUndefined();
    await waitForHintCooldown();
    await act(async () => findButton(copy.nextHint)!.click());
    expect(findButton(copy.orbitShowAnswer)).toBeDefined();
    expect(onSkip).not.toHaveBeenCalled();
  });

  async function waitForHintCooldown() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });
  }

  it.each(["en", "id"] as const)(
    "reveals one localized stage at a time with 44px+ keyboard-accessible controls while keeping the draft (%s)",
    async (locale) => {
      const copy = resources[locale].player;
      const onSubmit = vi.fn();
      await renderPlayer(locale, {
        mode: "GALAXY_TRAINING",
        question: stagedQuestion,
        onSubmit,
      });

      const hintButton = findButton(copy.hint) as HTMLButtonElement | undefined;
      expect(hintButton).toBeDefined();
      expect(hintButton!.getAttribute("type")).toBe("button");
      expect(hintButton!.className).toContain("min-h-11");
      expect(hintButton!.getAttribute("aria-controls")).toBeNull();
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![0]);

      const input = container.querySelector("#ans-answer") as HTMLInputElement;
      await typeInto(input, "11");
      expect(input.value).toBe("11");

      await act(async () => {
        hintButton!.click();
      });
      await flush();

      expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![1]);
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![2]);
      expect(container.textContent).toContain(copy.hintUsed);
      expect(hintButton!.getAttribute("aria-controls")).toBe("question-hint-panel");
      expect(input.value).toBe("11");
      expect(onSubmit).not.toHaveBeenCalled();

      const nextButton = findButton(copy.nextHint) as HTMLButtonElement | undefined;
      expect(nextButton).toBeDefined();
      await waitForHintCooldown();
      await act(async () => {
        nextButton!.click();
      });
      await flush();
      expect(container.textContent).toContain(stagedQuestion.stagedHints![1]);
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![2]);
      expect(input.value).toBe("11");
      expect(onSubmit).not.toHaveBeenCalled();

      await waitForHintCooldown();
      await act(async () => {
        (findButton(copy.nextHint) as HTMLButtonElement).click();
      });
      await flush();
      expect(container.textContent).toContain(stagedQuestion.stagedHints![2]);
      expect(findButton(copy.nextHint)).toBeUndefined();
      expect(container.textContent).toContain(
        copy.hintProgress.replace("{{current}}", "3").replace("{{total}}", "3")
      );
      expect(document.activeElement?.id).toBe("question-hint-panel");
      expect(input.value).toBe("11");
      expect(onSubmit).not.toHaveBeenCalled();
    }
  );

  it.each(["en", "id"] as const)(
    "rapid double activation cannot skip a stage or submit the draft (%s)",
    async (locale) => {
      const copy = resources[locale].player;
      const onSubmit = vi.fn();
      await renderPlayer(locale, {
        mode: "GALAXY_TRAINING",
        question: stagedQuestion,
        onSubmit,
      });
      const input = container.querySelector("#ans-answer") as HTMLInputElement;
      await typeInto(input, "11");
      const hintButton = findButton(copy.hint) as HTMLButtonElement;

      await act(async () => {
        hintButton.click();
        hintButton.click();
      });
      await flush();

      expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![1]);
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![2]);
      expect(container.textContent).toContain(
        copy.hintProgress.replace("{{current}}", "1").replace("{{total}}", "3")
      );
      expect(input.value).toBe("11");
      expect(onSubmit).not.toHaveBeenCalled();
    }
  );

  it("uses the controlled Academy callback once for rapid double activation and reports the server stage", async () => {
    const onRevealHint = vi.fn(async () => 1);
    await renderPlayer("en", {
      mode: "SPACE_ACADEMY",
      question: stagedQuestion,
      onRevealHint,
    });
    const hintButton = findButton(resources.en.player.hint) as HTMLButtonElement;

    await act(async () => {
      hintButton.click();
      hintButton.click();
    });
    await flush();

    expect(onRevealHint).toHaveBeenCalledTimes(1);
    expect(onRevealHint).toHaveBeenCalledWith(0);
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);
    expect(container.textContent).not.toContain(stagedQuestion.stagedHints![1]);
  });

  it("restores assistance and revealed stages after refresh from initial props", async () => {
    await renderPlayer("en", {
      mode: "SPACE_ACADEMY",
      question: stagedQuestion,
      initialHintStage: 2,
      assisted: true,
    });
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);
    expect(container.textContent).toContain(stagedQuestion.stagedHints![1]);
    expect(container.textContent).not.toContain(stagedQuestion.stagedHints![2]);
    expect(container.textContent).toContain(resources.en.player.hintUsed);
    expect(
      container.textContent
    ).toContain(resources.en.player.hintProgress.replace("{{current}}", "2").replace("{{total}}", "3"));
  });

  it("falls back to the existing safe hint for unsupported problem types", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: fallbackQuestion,
    });
    expect(container.textContent).not.toContain("question-hint-panel");
    const hintButton = findButton(resources.en.player.hint) as HTMLButtonElement;
    await act(async () => {
      hintButton.click();
    });
    expect(container.textContent).toContain("Legacy safe hint.");
  });

  it.each(["en", "id"] as const)(
    "hides staged hint controls and panels when hints are disabled (%s)",
    async (locale) => {
      const copy = resources[locale].player;
      await renderPlayer(locale, {
        mode: "GALAXY_TRAINING",
        question: stagedQuestion,
        hintsEnabled: false,
        initialHintStage: 1,
      });

      const labels = new Set(
        Array.from(container.querySelectorAll("button")).map((button) =>
          button.textContent?.trim()
        )
      );
      expect(labels.has(copy.hint)).toBe(false);
      expect(labels.has(copy.nextHint)).toBe(false);
      expect(container.textContent).not.toContain(stagedQuestion.stagedHints![0]);
      expect(container.textContent).not.toContain(stagedQuestion.hints![0]);
      expect(container.querySelector("#question-hint-panel")).toBeNull();
    }
  );

  it("hides plain legacy hint controls and panels when hints are disabled", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: fallbackQuestion,
      hintsEnabled: false,
    });

    expect(findButton(resources.en.player.hint)).toBeUndefined();
    expect(container.textContent).not.toContain(fallbackQuestion.hints![0]);
  });

  it("updates displayed hints when a fresher initialHintStage arrives while mounted", async () => {
    const i18n = await makeI18n("en");
    const renderWithStage = async (stage: number, assisted: boolean) => {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <QuestionPlayer
              mode="SPACE_ACADEMY"
              locale="en"
              question={{ ...stagedQuestion, locale: "en" }}
              initialHintStage={stage}
              assisted={assisted}
              onSubmit={vi.fn()}
            />
          </I18nextProvider>
        );
      });
      await flush();
    };

    await renderWithStage(0, false);
    expect(container.textContent).not.toContain(stagedQuestion.stagedHints![0]);

    await renderWithStage(2, true);
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);
    expect(container.textContent).toContain(stagedQuestion.stagedHints![1]);
    expect(container.textContent).not.toContain(stagedQuestion.stagedHints![2]);
    expect(container.textContent).toContain(
      resources.en.player.hintProgress.replace("{{current}}", "2").replace("{{total}}", "3")
    );
    expect(findButton(resources.en.player.nextHint)).toBeDefined();
  });

  it("hides staged hint reveal and panel buttons once the question is solved", async () => {
    await renderPlayer("en", {
      mode: "SPACE_ACADEMY",
      question: stagedQuestion,
      locked: true,
      isCorrect: true,
      workedSolution: { correctAnswers: { answer: "11" }, steps: [{ text: "6 + 5 = 11" }] },
    });
    expect(findButton(resources.en.player.hint)).toBeUndefined();
    expect(findButton(resources.en.player.nextHint)).toBeUndefined();
  });

  it("hides staged hint reveal when a worked solution is shown", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: stagedQuestion,
      locked: true,
      isCorrect: false,
      workedSolution: { correctAnswers: { answer: "11" }, steps: [{ text: "6 + 5 = 11" }] },
    });
    expect(findButton(resources.en.player.hint)).toBeUndefined();
    expect(findButton(resources.en.player.nextHint)).toBeUndefined();
  });

  it("ignores a double-click event even after the reveal cooldown has elapsed", async () => {
    await renderPlayer("en", {
      mode: "GALAXY_TRAINING",
      question: stagedQuestion,
    });
    const hintButton = findButton(resources.en.player.hint) as HTMLButtonElement;
    await act(async () => {
      hintButton.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    await flush();
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);

    await waitForHintCooldown();
    const nextButton = findButton(resources.en.player.nextHint) as HTMLButtonElement;
    await act(async () => {
      nextButton.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    });
    await flush();
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);
    expect(container.textContent).not.toContain(stagedQuestion.stagedHints![1]);
  });

  it("resets hint state when moving to the next question only", async () => {
    await renderPlayer("en", {
      mode: "SPACE_ACADEMY",
      question: stagedQuestion,
      assisted: false,
    });
    const hintButton = findButton(resources.en.player.hint) as HTMLButtonElement;
    await act(async () => {
      hintButton.click();
    });
    await flush();
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);

    // Re-rendering the same question keeps its revealed hint state.
    const i18n = await makeI18n("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            mode="SPACE_ACADEMY"
            locale="en"
            question={{ ...stagedQuestion, locale: "en" }}
            initialHintStage={1}
            assisted
            onSubmit={vi.fn()}
          />
        </I18nextProvider>
      );
    });
    await flush();
    expect(container.textContent).toContain(stagedQuestion.stagedHints![0]);

    // Switching to a new question resets the local staged hint state.
    const nextQuestion: RenderedQuestion = {
      ...stagedQuestion,
      id: "staged-q-2",
      stem: "7 + 8 = ?",
      stagedHints: [
        "Next stage one.",
        "Next stage two.",
        "Next stage three.",
      ],
    };
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            mode="SPACE_ACADEMY"
            locale="en"
            question={nextQuestion}
            initialHintStage={0}
            assisted={false}
            onSubmit={vi.fn()}
          />
        </I18nextProvider>
      );
    });
    await flush();
    expect(container.textContent).not.toContain(stagedQuestion.stagedHints![0]);
    expect(container.textContent).not.toContain("Next stage one.");
    expect(findButton(resources.en.player.hint)).toBeDefined();
  });
});
