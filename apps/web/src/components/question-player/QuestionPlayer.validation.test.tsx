// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import type { RenderedQuestion } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionPlayer, type QuestionPlayerProps } from "./QuestionPlayer";

vi.mock("../ttsAudio", () => ({
  isNeuralTtsReady: () => false,
  playAudioUrl: vi.fn(),
  prefetchTts: vi.fn(async () => null),
  speakWebSpeech: vi.fn(),
  stopSharedAudio: vi.fn(),
  unlockSharedAudio: vi.fn(),
  warmTtsCapability: vi.fn(async () => false),
}));

vi.mock("./tools/MathToolsDrawer", () => ({
  MathToolsDrawer: () => null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function makeI18n(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    ns: ["player"],
    defaultNS: "player",
    interpolation: { escapeValue: false },
  });
  return i18n;
}

function makeQuestion(overrides: Partial<RenderedQuestion>): RenderedQuestion {
  return {
    id: "q-1",
    templateCode: "g1_add_within_20",
    seed: 1,
    grade: 1,
    skillCode: "num-add-within-20",
    skillName: "Addition within 20",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 1,
    inputType: "single_numeric",
    locale: "en",
    stem: "7 + 8 = ?",
    ttsText: "7 plus 8",
    hints: [],
    parts: [{ key: "answer" }],
    ...overrides,
  };
}

const singleNumericQuestion = () =>
  makeQuestion({ inputType: "single_numeric", parts: [{ key: "answer" }] });

const multiNumericQuestion = () =>
  makeQuestion({
    inputType: "multi_numeric",
    parts: [
      { key: "tens", label: "Tens" },
      { key: "ones", label: "Ones" },
    ],
  });

const fractionQuestion = () =>
  makeQuestion({
    inputType: "fraction",
    parts: [
      { key: "numerator", label: "Numerator" },
      { key: "denominator", label: "Denominator" },
    ],
  });

const mcqQuestion = () =>
  makeQuestion({
    inputType: "mcq",
    options: [
      { key: "A", label: "7" },
      { key: "B", label: "15" },
      { key: "C", label: "12" },
    ],
  });

describe("QuestionPlayer empty answer guard", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderPlayer(
    opts: Partial<QuestionPlayerProps> & { question: RenderedQuestion },
  ) {
    const locale = opts.locale ?? "en";
    const onSubmit = opts.onSubmit ?? vi.fn();
    const onSaveDraft = opts.onSaveDraft ?? vi.fn(async () => true);
    const i18n = await makeI18n(locale);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer
            mode={opts.mode ?? "GALAXY_TRAINING"}
            locale={locale}
            question={opts.question}
            locked={opts.locked}
            isCorrect={opts.isCorrect}
            submittedAnswer={opts.submittedAnswer}
            workedSolution={opts.workedSolution}
            submitting={opts.submitting}
            saving={opts.saving}
            onSubmit={onSubmit}
            onSkip={opts.onSkip}
            onNext={opts.onNext}
            onSaveDraft={opts.onSaveDraft ? onSaveDraft : undefined}
            onDraftChange={opts.onDraftChange}
            extraHeaderActions={opts.extraHeaderActions}
          />
        </I18nextProvider>,
      );
    });
    return { onSubmit, onSaveDraft };
  }

  function findButton(label: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
      candidate.textContent?.includes(label),
    );
    if (!button) throw new Error(`Button not found: ${label}`);
    return button;
  }

  function findOption(key: string): HTMLButtonElement {
    const button = Array.from(
      container.querySelectorAll<HTMLButtonElement>("form button"),
    ).find((candidate) => candidate.textContent?.trim().startsWith(key));
    if (!button) throw new Error(`Option not found: ${key}`);
    return button;
  }

  async function submitForm() {
    const form = container.querySelector("form");
    if (!form) throw new Error("Question form not found");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  }

  async function typeInto(input: HTMLInputElement, value: string) {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function alertText(): string | null {
    return container.querySelector('[role="alert"]')?.textContent ?? null;
  }

  it.each([
    {
      name: "single numeric",
      question: singleNumericQuestion(),
      focusId: "ans-answer",
    },
    {
      name: "multi numeric",
      question: multiNumericQuestion(),
      focusId: "ans-tens",
    },
    {
      name: "fraction",
      question: fractionQuestion(),
      focusId: "ans-numerator",
    },
    {
      name: "mcq",
      question: mcqQuestion(),
      focusId: null,
    },
  ])("rejects an empty $name submit with an alert and keeps the button enabled", async ({
    question,
    focusId,
  }) => {
    const { onSubmit } = await renderPlayer({ question });
    const submitButton = findButton("Submit Answer");

    await submitForm();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe("Type your answer first!");
    expect(submitButton.disabled).toBe(false);
    if (focusId) {
      expect(document.activeElement).toBe(container.querySelector(`#${focusId}`));
    } else {
      expect(document.activeElement).toBe(container.querySelector("form button"));
    }
  });

  it.each([
    { name: "numeric", question: singleNumericQuestion(), focusId: "ans-answer" },
    { name: "fraction", question: fractionQuestion(), focusId: "ans-numerator" },
    { name: "multi-part", question: multiNumericQuestion(), focusId: "ans-tens" },
  ])("treats whitespace-only answers as empty for $name input", async ({
    question,
    focusId,
  }) => {
    const { onSubmit } = await renderPlayer({ question });
    const input = container.querySelector<HTMLInputElement>(`#${focusId}`)!;
    await typeInto(input, "   ");

    await submitForm();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe("Type your answer first!");
    expect(document.activeElement).toBe(input);
  });

  it.each([
    {
      name: "multi-part",
      question: multiNumericQuestion(),
      filledKey: "tens",
      emptyKey: "ones",
      filledValue: "3",
      emptyValue: "4",
    },
    {
      name: "fraction",
      question: fractionQuestion(),
      filledKey: "numerator",
      emptyKey: "denominator",
      filledValue: "3",
      emptyValue: "4",
    },
  ])("does not submit a half-filled $name answer and focuses the empty box", async ({
    question,
    filledKey,
    emptyKey,
    filledValue,
    emptyValue,
  }) => {
    const { onSubmit } = await renderPlayer({ question });
    const filledInput = container.querySelector<HTMLInputElement>(`#ans-${filledKey}`)!;
    const emptyInput = container.querySelector<HTMLInputElement>(`#ans-${emptyKey}`)!;
    await typeInto(filledInput, filledValue);

    await submitForm();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe("Type your answer first!");
    expect(document.activeElement).toBe(emptyInput);

    await typeInto(emptyInput, emptyValue);
    expect(alertText()).toBeNull();

    await submitForm();
    expect(onSubmit).toHaveBeenCalledWith({ [filledKey]: filledValue, [emptyKey]: emptyValue });
  });

  it("submits a multi-part answer only when every box is filled", async () => {
    const { onSubmit } = await renderPlayer({ question: multiNumericQuestion() });
    await typeInto(container.querySelector<HTMLInputElement>("#ans-tens")!, "3");
    await typeInto(container.querySelector<HTMLInputElement>("#ans-ones")!, "4");

    await submitForm();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ tens: "3", ones: "4" });
    expect(alertText()).toBeNull();
  });

  it.each([
    { locale: "en" as const, expected: "Type your answer first!" },
    { locale: "id" as const, expected: "Isi jawabanmu dulu, ya!" },
  ])("shows the $locale empty-answer message", async ({ locale, expected }) => {
    const { onSubmit } = await renderPlayer({ question: singleNumericQuestion(), locale });

    await submitForm();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe(expected);
  });

  it("requires choosing an MCQ option, clears the alert on choice, then submits", async () => {
    const { onSubmit } = await renderPlayer({ question: mcqQuestion() });
    const optionA = findOption("A");
    const optionB = findOption("B");

    await submitForm();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe("Type your answer first!");
    expect(document.activeElement).toBe(optionA);

    await act(async () => {
      optionB.click();
    });
    expect(alertText()).toBeNull();

    await submitForm();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ choice: "B" });
  });

  it("rejects a whitespace-only MCQ choice", async () => {
    const { onSubmit } = await renderPlayer({
      question: mcqQuestion(),
      submittedAnswer: { choice: "   " },
    });

    await submitForm();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe("Type your answer first!");
  });

  it.each(["SPACE_ACADEMY", "ASTRO_QUIZ"] as const)(
    "still allows saving an unfinished draft in %s",
    async (mode) => {
      const onSaveDraft = vi.fn(async () => true);
      const { onSubmit } = await renderPlayer({
        question: multiNumericQuestion(),
        mode,
        onSaveDraft,
      });

      const saveButton = findButton("Save");
      await act(async () => {
        saveButton.click();
        await Promise.resolve();
      });
      expect(onSaveDraft).toHaveBeenLastCalledWith({});
      expect(onSubmit).not.toHaveBeenCalled();
      expect(alertText()).toBeNull();

      await typeInto(container.querySelector<HTMLInputElement>("#ans-tens")!, "3");
      await act(async () => {
        saveButton.click();
        await Promise.resolve();
      });
      expect(onSaveDraft).toHaveBeenLastCalledWith({ tens: "3" });
      expect(onSubmit).not.toHaveBeenCalled();
      expect(alertText()).toBeNull();
    },
  );

  it("clears the alert when typing into a previously empty box", async () => {
    await renderPlayer({ question: singleNumericQuestion() });
    const input = container.querySelector<HTMLInputElement>("#ans-answer")!;

    await submitForm();
    expect(alertText()).toBe("Type your answer first!");

    await typeInto(input, "15");
    expect(alertText()).toBeNull();
  });
});
