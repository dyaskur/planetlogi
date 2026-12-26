// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AcademyTeachingBody } from "@planetlogi/api-client";
import { TeachingBodySection } from "./TeachingBodySection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const body: AcademyTeachingBody = {
  objective: "Compare unit fractions",
  prerequisite: "Read shaded bars",
  concept: "More pieces means smaller pieces.",
  representations: [
    {
      kind: "diagram",
      title: "One third",
      text: "One of three equal parts.",
      diagram: { type: "fraction_bar", params: { numerator: 1, denominator: 3 } },
    },
    { kind: "text", title: "Pizza", text: "More slices, smaller slice." },
  ],
  workedExamples: [
    { prompt: "Which is larger, 1/4 or 1/6?", steps: ["Compare cuts.", "1/4 wins."], answer: "1/4" },
  ],
  misconception: { mistake: "8 is bigger so 1/8 is bigger.", correction: "More pieces, smaller pieces." },
  tryIt: [
    {
      question: "Which is larger: 1/3 or 1/7?",
      answer: "1/3",
      hint: "Fewer cuts, bigger pieces.",
      feedbackWrong: "The bigger denominator means smaller pieces.",
    },
  ],
  talkPrompt: "Explain it to a partner.",
  handsOn: "Fold paper strips.",
};

describe("TeachingBodySection", () => {
  let container: HTMLDivElement;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(() => container.remove());

  it("renders teaching content and gives hint-first try-it feedback", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources,
      lng: "en",
      fallbackLng: "en",
      ns: ["academy", "player"],
      defaultNS: "academy",
      interpolation: { escapeValue: false },
    });
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <TeachingBodySection body={body} />
        </I18nextProvider>,
      );
    });
    expect(container.textContent).toContain("More pieces means smaller pieces.");
    expect(container.textContent).toContain("Which is larger, 1/4 or 1/6?");
    expect(container.querySelector('[role="img"]')).not.toBeNull();

    const buttons = [...container.querySelectorAll("button")];
    const hintButton = buttons.find((b) => b.textContent === "Hint");
    expect(hintButton).toBeDefined();
    await act(async () => hintButton!.click());
    expect(container.textContent).toContain("Fewer cuts, bigger pieces.");

    const input = container.querySelector("input")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      setter.call(input, "1/7");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const checkButton = buttons.find((b) => b.textContent === "Check");
    await act(async () => checkButton!.click());
    expect(container.textContent).toContain("The bigger denominator means smaller pieces.");
  });
});
