// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HandsOnExploration } from "./HandsOnExploration";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function makeI18n(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    ns: ["academy"],
    defaultNS: "academy",
    interpolation: { escapeValue: false },
  });
  return i18n;
}

describe("HandsOnExploration", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderExploration({
    skillCode,
    lessonCode = "g1-n10-l1",
    locale = "en",
    onSkip,
  }: {
    skillCode: string | null | undefined;
    lessonCode?: string;
    locale?: "en" | "id";
    onSkip?: () => void;
  }) {
    const i18n = await makeI18n(locale);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <HandsOnExploration
            skillCode={skillCode}
            lessonCode={lessonCode}
            locale={locale}
            onSkip={onSkip}
          />
        </I18nextProvider>,
      );
    });
  }

  function click(target: HTMLElement) {
    act(() => {
      target.click();
    });
  }

  function keyDown(target: HTMLElement, key: string) {
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
  }

  function buttons() {
    return [...container.querySelectorAll<HTMLElement>("button,[role=button]")];
  }

  function findButtonByText(text: string) {
    const match = buttons().find((button) => button.textContent?.trim() === text);
    if (!match) throw new Error(`Button not found: ${text}`);
    return match;
  }

  function star(number: number) {
    const match = container.querySelector<HTMLElement>(`[data-object-id="${number}"]`);
    if (!match) throw new Error(`Star not found: ${number}`);
    return match;
  }

  function group(prefix: string) {
    const match = container.querySelector<HTMLElement>(`[aria-label^="${prefix}"]`);
    if (!match) throw new Error(`Group not found: ${prefix}`);
    return match;
  }

  function statusText() {
    return container.querySelector('[role="status"]')?.textContent ?? "";
  }

  function graphColumnLabels() {
    return [...container.querySelectorAll<HTMLElement>('[role="img"]')].map((column) =>
      column.getAttribute("aria-label"),
    );
  }

  it("makes 3 + 2 = 5 agree between counting objects and the number line", async () => {
    await renderExploration({ skillCode: "num-count-objects-10", lessonCode: "g1-n10-l1" });
    expect(container.textContent).toContain("Hands-On Exploration");
    expect(container.querySelectorAll("[data-object-id]")).toHaveLength(5);

    for (const number of [1, 2, 3]) click(star(number));
    click(star(4));
    click(star(4));
    click(star(5));
    click(star(5));

    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 3 of 3");
    expect(group("Gold Pod:").getAttribute("aria-label")).toBe("Gold Pod: 2 of 2");
    expect(group("Star Rock Tray").querySelectorAll("[data-object-id]")).toHaveLength(0);
    expect(statusText()).toContain("3 + 2 = 5");
    expect(statusText()).toContain("5 star rocks");

    await renderExploration({ skillCode: "num-add-within-20", lessonCode: "g1-wn-l1" });
    const slider = container.querySelector<HTMLElement>('[role="slider"]')!;
    expect(slider.getAttribute("aria-valuenow")).toBe("3");

    click(findButtonByText("Hop forward 1"));
    expect(slider.getAttribute("aria-valuenow")).toBe("4");
    click(findButtonByText("Hop forward 1"));

    expect(slider.getAttribute("aria-valuenow")).toBe("5");
    expect(statusText()).toContain("3 + 2 = 5");
    expect(
      container.querySelector('[role="img"]')?.getAttribute("aria-label"),
    ).toBe("Matching objects: 3 blue stars and 2 gold stars, 5 stars in all.");
  });

  it.each(["en", "id"] as const)("does not name the answer before the child lands on it (%s)", async (locale) => {
    await renderExploration({ skillCode: "num-add-within-20", locale });
    const line = () => container.querySelector('[role="slider"]')!;
    const status = () => container.querySelector('[role="status"]')!.textContent ?? "";
    const press = (key: string) =>
      act(async () => { line().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
    const boldTicks = () => [...container.querySelectorAll('svg text[fill="#047857"]')].map((n) => n.textContent);

    for (const key of ["ArrowLeft", "ArrowRight", "ArrowRight"]) {
      expect(status()).not.toContain("5");
      expect(line().getAttribute("aria-label")).not.toContain("5");
      expect(boldTicks()).toEqual([]);
      await press(key);
    }
    await press("ArrowRight");
    expect(status()).toContain("3 + 2 = 5");
    expect(boldTicks()).toEqual(["5"]);
    await press("ArrowRight"); // past it, at 6
    expect(status()).not.toContain("5");

    await renderExploration({ skillCode: "num-count-objects-10", locale });
    expect(container.textContent).not.toContain("5");
    expect(container.querySelector('[role="group"]')?.getAttribute("aria-label")).not.toContain("5");
  });

  it("restores the initial state with Reset and Replay", async () => {
    await renderExploration({ skillCode: "num-count-objects-10", lessonCode: "g1-n10-l1" });
    click(star(1));
    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 1 of 3");

    click(findButtonByText("Reset"));
    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 0 of 3");
    expect(group("Star Rock Tray").querySelectorAll("[data-object-id]")).toHaveLength(5);

    click(star(1));
    click(findButtonByText("Replay"));
    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 0 of 3");
    expect(document.activeElement?.getAttribute("data-object-id")).toBe("1");

    await renderExploration({ skillCode: "num-add-within-20", lessonCode: "g1-wn-l1" });
    click(findButtonByText("Hop forward 1"));
    click(findButtonByText("Hop forward 1"));
    expect(container.querySelector<HTMLElement>('[role="slider"]')!.getAttribute("aria-valuenow")).toBe("5");
    click(findButtonByText("Reset"));
    const resetSlider = container.querySelector<HTMLElement>('[role="slider"]')!;
    expect(resetSlider.getAttribute("aria-valuenow")).toBe("3");
    expect(resetSlider.getAttribute("aria-valuetext")).toBe("Position 3");
  });

  it("handles boundary zero and tied picture-graph values", async () => {
    await renderExploration({ skillCode: "data-pictograph-read", lessonCode: "g1-tg-l1" });
    expect(graphColumnLabels()).toEqual([
      "Blue stars column with 4 stars",
      "Gold stars column with 2 stars",
    ]);

    click(findButtonByText("Blue stars has more"));
    expect(statusText()).toContain("Blue stars has 4 and Gold stars has 2");

    click(container.querySelector<HTMLElement>('[aria-label="Picture graph 2 of 3"]')!);
    expect(graphColumnLabels()).toEqual([
      "Blue stars column with 0 stars",
      "Gold stars column with 3 stars",
    ]);
    expect(container.textContent).toContain("Stars: 0");
    expect(container.textContent).toContain("No stars");
    expect(statusText()).toBe("");

    click(findButtonByText("Gold stars has more"));
    expect(statusText()).toContain("Gold stars has 3 and Blue stars has 0");

    click(container.querySelector<HTMLElement>('[aria-label="Picture graph 3 of 3"]')!);
    expect(graphColumnLabels()).toEqual([
      "Blue stars column with 3 stars",
      "Gold stars column with 3 stars",
    ]);
    click(findButtonByText("They are tied"));
    expect(statusText()).toContain("Both columns have 3 stars");
  });

  it("renders nothing and lets the existing explanation fall through when config is missing", async () => {
    await renderExploration({ skillCode: "num-order-within-20", lessonCode: "g1-wn-l1" });
    expect(container.childElementCount).toBe(0);
    expect(container.textContent).toBe("");

    await renderExploration({ skillCode: undefined, lessonCode: "g1-wn-l1" });
    expect(container.childElementCount).toBe(0);

    const i18n = await makeI18n("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <HandsOnExploration
            skillCode="unknown-skill"
            lessonCode="g1-wn-l1"
            locale="en"
          />
          <p data-testid="existing-explanation">Existing explanation</p>
        </I18nextProvider>,
      );
    });
    expect(container.querySelector("[data-exploration-kind]")).toBeNull();
    expect(container.querySelector('[data-testid="existing-explanation"]')?.textContent).toBe(
      "Existing explanation",
    );
  });

  it("supports keyboard operation and announces equivalent quantities", async () => {
    await renderExploration({ skillCode: "num-count-objects-10", lessonCode: "g1-n10-l1" });
    const firstStar = star(1);
    expect(firstStar.tabIndex).toBe(0);
    expect(firstStar.getAttribute("aria-label")).toContain("Star rock 1 in the tray");
    firstStar.focus();
    keyDown(firstStar, "Enter");
    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 1 of 3");
    expect(star(1).getAttribute("aria-label")).toContain("Blue Pod star rocks: 1");

    const movedStar = star(1);
    movedStar.focus();
    keyDown(movedStar, " ");
    expect(group("Gold Pod:").getAttribute("aria-label")).toBe("Gold Pod: 1 of 2");
    expect(star(1).getAttribute("aria-label")).toContain("Gold Pod star rocks: 1");

    await renderExploration({ skillCode: "num-add-within-20", lessonCode: "g1-wn-l1" });
    const slider = container.querySelector<HTMLElement>('[role="slider"]')!;
    expect(slider.tabIndex).toBe(0);
    expect(slider.getAttribute("aria-label")).toContain("The marker is at 3");
    expect(slider.getAttribute("aria-label")).toContain("Start at 3");
    expect(slider.getAttribute("aria-label")).toContain("hop forward 2 times");
    expect(slider.getAttribute("aria-valuetext")).toBe("Position 3");
    slider.focus();
    keyDown(slider, "Enter");
    expect(slider.getAttribute("aria-valuenow")).toBe("4");
    expect(slider.getAttribute("aria-label")).toContain("The marker is at 4");
    expect(slider.getAttribute("aria-valuetext")).toBe("Position 4");
    keyDown(slider, " ");
    expect(slider.getAttribute("aria-valuenow")).toBe("5");
    expect(slider.getAttribute("aria-label")).toContain("The marker is at 5");
    keyDown(slider, "ArrowLeft");
    expect(slider.getAttribute("aria-valuenow")).toBe("4");

    await renderExploration({ skillCode: "data-pictograph-read", lessonCode: "g1-tg-l1" });
    expect(graphColumnLabels()).toEqual([
      "Blue stars column with 4 stars",
      "Gold stars column with 2 stars",
    ]);
    expect(
      buttons().some((button) =>
        button.getAttribute("aria-label")?.startsWith("Blue stars has more: 4 blue stars"),
      ),
    ).toBe(true);
  });

  it("resets local state when the lesson changes", async () => {
    await renderExploration({
      skillCode: "num-count-objects-10",
      lessonCode: "g1-n10-l1",
    });
    click(star(1));
    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 1 of 3");

    await renderExploration({
      skillCode: "num-count-objects-10",
      lessonCode: "g1-n10-l2",
    });
    expect(group("Blue Pod:").getAttribute("aria-label")).toBe("Blue Pod: 0 of 3");
    expect(group("Star Rock Tray").querySelectorAll("[data-object-id]")).toHaveLength(5);

    click(star(1));
    await renderExploration({
      skillCode: "num-add-within-20",
      lessonCode: "g1-wn-l1",
    });
    expect(container.querySelector<HTMLElement>('[role="slider"]')!.getAttribute("aria-valuenow")).toBe(
      "3",
    );
  });

  it("does not trigger API calls, calls onSkip, and has no scroll reward", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const onSkip = vi.fn();
    await renderExploration({
      skillCode: "num-count-objects-10",
      lessonCode: "g1-n10-l1",
      onSkip,
    });

    click(star(1));
    click(findButtonByText("Replay"));
    click(findButtonByText("Skip to Do & Learn"));

    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Star Scrolls");
    expect(container.querySelector('[role="status"]')?.textContent).not.toMatch(/scroll earned/i);
  });

  it("renders Indonesian labels for the exploration controls", async () => {
    await renderExploration({
      skillCode: "num-add-within-20",
      lessonCode: "g1-wn-l1",
      locale: "id",
    });
    expect(container.textContent).toContain("Lompat di Garis Bilangan");
    expect(container.textContent).toContain("Lewati ke Latihan Terbimbing");
    expect(container.querySelector<HTMLElement>('[role="slider"]')!.getAttribute("aria-valuetext")).toBe(
      "Posisi 3",
    );
    expect(findButtonByText("Maju 1")).toBeDefined();
    expect(container.textContent).not.toContain("Skip to Do & Learn");
  });
});
