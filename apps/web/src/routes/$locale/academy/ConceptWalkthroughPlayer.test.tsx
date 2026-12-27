// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeSpeechTurn } from "../../../components/speechTurn";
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
    expect(container.textContent).toContain("(2 + 3) unit = 25");
    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("1 unit = 25 ÷ 5 = 5");
    clickButton("Langkah Berikutnya");
    expect(container.textContent).toContain("3 × 5 = 15");
    act(() => root.unmount());
  });

  it.each([
    {
      locale: "en" as const,
      code: "g3-md-l1",
      tab: 1,
      equation: "14 ÷ 4 = 3 R 2",
      forbidden: "sisa",
      hasSvg: true,
    },
    {
      locale: "id" as const,
      code: "g3-md-l1",
      tab: 1,
      equation: "14 ÷ 4 = 3 sisa 2",
      forbidden: "3 R 2",
      hasSvg: true,
    },
    {
      locale: "en" as const,
      code: "g4-fm-l1",
      tab: 1,
      equation: "LCM(4, 6) = 12",
      forbidden: "KPK",
      hasSvg: true,
    },
    {
      locale: "id" as const,
      code: "g4-fm-l1",
      tab: 1,
      equation: "KPK(4, 6) = 12",
      forbidden: "LCM",
      hasSvg: true,
    },
    {
      locale: "en" as const,
      code: "g6-sm-l1",
      tab: 0,
      equation: "1 h = 60 km",
      forbidden: "jam",
      hasSvg: false,
    },
    {
      locale: "id" as const,
      code: "g6-sm-l1",
      tab: 0,
      equation: "1 jam = 60 km",
      forbidden: "1 h",
      hasSvg: false,
    },
  ])(
    "localizes walkthrough equations and SVG labels ($code · $locale)",
    async ({ code, tab, locale, equation, forbidden, hasSvg }) => {
      const root = await renderWalkthrough(code, locale);
      if (tab > 0) {
        const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        act(() => tabs[tab]!.click());
      }
      const equationEl = container.querySelector("span.font-mono");
      expect(equationEl?.textContent?.trim()).toBe(equation);
      expect(equationEl?.textContent).not.toContain(forbidden);
      const svg = container.querySelector('svg[role="img"]');
      if (hasSvg) {
        expect(svg).not.toBeNull();
        expect(svg!.getAttribute("aria-label")).toBe(equation);
      } else {
        expect(svg).toBeNull();
      }
      act(() => root.unmount());
    }
  );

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

  function stubSpeech() {
    const spoken: Array<{ text: string; onend: () => void; onerror: () => void }> = [];
    const cancel = vi.fn();
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(readonly text: string) {}
      }
    );
    vi.stubGlobal("speechSynthesis", { cancel, speak: (u: (typeof spoken)[number]) => spoken.push(u) });
    return { spoken, cancel };
  }

  it("ends Auto-Play when the learner mutes it", async () => {
    vi.useFakeTimers();
    const { spoken } = stubSpeech();
    const root = await renderWalkthrough("g1-wn-l1", "id");
    clickButton("Putar Otomatis");
    clickButton("Suara Aktif");
    expect(container.textContent).toContain("Putar Otomatis");

    // One press starts it again, now at reading speed.
    clickButton("Putar Otomatis");
    act(() => void vi.advanceTimersByTime(4000));
    expect(container.textContent).toContain("Langkah 1 dari 3");
    act(() => void vi.advanceTimersByTime(600));
    expect(container.textContent).toContain("Langkah 2 dari 3");
    expect(spoken).toHaveLength(1);
    act(() => root.unmount());
  });

  it("reads aloud with one press while muted", async () => {
    const { spoken } = stubSpeech();
    const root = await renderWalkthrough("g1-wn-l1", "id");
    clickButton("Suara Aktif");
    clickButton("Bacakan");
    expect(spoken).toHaveLength(1);
    expect(container.textContent).toContain("Suara Aktif");
    act(() => root.unmount());
  });

  it("gives time to read when the browser cannot speak, and says so", async () => {
    vi.useFakeTimers();
    const root = await renderWalkthrough("g1-wn-l1", "id");
    const status = container.querySelector("[role=status]")!;
    expect(status.textContent).toBe("");
    clickButton("Putar Otomatis");
    expect(status.textContent).toContain("tidak tersedia");
    act(() => void vi.advanceTimersByTime(4000));
    expect(container.textContent).toContain("Langkah 1 dari 3");
    act(() => void vi.advanceTimersByTime(600));
    expect(container.textContent).toContain("Langkah 2 dari 3");
    act(() => root.unmount());
  });

  it("gives time to read when a line fails", async () => {
    vi.useFakeTimers();
    const { spoken } = stubSpeech();
    const root = await renderWalkthrough("g1-wn-l1", "id");
    clickButton("Putar Otomatis");
    act(() => {
      spoken[0]!.onerror();
      vi.advanceTimersByTime(4000);
    });
    expect(container.textContent).toContain("Langkah 1 dari 3");
    act(() => root.unmount());
  });

  it("shares the voice with other readers on the page", async () => {
    vi.useFakeTimers();
    const { spoken, cancel } = stubSpeech();
    const root = await renderWalkthrough("g1-wn-l1", "id");
    // Moving between steps does not cut off someone else's speech.
    clickButton("Langkah Berikutnya");
    expect(cancel).not.toHaveBeenCalled();

    const stopQuestion = vi.fn();
    takeSpeechTurn(stopQuestion);
    clickButton("Putar Otomatis");
    expect(stopQuestion).toHaveBeenCalledTimes(1);

    act(() => takeSpeechTurn(stopQuestion));
    expect(cancel).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(20000));
    expect(spoken).toHaveLength(1);
    expect(container.textContent).toContain("Putar Otomatis");
    act(() => root.unmount());
  });

  it.each([
    { locale: "id" as const, read: "Bacakan", words: "25 dibagi 5 sama dengan 5 bintang" },
    { locale: "en" as const, read: "Read", words: "25 divided by 5 equals 5 stars" },
  ])("spells out math symbols ($locale)", async ({ locale, read, words }) => {
    const { spoken } = stubSpeech();
    const root = await renderWalkthrough("g5-rv-l1", locale);
    act(() => container.querySelectorAll<HTMLElement>('[role="tab"]')[1]!.click());
    clickButton(read);
    expect(spoken[0]!.text).toContain(words);
    act(() => root.unmount());
  });

  it("moves focus with the arrow keys", async () => {
    const root = await renderWalkthrough("g1-wn-l1", "id");
    const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    tabs[0]!.focus();
    act(() => void tabs[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
    act(() => root.unmount());
  });
});
