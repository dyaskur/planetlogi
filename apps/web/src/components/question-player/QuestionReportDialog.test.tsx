// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ApiError, type RenderedQuestion } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionPlayer } from "./QuestionPlayer";
import { exactSeed } from "./QuestionReportDialog";

const reportQuestion = vi.hoisted(() => vi.fn());
vi.mock("../../store/authStore", () => ({
  apiClient: { reportQuestion },
  resolveApiUrl: (path: string) => path,
}));
vi.mock("../ttsAudio", () => ({
  cancelWebSpeechIfActive: vi.fn(),
  isNeuralTtsReady: () => false,
  playAudioUrl: vi.fn(),
  prefetchTts: vi.fn(),
  speakWebSpeech: vi.fn(),
  stopSharedAudio: vi.fn(),
  unlockSharedAudio: vi.fn(),
  warmTtsCapability: vi.fn(async () => {}),
}));

const copy = resources.id.player.feedbackModal;

const question: RenderedQuestion = {
  id: "PL-G3-FRAC-1798412345678901235",
  templateCode: "g3_equiv_fraction",
  seed: Number("1798412345678901235"),
  grade: 3,
  skillCode: "frac-equiv",
  skillName: "Pecahan Senilai",
  curriculumCode: "KURIKULUM_MERDEKA",
  difficulty: 2,
  inputType: "single_numeric",
  locale: "id",
  stem: "1/2 = ?/4",
  ttsText: "1/2 = ?/4",
  hints: [],
};

it("shows the question code only in the report window", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    lng: "id",
    resources: resources as unknown as Record<string, Record<string, Record<string, unknown>>>,
    ns: ["player"],
    interpolation: { escapeValue: false },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QuestionPlayer mode="GALAXY_TRAINING" question={question} locale="id" onSubmit={vi.fn()} />
      </I18nextProvider>
    )
  );
  expect(container.textContent).not.toContain(question.id);
  const report = Array.from(container.querySelectorAll("button")).find((b) =>
    [b.textContent, b.getAttribute("aria-label"), b.title].some((s) => s?.includes(resources.id.player.reportQuestion))
  );
  await act(async () => report!.click());
  expect(container.querySelector('[role="dialog"]')?.textContent).toContain(question.id);
  await act(async () => root.unmount());
  container.remove();
});

describe("question report", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    reportQuestion.mockReset();
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      lng: "id",
      resources: resources as unknown as Record<string, Record<string, Record<string, unknown>>>,
      ns: ["player"],
      interpolation: { escapeValue: false },
      react: { useSuspense: false },
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionPlayer mode="GALAXY_TRAINING" question={question} locale="id" onSubmit={vi.fn()} />
        </I18nextProvider>
      );
    });
    await click(resources.id.player.reportQuestion);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function button(label: string) {
    const found = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
    if (!found) throw new Error(`button not found: ${label}`);
    return found;
  }
  async function click(label: string) {
    await act(async () => button(label).click());
  }
  async function type(value: string) {
    const el = container.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const dialogText = () => container.querySelector('[role="dialog"]')?.textContent ?? "";

  it("sends the exact question once and thanks the child only after the server accepts it", async () => {
    let accept!: (receipt: { id: string; status: string }) => void;
    reportQuestion.mockReturnValue(new Promise((resolve) => (accept = resolve)));

    await click(copy.reasons.PICTURE);
    await type("  Gambarnya terpotong  ");
    await act(async () => {
      const send = button(copy.send);
      send.click();
      send.click();
    });

    expect(reportQuestion).toHaveBeenCalledTimes(1);
    expect(reportQuestion).toHaveBeenCalledWith({
      locale: "id",
      mode: "GALAXY_TRAINING",
      templateCode: "g3_equiv_fraction",
      seed: "1798412345678901235",
      reason: "PICTURE",
      message: "Gambarnya terpotong",
    });
    expect(button(copy.sending).disabled).toBe(true);
    expect(dialogText()).not.toContain(copy.sent);

    await act(async () => accept({ id: "fb-1", status: "OPEN" }));
    expect(dialogText()).toContain(copy.sent);

    await click(copy.close);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await click(resources.id.player.reportQuestion);
    expect(container.querySelector("textarea")!.value).toBe("");
  });

  it.each([
    [new ApiError(429, "slow down"), copy.errors.tooMany],
    [new ApiError(503, "down"), copy.errors.generic],
    [new TypeError("Failed to fetch"), copy.errors.generic],
  ])("keeps the report and shows no thank-you when sending fails (%s)", async (failure, expected) => {
    reportQuestion.mockRejectedValue(failure);
    await type("Kuncinya salah");
    await click(copy.send);

    expect(container.querySelector('[role="alert"]')!.textContent).toBe(expected);
    expect(dialogText()).not.toContain(copy.sent);

    // Still there after closing and reopening the dialog.
    await click(resources.id.player.cancel);
    await click(resources.id.player.reportQuestion);
    expect(container.querySelector("textarea")!.value).toBe("Kuncinya salah");
  });

  it("does not send an empty report, but accepts a reason without text", async () => {
    await type("   ");
    await click(copy.send);
    expect(reportQuestion).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(copy.errors.empty);

    reportQuestion.mockResolvedValue({ id: "fb-2", status: "OPEN" });
    await click(copy.reasons.UNCLEAR);
    await click(copy.send);
    expect(reportQuestion.mock.calls[0]![0]).toMatchObject({ reason: "UNCLEAR" });
    expect(reportQuestion.mock.calls[0]![0]).not.toHaveProperty("message");
  });

  it("reads 64-bit and negative seeds from the question id and falls back to the seed field", () => {
    expect(exactSeed({ id: "PL-G3-FRAC--1798412345678901235", seed: Number("-1798412345678901235") })).toBe(
      "-1798412345678901235"
    );
    expect(exactSeed({ id: "PL-G1-1", seed: 101 })).toBe("101");
  });
});
