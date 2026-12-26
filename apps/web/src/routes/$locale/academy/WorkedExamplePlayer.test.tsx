// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWorkedExampleCache } from "./examples/loadWorkedExample";
import { WorkedExamplePlayer } from "./WorkedExamplePlayer";

async function makeI18n(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["academy", "common", "player"],
    defaultNS: "academy",
  });
  return i18n;
}

async function flush() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
  }
}

describe("WorkedExamplePlayer", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    clearWorkedExampleCache();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders EN mathengine diagram example, navigates with Next/Back/keyboard, and triggers onPractice", async () => {
    const onPractice = vi.fn();
    const i18n = await makeI18n("en");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="g1-wn-l1"
            locale="en"
            title="Using a Number Line to Add"
            onPractice={onPractice}
          />
        </I18nextProvider>
      );
    });
    await flush();

    const player = container.querySelector('[data-testid="worked-example-player"]') as HTMLElement;
    expect(player).not.toBeNull();
    expect(player.getAttribute("data-source")).toBe("mathengine");
    expect(container.textContent).toContain(resources.en.academy.workedExample.badge);
    expect(container.textContent).toContain(resources.en.academy.workedExample.readOnlyNote);
    expect(container.querySelector("svg")).not.toBeNull();

    // Advance via Next button
    const nextBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.academy.workedExample.next)
    )!;
    expect(nextBtn.className).toContain("min-h-11");
    await act(async () => {
      nextBtn.click();
    });
    expect(container.textContent).toContain("Step 2 of");

    // Advance with ArrowRight keyboard key until Answer step
    await act(async () => {
      player.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    await act(async () => {
      player.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(container.textContent).toContain(resources.en.academy.workedExample.answerLabel);
    expect(container.textContent).toContain("10 stars");

    // Step back via ArrowLeft
    await act(async () => {
      player.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(container.textContent).not.toContain("Answer:");

    // Jump to Guided Practice
    const practiceBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.academy.workedExample.goToPractice)
    )!;
    expect(practiceBtn.className).toContain("min-h-11");
    await act(async () => {
      practiceBtn.click();
    });
    expect(onPractice).toHaveBeenCalledTimes(1);
  });

  it("renders Indonesian reviewed tiny-pool example for G6 quarter circle with diagram and badge", async () => {
    const i18n = await makeI18n("id");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="g6-ch-l5"
            locale="id"
            title="Luas Seperempat Lingkaran"
          />
        </I18nextProvider>
      );
    });
    await flush();

    const player = container.querySelector('[data-testid="worked-example-player"]') as HTMLElement;
    expect(player).not.toBeNull();
    expect(player.getAttribute("data-source")).toBe("reviewed");
    expect(container.textContent).toContain(resources.id.academy.workedExample.reviewedBadge);
    expect(container.textContent).toContain("42 cm");
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("renders no placeholder or blank video frame when lesson code has no example", async () => {
    const i18n = await makeI18n("en");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="unknown-lesson-999"
            locale="en"
            title="Unknown Lesson"
          />
        </I18nextProvider>
      );
    });
    await flush();

    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.innerHTML).toBe("");
  });
});
