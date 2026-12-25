// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConceptWalkthroughPlayer } from "./ConceptWalkthroughPlayer";
import { CONCEPT_WALKTHROUGHS } from "./conceptWalkthroughs";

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

describe("ConceptWalkthroughPlayer", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    container.remove();
  });

  async function renderWalkthrough(code: string, locale: "en" | "id") {
    const i18n = await makeI18n(locale);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ConceptWalkthroughPlayer
            walkthrough={CONCEPT_WALKTHROUGHS[code]!}
            locale={locale}
            title="Test Walkthrough"
          />
        </I18nextProvider>
      );
    });
    return root;
  }

  function clickButton(label: string) {
    const btn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(label)
    );
    if (!btn) throw new Error(`Button not found: ${label}`);
    act(() => {
      btn.click();
    });
  }

  it("steps through g1-wn-l1 in Indonesian without leaking answer on step 1", async () => {
    const root = await renderWalkthrough("g1-wn-l1", "id");
    expect(container.textContent).toContain("Langkah 1 dari 3");
    expect(container.textContent).toContain("5 + 4 = ?");
    expect(container.textContent).not.toContain("5 + 4 = 9");

    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("Langkah 2 dari 3");
    expect(container.textContent).toContain("Lompat maju 4 kali");

    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("Langkah 3 dari 3");
    expect(container.textContent).toContain("5 + 4 = 9");

    clickButton("Ulangi");
    expect(container.textContent).toContain("Langkah 1 dari 3");
    act(() => root.unmount());
  });

  it("renders g2-bm-l1 bar model walkthrough in English and jumps directly via step tab", async () => {
    const root = await renderWalkthrough("g2-bm-l1", "en");
    expect(container.textContent).toContain("Step 1 of 3");
    expect(container.textContent).toContain("Rina = 14");
    expect(container.textContent).not.toContain("14 + 6 = 20");

    const tabs = container.querySelectorAll('[role="tab"]');
    expect(tabs.length).toBe(3);
    act(() => {
      (tabs[2] as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain("14 + 6 = 20");
    act(() => root.unmount());
  });

  it("renders g5-rv-l1 ratio unit walkthrough cleanly in Indonesian", async () => {
    const root = await renderWalkthrough("g5-rv-l1", "id");
    expect(container.textContent).toContain("2 + 3 = 5 unit = 25");
    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("1 unit = 25 ÷ 5 = 5");
    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("3 × 5 = 15");
    act(() => root.unmount());
  });

  it("lets the learner set the clock, explains a wrong time and accepts the right one", async () => {
    const root = await renderWalkthrough("g2-tm-l1", "id");
    expect(container.textContent).toContain("09:00");
    clickButton("Maju 5 menit");
    expect(container.textContent).toContain("09:05");

    clickButton("Langkah Berikutnya");
    clickButton("Maju 5 menit");
    clickButton("Periksa hasilku");
    expect(container.textContent).toContain("Jammu menunjukkan 09:05, belum 09:10");
    clickButton("Maju 5 menit");
    clickButton("Periksa hasilku");
    expect(container.textContent).toContain("Benar! Jammu menunjukkan 09:10");
    expect(container.querySelector('[role="slider"]')).toBeNull();

    clickButton("Langkah Berikutnya");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("");
    for (let i = 0; i < 5; i++) clickButton("Maju 5 menit");
    expect(container.querySelector('[data-testid="elapsed"]')).not.toBeNull();
    clickButton("Periksa hasilku");
    expect(container.textContent).toContain("Benar! Jammu menunjukkan 09:35");

    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("09:10 → 09:35 = 25 menit");
    act(() => root.unmount());
  });

  it("builds 34 from tens and ones, then trades 10 ones for a ten", async () => {
    const root = await renderWalkthrough("g1-wn-l2", "id");
    expect(container.textContent).toContain("1 puluhan + 2 satuan = 12");
    clickButton("Langkah Berikutnya");
    for (let i = 0; i < 2; i++) clickButton("Tambah puluhan");
    for (let i = 0; i < 14; i++) clickButton("Tambah satuan");
    clickButton("Periksa hasilku");
    expect(container.textContent).toContain("Jumlahnya sudah 34! Sekarang ikat 10 satuan");
    clickButton("Ikat 10 satuan");
    clickButton("Periksa hasilku");
    expect(container.textContent).toContain("Benar! 3 puluhan dan 4 satuan menjadi 34");

    clickButton("Langkah Berikutnya");
    expect(container.querySelectorAll('[data-testid="ten"]').length).toBe(2);
    clickButton("Ikat 10 satuan");
    expect(container.querySelectorAll('[data-testid="ten"]').length).toBe(3);
    expect(container.querySelectorAll('[data-testid="one"]').length).toBe(4);
    expect(container.textContent).toContain("Benar! 3 puluhan dan 4 satuan menjadi 34");
    act(() => root.unmount());
  });

  it("checks the solar panel size before showing its area and perimeter", async () => {
    const root = await renderWalkthrough("g3-ap-l1", "en");
    expect(container.textContent).toContain("Area: 6 cm²");
    expect(container.textContent).toContain("Perimeter: 10 cm");
    clickButton("Next Step");
    clickButton("Check my work");
    expect(container.textContent).toContain("Your panel is 2 cm long and 2 cm wide");
    for (let i = 0; i < 4; i++) clickButton("Add length");
    for (let i = 0; i < 2; i++) clickButton("Add width");
    clickButton("Check my work");
    expect(container.textContent).toContain("Correct! Your panel is 6 cm long and 4 cm wide");
    expect(container.querySelectorAll('[data-testid="tile"]').length).toBe(24);
    clickButton("Next Step");
    expect(container.textContent).toContain("6 × 4 = 24 cm²");
    clickButton("Next Step");
    expect(container.textContent).toContain("6 + 4 + 6 + 4 = 20 cm");
    act(() => root.unmount());
  });

  it("turns the clock with arrow keys without changing the walkthrough step", async () => {
    const root = await renderWalkthrough("g2-tm-l1", "en");
    act(() => {
      container
        .querySelector('[role="slider"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(container.textContent).toContain("09:05");
    expect(container.textContent).toContain("Step 1 of 4");
    act(() => root.unmount());
  });

  it.each(["g2-tm-l1", "g3-ap-l1"])("keeps the page still while the learner drags in %s", async (code) => {
    const root = await renderWalkthrough(code, "en");
    // Browsers ignore touch-action on shapes inside an SVG, so the drawing itself must have it.
    const drawing = container.querySelector<SVGSVGElement>("svg[role=group]")!;
    expect(drawing.style.touchAction).toBe("none");
    act(() => root.unmount());
  });

  it("stops Auto-Play at a clock challenge so the learner can answer", async () => {
    vi.useFakeTimers();
    const root = await renderWalkthrough("g2-tm-l1", "en");
    clickButton("Sound On");
    clickButton("Auto-Play");
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(container.textContent).toContain("Step 2 of 4");
    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(container.textContent).toContain("Step 2 of 4");
    act(() => root.unmount());
  });

  it("narrates each step during Auto-Play and advances after speech finishes", async () => {
    vi.useFakeTimers();
    const spoken: Array<{ text: string; lang: string; onend: (() => void) | null }> = [];
    const cancel = vi.fn();
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class MockUtterance {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      }
    );
    vi.stubGlobal("speechSynthesis", {
      cancel,
      speak: (u: { text: string; lang: string; onend: (() => void) | null }) => {
        spoken.push(u);
      },
    });

    const root = await renderWalkthrough("g1-wn-l1", "id");
    clickButton("Putar Otomatis");
    expect(spoken.length).toBe(1);
    expect(spoken[0]!.lang).toBe("id-ID");
    expect(spoken[0]!.text).toContain("Mulai dari 5");

    // Still on Step 1 until speech finishes.
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(container.textContent).toContain("Langkah 1 dari 3");

    // After narration completes + brief pause, advances and speaks Step 2.
    act(() => {
      spoken[0]!.onend?.();
      vi.advanceTimersByTime(800);
    });
    expect(container.textContent).toContain("Langkah 2 dari 3");
    expect(spoken.length).toBe(2);
    expect(spoken[1]!.text).toContain("Lompat maju 4 kali");

    // Mute cancels active speech and stops speaking further.
    clickButton("Suara Aktif");
    expect(cancel).toHaveBeenCalled();
    expect(container.textContent).toContain("Senyap");

    act(() => root.unmount());
  });
});
