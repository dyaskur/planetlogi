// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { expect, it, vi } from "vitest";
import { WhatsNewPage } from "./WhatsNewPage";

vi.mock("./entries.json", () => {
  const label = { en: "Lesson", id: "Pelajaran" };
  return { default: [{
    id: "lesson-update", date: "2026-12-24", kind: "release",
    items: [{
      title: label, summary: label, category: "content", route: "academy",
      helpLink: "help#brainGalaxyCap",
      media: { src: "lesson", alt: label, before: { src: "old", alt: label } },
    }],
  }] };
});

it("renders a manual release with a single date and selectable comparison", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "id", resources });
  const container = document.createElement("div");
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(async () => root.render(<I18nextProvider i18n={i18n}><WhatsNewPage locale="id" /></I18nextProvider>));
    expect(container.textContent).toContain("Rilis Besar");
    expect(container.querySelector("h2")?.textContent).toBe("24 Desember 2026");
    const slider = container.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(slider.value).toBe("50");
    expect(container.querySelector('img[src="/changelog/lesson-update/id-old.webp"]')).toBeTruthy();
    for (const [label, value] of [["Sebelum", "100"], ["Sesudah", "0"]]) {
      const button = Array.from(container.querySelectorAll("button")).find(el => el.textContent === label);
      await act(async () => button!.click());
      expect(slider.value).toBe(value);
    }
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("renders a localized optional helpLink for EN and ID", async () => {
  for (const locale of ["en", "id"] as const) {
    const i18n = createInstance();
    await i18n.init({ lng: locale, resources });
    const container = document.createElement("div");
    const root = createRoot(container);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    try {
      await act(async () => root.render(<I18nextProvider i18n={i18n}><WhatsNewPage locale={locale} /></I18nextProvider>));
      const link = container.querySelector<HTMLAnchorElement>('[data-testid="whats-new-help-link"]');
      expect(link).toBeTruthy();
      expect(link!.getAttribute("href")).toBe(`/${locale}/help#brainGalaxyCap`);
      expect(link!.textContent).toBe(resources[locale]["whats-new"].actions.helpLink);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  }
});
