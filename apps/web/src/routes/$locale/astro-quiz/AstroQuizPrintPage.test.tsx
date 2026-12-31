// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrintablePaper, RenderedQuestion } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { AstroQuizPrintPage } from "./AstroQuizPrintPage";

let root: Root | null = null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

function makeQuestion(overrides: Partial<RenderedQuestion>): RenderedQuestion {
  return {
    id: "q-1",
    templateCode: "test_template",
    seed: 1,
    grade: 1,
    skillCode: "num-add-within-20",
    skillName: "Addition within 20",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 1,
    inputType: "single_numeric",
    locale: "en",
    stem: "Question",
    ttsText: "Question",
    hints: [],
    ...overrides,
  };
}

function makePaper(
  questions: RenderedQuestion[],
  answerKeys?: Array<Record<string, string>>
): PrintablePaper {
  return {
    paperCode: "G1-TOP-02",
    title: "Test Paper",
    grade: 1,
    category: "TOP_SCHOOL",
    questions,
    answerKeyAvailable: true,
    answerKeys,
  };
}

function mockPrintablePaper(worksheet: PrintablePaper, key: PrintablePaper) {
  return vi
    .spyOn(apiClient, "getPrintablePaper")
    .mockImplementation(async (_code, _locale, includeKey = false) =>
      includeKey ? key : worksheet
    );
}

async function renderPrintPage(locale: Locale): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <AstroQuizPrintPage locale={locale} paperCode="G1-TOP-02" />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

async function openAnswerKey(container: HTMLElement) {
  const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
  expect(checkbox).not.toBeNull();
  await act(async () => {
    checkbox!.click();
  });
  await vi.waitFor(() => {
    const keySection = container.querySelector("section");
    expect(keySection).not.toBeNull();
    expect(keySection!.querySelector("ol li")).not.toBeNull();
  });
}

describe("AstroQuizPrintPage", () => {
  it("prints the picture before the options and has a line for each header field", async () => {
    const question = makeQuestion({
      inputType: "mcq",
      stem: "How many stars?",
      options: [
        { key: "A", label: "4" },
        { key: "B", label: "5" },
      ],
      diagram: { type: "object_count", params: { count: 4, icon: "star" } },
    });
    mockPrintablePaper(makePaper([question]), makePaper([question], [{ choice: "A" }]));
    const container = await renderPrintPage("en");
    await vi.waitFor(() => expect(container.querySelector("article ol li")).not.toBeNull());

    const picture = container.querySelector('article ol [role="img"]')!;
    const options = container.querySelector("article ol ul")!;
    expect(picture.compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const header = container.querySelector("article header")!;
    expect(header.querySelectorAll("p > strong + span[aria-hidden]")).toHaveLength(3);
    // Only the score box still uses underscores; long ones wrapped on narrow paper.
    expect(header.textContent).not.toMatch(/_{4,}/);
  });

  it("shows the letter and option text for multiple-choice questions in the answer key", async () => {
    const question = makeQuestion({
      id: "mcq-1",
      inputType: "mcq",
      stem: "Which number is even?",
      options: [
        { key: "A", label: "36" },
        { key: "B", label: "48" },
        { key: "C", label: "51" },
      ],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ choice: "B" }])
    );

    const container = await renderPrintPage("en");
    await vi.waitFor(() => expect(container.textContent).toContain("Which number is even?"));

    await openAnswerKey(container);
    const item = container.querySelector("section ol li")!;
    expect(item.textContent).toContain("B. 48");
    expect(item.textContent).not.toContain("choice");
    expect(item.textContent).not.toContain("answer");
  });

  it("pairs answer key options with the questions from the key response", async () => {
    const worksheetQuestion = makeQuestion({
      id: "mcq-stale",
      inputType: "mcq",
      options: [
        { key: "A", label: "12" },
        { key: "B", label: "18" },
      ],
    });
    const keyQuestion = makeQuestion({
      id: "mcq-stale",
      inputType: "mcq",
      options: [
        { key: "A", label: "99" },
        { key: "B", label: "88" },
      ],
    });
    mockPrintablePaper(
      makePaper([worksheetQuestion]),
      makePaper([keyQuestion], [{ choice: "B" }])
    );

    const container = await renderPrintPage("en");
    await vi.waitFor(() => expect(container.textContent).toContain("Question"));

    await openAnswerKey(container);
    const item = container.querySelector("section ol li")!;
    expect(item.textContent).toContain("B. 88");
    expect(item.textContent).not.toContain("B. 18");
  });

  it.each([
    ["en", "Answer"],
    ["id", "Jawaban"],
  ] as const)("prints the translated answer label for unlabeled parts in %s", async (locale, label) => {
    const question = makeQuestion({
      id: "numeric-1",
      stem: locale === "id" ? "Berapa panjangnya?" : "What is the length?",
      parts: [{ key: "answer", suffix: "cm" }],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ answer: "5" }])
    );

    const container = await renderPrintPage(locale);
    await vi.waitFor(() => expect(container.querySelector("article ol li")).not.toBeNull());

    const worksheetItem = container.querySelector("article ol li")!;
    expect(worksheetItem.textContent).toContain(label);
    expect(worksheetItem.textContent).toContain(`${label}: ______________ cm`);
    expect(worksheetItem.textContent).not.toContain("answer:");
  });

  it("prints prefix and suffix around the worksheet answer line", async () => {
    const question = makeQuestion({
      id: "unit-1",
      stem: "What is the mass?",
      parts: [{ key: "answer", prefix: "Rp", suffix: "kg" }],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ answer: "37" }])
    );

    const container = await renderPrintPage("en");
    await vi.waitFor(() => expect(container.textContent).toContain("What is the mass?"));

    const worksheetItem = container.querySelector("article ol li")!;
    expect(worksheetItem.textContent).toContain(
      "Answer: Rp ______________ kg"
    );

    await openAnswerKey(container);
    const keyItem = container.querySelector("section ol li")!;
    expect(keyItem.textContent).toContain("Rp 37 kg");
  });

  it.each([
    ["en", "3.5 cm"],
    ["id", "3,5 cm"],
  ] as const)("formats single-part numeric answer keys with locale decimals and units in %s", async (locale, expected) => {
    const question = makeQuestion({
      id: "decimal-1",
      locale,
      parts: [{ key: "answer", suffix: "cm" }],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ answer: "3.5" }])
    );

    const container = await renderPrintPage(locale);
    await vi.waitFor(() => expect(container.querySelector("article ol li")).not.toBeNull());
    await openAnswerKey(container);

    const keyItem = container.querySelector("section ol li")!;
    expect(keyItem.textContent).toContain(expected);
    expect(keyItem.textContent).not.toContain("answer:");
    expect(keyItem.textContent).not.toContain("Answer:");
  });

  it("uses translated labels for unlabeled parts in multi-part answer keys", async () => {
    const question = makeQuestion({
      id: "multi-1",
      inputType: "multi_numeric",
      locale: "id",
      parts: [
        { key: "area", label: "Luas", suffix: "cm²" },
        { key: "perimeter", suffix: "cm" },
      ],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ area: "24", perimeter: "20" }])
    );

    const container = await renderPrintPage("id");
    await vi.waitFor(() => expect(container.querySelector("article ol li")).not.toBeNull());
    await openAnswerKey(container);

    const keyItem = container.querySelector("section ol li")!;
    expect(keyItem.textContent).toContain("Luas: 24 cm²");
    expect(keyItem.textContent).toContain("Jawaban: 20 cm");
    expect(keyItem.textContent).not.toContain("perimeter");
    expect(keyItem.textContent).not.toContain("area");
  });

  it("prints fractions as fractions in the answer key", async () => {
    const question = makeQuestion({
      id: "fraction-1",
      inputType: "fraction",
      parts: [
        { key: "numerator", label: "Numerator" },
        { key: "denominator", label: "Denominator" },
      ],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ denominator: "8", numerator: "5" }])
    );

    const container = await renderPrintPage("en");
    await vi.waitFor(() => expect(container.querySelector("article ol li")).not.toBeNull());
    await openAnswerKey(container);
    expect(container.querySelector("section ol li")!.textContent).toContain("5/8");
  });

  it("prints a short blank line for multiple-choice worksheet answers", async () => {
    const question = makeQuestion({
      id: "mcq-2",
      inputType: "mcq",
      locale: "id",
      options: [
        { key: "A", label: "12" },
        { key: "B", label: "18" },
      ],
    });
    mockPrintablePaper(
      makePaper([question]),
      makePaper([question], [{ choice: "A" }])
    );

    const container = await renderPrintPage("id");
    await vi.waitFor(() => expect(container.querySelector("article ol li")).not.toBeNull());

    const worksheetItem = container.querySelector("article ol li")!;
    const answerLine = Array.from(worksheetItem.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("Jawaban:")
    );
    expect(answerLine?.textContent?.trim()).toMatch(/^Jawaban:\s+_{6}$/);
    expect(answerLine?.textContent?.trim()).not.toMatch(/_{7,}/);
    expect(worksheetItem.textContent).not.toContain("answer:");
  });
});
