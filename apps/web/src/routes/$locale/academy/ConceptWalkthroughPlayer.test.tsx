// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
});
