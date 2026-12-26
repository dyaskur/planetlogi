// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingTourModal, isOnboardingDismissed, markOnboardingDismissed } from "./OnboardingTourModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function makeI18n(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    ns: ["dashboard"],
    defaultNS: "dashboard",
    interpolation: { escapeValue: false },
  });
  return i18n;
}

describe("OnboardingTourModal", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    window.localStorage.clear();
  });

  afterEach(() => {
    container.remove();
  });

  it("advances through all 5 bilingual steps and closes on Finish", async () => {
    const i18n = await makeI18n("id");
    const onClose = vi.fn();
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <OnboardingTourModal open onClose={onClose} />
        </I18nextProvider>
      );
    });

    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).toContain("1 / 5");

    for (let i = 0; i < 4; i++) {
      const buttons = Array.from(container.querySelectorAll("button"));
      const nextBtn = buttons[buttons.length - 1]!;
      act(() => nextBtn.click());
    }
    expect(container.textContent).toContain("5 / 5");

    const buttons = Array.from(container.querySelectorAll("button"));
    const finishBtn = buttons[buttons.length - 1]!;
    act(() => finishBtn.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it("persists dismissal per account in localStorage", () => {
    expect(isOnboardingDismissed("stu-1")).toBe(false);
    markOnboardingDismissed("stu-1");
    expect(isOnboardingDismissed("stu-1")).toBe(true);
    expect(isOnboardingDismissed("stu-2")).toBe(false);
  });

  it("resets step on Escape and manages dialog focus open/close", async () => {
    const i18n = await makeI18n("en");
    const opener = document.createElement("button");
    opener.textContent = "Guided Tour";
    document.body.appendChild(opener);
    opener.focus();

    let open = true;
    const root = createRoot(container);
    const renderModal = () =>
      act(() => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <OnboardingTourModal
              open={open}
              onClose={() => {
                open = false;
                renderModal();
              }}
            />
          </I18nextProvider>
        );
      });

    renderModal();
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.contains(document.activeElement)).toBe(true);

    const buttons = Array.from(container.querySelectorAll("button"));
    act(() => buttons[buttons.length - 1]!.click());
    expect(container.textContent).toContain("2 / 5");

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);

    open = true;
    renderModal();
    expect(container.textContent).toContain("1 / 5");

    act(() => root.unmount());
    opener.remove();
  });
});
