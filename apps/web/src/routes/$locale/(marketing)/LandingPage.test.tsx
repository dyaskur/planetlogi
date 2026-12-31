// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { describe, expect, it } from "vitest";
import { LandingPage } from "./LandingPage";
import { checkLandingDemoAnswer } from "./LandingView";
import { renderLandingStatic } from "./renderLandingStatic";

describe("Landing demo answer checking", () => {
  it("accepts equivalent forms of 1 kg", () => {
    for (const answer of ["1", " 1 ", "1.0", "1,0", "1.00", "4/4", "2/2", "1 kg", "1KG"]) {
      expect(checkLandingDemoAnswer(answer), `expected "${answer}" to be accepted`).toBe(true);
    }
  });

  it("rejects empty and incorrect answers", () => {
    for (const answer of ["", "   ", "0", "2", "99", "3/4", "1.5"]) {
      expect(checkLandingDemoAnswer(answer), `expected "${answer}" to be rejected`).toBe(false);
    }
  });
});

describe("Landing mission", () => {
  it.each(["en", "id"] as const)("keeps the answer to itself and asks for one when the box is empty (%s)", async (locale) => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const copy = resources[locale].marketing.landing;
    expect(copy.demoPlaceholder).not.toMatch(/\d/);
    for (const answer of copy.demoWrong.match(/[\d/.,]*\d/g) ?? []) expect(checkLandingDemoAnswer(answer)).toBe(false);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<LandingPage locale={locale} />));
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(copy.demoEmpty);
    expect(container.querySelector(`a[href="/${locale}/privacy"]`)).not.toBeNull();
    await act(async () => root.unmount());
    container.remove();
  });
});

describe("renderLandingStatic", () => {
  it.each([
    {
      locale: "en" as const,
      expectedH1: "Turn Elementary Math into a Daily Galaxy Adventure",
      expectedLabel: "Your answer",
      expectedGrades: ["Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6"],
      expectedSwitchCode: "ID",
      expectedOgLocale: "en_US",
    },
    {
      locale: "id" as const,
      expectedH1: "Ubah Matematika SD Jadi Petualangan Galaksi Harian",
      expectedLabel: "Jawabanmu",
      expectedGrades: ["Kelas 1", "Kelas 2", "Kelas 3", "Kelas 4", "Kelas 5", "Kelas 6"],
      expectedSwitchCode: "EN",
      expectedOgLocale: "id_ID",
    },
  ])(
    "renders accessible, localized static landing markup for $locale",
    ({
      locale,
      expectedH1,
      expectedLabel,
      expectedGrades,
      expectedSwitchCode,
      expectedOgLocale,
    }) => {
      const result = renderLandingStatic(locale);
      expect(result.ogLocale).toBe(expectedOgLocale);

      const container = document.createElement("div");
      container.innerHTML = result.html;

      const h1 = container.querySelector("h1");
      expect(h1?.textContent).toBe(expectedH1);

      expect(container.querySelector(`a[href="/${locale}/login"]`)).not.toBeNull();
      expect(container.querySelector(`a[href="/${locale}/register"]`)).not.toBeNull();
      expect(container.querySelector(`a[href="/${locale}/pricing"]`)).not.toBeNull();

      const nextLocale = locale === "en" ? "id" : "en";
      const switcher = container.querySelector(`a[href="/${nextLocale}/landing"]`);
      expect(switcher).not.toBeNull();
      expect(switcher?.textContent?.trim()).toBe(expectedSwitchCode);
      expect(switcher?.getAttribute("aria-label")?.startsWith(expectedSwitchCode)).toBe(true);

      const label = container.querySelector('label[for="landing-demo-answer"]');
      expect(label).not.toBeNull();
      expect(label?.textContent).toBe(expectedLabel);
      expect(label?.className).not.toContain("sr-only");

      const input = container.querySelector("#landing-demo-answer");
      expect(input?.getAttribute("aria-describedby")).toBe("landing-demo-stem");
      expect(input?.hasAttribute("disabled")).toBe(true);

      const liveRegion = container.querySelector('[role="status"]');
      expect(liveRegion?.getAttribute("aria-live")).toBe("polite");
      expect(liveRegion?.getAttribute("aria-atomic")).toBe("true");

      for (const grade of expectedGrades) {
        expect(container.textContent).toContain(grade);
      }
      for (const shortCode of ["G1", "G2", "G3", "G4", "G5", "G6"]) {
        expect(container.textContent).not.toMatch(new RegExp(`\\b${shortCode}\\b`));
      }

      const faqHeadings = container.querySelectorAll('section[aria-labelledby="landing-faq-heading"] h3');
      expect(faqHeadings).toHaveLength(2);

      expect(container.querySelectorAll("a button, button a, a a, button button")).toHaveLength(0);
    }
  );

  it("points landing registration links to the configured parent origin when provided", () => {
    const result = renderLandingStatic("id", {
      registerHref: "https://parent.planetlogi.yaskur.net/id/register",
    });
    const container = document.createElement("div");
    container.innerHTML = result.html;
    const links = container.querySelectorAll(
      'a[href="https://parent.planetlogi.yaskur.net/id/register"]'
    );
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('a[href="/id/register"]')).toBeNull();
  });
});
