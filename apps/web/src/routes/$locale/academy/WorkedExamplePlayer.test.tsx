// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as loader from "./examples/loadWorkedExample";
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
    loader.clearWorkedExampleCache();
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

  it("renders accessible region, tablist/tabpanel linkage, Arrow/Home/End keys, and onPractice", async () => {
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
    expect(player.getAttribute("role")).toBe("region");
    expect(player.getAttribute("aria-label")).toBe("Using a Number Line to Add");
    expect(player.hasAttribute("tabindex")).toBe(false);
    expect(player.getAttribute("data-source")).toBe("mathengine");
    expect(container.textContent).toContain(resources.en.academy.workedExample.badge);
    expect(container.textContent).toContain(resources.en.academy.workedExample.readOnlyNote);
    expect(container.querySelector("svg")).not.toBeNull();

    const tablist = player.querySelector('[role="tablist"]') as HTMLElement;
    const tabs = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const panel = player.querySelector('[role="tabpanel"]') as HTMLElement;
    expect(tabs.length).toBeGreaterThanOrEqual(3);
    expect(tabs[0]!.textContent).toContain("Understand the Problem");
    // The tab is named by its own text, so a reader never hears "Step 2: Step 1".
    expect(tabs.every((tab) => !tab.hasAttribute("aria-label"))).toBe(true);
    expect(tabs[0]!.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]!.id);

    // End jumps to final Answer step, Home jumps back to Step 1
    await act(async () => {
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(panel.textContent).toContain(resources.en.academy.workedExample.answerLabel);
    expect(panel.textContent).toContain("10 stars");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[tabs.length - 1]!.id);

    await act(async () => {
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]!.id);

    // ArrowRight advances one step; ArrowLeft goes back one step
    await act(async () => {
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[1]!.id);
    await act(async () => {
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]!.id);

    const practiceBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.academy.workedExample.goToPractice)
    )!;
    expect(practiceBtn.className).toContain("min-h-11");
    await act(async () => {
      practiceBtn.click();
    });
    expect(onPractice).toHaveBeenCalledTimes(1);
  });

  it("renders Indonesian supplemental G3 parallel/perpendicular lines with neutral badge and SVG diagram", async () => {
    const i18n = await makeI18n("id");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="g3-ag-l3"
            locale="id"
            title="Garis Sejajar & Tegak Lurus"
          />
        </I18nextProvider>
      );
    });
    await flush();

    const player = container.querySelector('[data-testid="worked-example-player"]') as HTMLElement;
    expect(player).not.toBeNull();
    expect(player.getAttribute("data-source")).toBe("supplemental");
    expect(container.textContent).toContain(resources.id.academy.workedExample.badge);
    expect(container.textContent).not.toContain("Terkurasi");
    expect(container.textContent).not.toContain("Reviewed");
    expect(container.querySelector("svg")).not.toBeNull();

    const tablist = player.querySelector('[role="tablist"]') as HTMLElement;
    await act(async () => {
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(container.textContent).toContain("B. Garis tegak lurus");
  });

  it("renders Indonesian mathengine G5 cube volume with ID thousands separator", async () => {
    const i18n = await makeI18n("id");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="g5-rv-l4"
            locale="id"
            title="Volume Kubus"
          />
        </I18nextProvider>
      );
    });
    await flush();

    const player = container.querySelector('[data-testid="worked-example-player"]') as HTMLElement;
    expect(player).not.toBeNull();
    expect(player.getAttribute("data-source")).toBe("mathengine");
    expect(container.textContent).toContain(resources.id.academy.workedExample.badge);
    expect(container.textContent).not.toContain("Terkurasi");
    expect(container.textContent).not.toContain("Reviewed");
    expect(container.querySelector("svg")).not.toBeNull();

    const tablist = player.querySelector('[role="tablist"]') as HTMLElement;
    await act(async () => {
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(container.textContent).toContain("2.744 m³");
  });

  it("notifies parent and renders no placeholder when lesson code has no example", async () => {
    const onMissingChange = vi.fn();
    const i18n = await makeI18n("en");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="unknown-lesson-999"
            locale="en"
            title="Unknown Lesson"
            onMissingChange={onMissingChange}
          />
        </I18nextProvider>
      );
    });
    await flush();

    expect(onMissingChange).toHaveBeenCalledWith(true);
    expect(container.querySelector('[data-testid="worked-example-player"]')).toBeNull();
    expect(container.innerHTML).toBe("");
  });

  it("recovers from a chunk-load error when Retry is clicked", async () => {
    const spy = vi
      .spyOn(loader, "loadWorkedExample")
      .mockRejectedValueOnce(new Error("chunk failed"))
      .mockResolvedValueOnce({
        lessonCode: "g1-wn-l4",
        grade: 1,
        skillCode: "num-order-within-20",
        title: "Greatest & Smallest",
        conceptTitle: "Comparing Numbers",
        source: "mathengine",
        stem: "Which is greatest: 2, 5, 9?",
        conceptSummary: "Compare the numbers from smallest to greatest.",
        steps: [{ text: "2 < 5 < 9, so 9 is greatest." }],
        answer: "9",
      });
    const i18n = await makeI18n("en");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <WorkedExamplePlayer
            lessonCode="g1-wn-l4"
            locale="en"
            title="Comparing Numbers"
          />
        </I18nextProvider>
      );
    });
    await flush();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      resources.en.academy.workedExample.loadError
    );
    const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.common.common.retry)
    )!;
    await act(async () => {
      retryBtn.click();
    });
    await flush();

    expect(spy).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="worked-example-player"]')).not.toBeNull();
    expect(container.textContent).toContain("Which is greatest: 2, 5, 9?");
  });
});
