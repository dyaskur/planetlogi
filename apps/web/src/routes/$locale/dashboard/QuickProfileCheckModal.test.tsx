// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Principal } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import {
  QuickProfileCheckModal,
  isQuickCheckDismissed,
  markQuickCheckDismissed,
} from "./QuickProfileCheckModal";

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

const baseStudent: Principal = {
  id: "stu-1",
  role: "STUDENT",
  displayName: "Raka",
  grade: 2,
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
  schoolName: "SD Harapan",
  schoolManaged: false,
  activeCurricula: ["SINGAPORE_MOE"],
  profileCheckedAt: null,
};

describe("QuickProfileCheckModal", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    window.localStorage.clear();
    useAuthStore.setState({ sessionExpired: false });
  });

  afterEach(() => {
    useAuthStore.setState({ sessionExpired: false });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders editable school/grade for independent students and confirms profile", async () => {
    const i18n = await makeI18n("en");
    const onDismiss = vi.fn();
    const onConfirmed = vi.fn();
    const spy = vi.spyOn(apiClient, "confirmProfileCheck").mockResolvedValue({
      studentId: "stu-1",
      schoolName: "SD Harapan",
      schoolManaged: false,
      grade: 2,
      preferredLocale: "id",
      activeCurricula: ["SINGAPORE_MOE", "KURIKULUM_MERDEKA"],
      profileCheckedAt: "2026-12-29T10:00:00Z",
      onboardingCompletedAt: "2026-12-29T10:00:00Z",
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuickProfileCheckModal
            open
            locale="en"
            user={baseStudent}
            onDismiss={onDismiss}
            onConfirmed={onConfirmed}
          />
        </I18nextProvider>
      );
    });

    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector('input[type="text"]')).not.toBeNull();
    expect(container.querySelector("select")).not.toBeNull();

    // Switch locale to Indonesian and add Kurikulum Merdeka.
    const buttons = Array.from(container.querySelectorAll("button"));
    const idBtn = buttons.find((b) => b.textContent?.includes("Bahasa Indonesia"));
    const kmBtn = buttons.find((b) => b.textContent?.includes("Kurikulum Merdeka"));
    await act(async () => {
      idBtn?.click();
      kmBtn?.click();
    });

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Save & Go to Dashboard")
    );
    await act(async () => {
      saveBtn?.click();
    });

    await vi.waitFor(() => {
      expect(spy).toHaveBeenCalledWith({
        grade: 2,
        schoolName: "SD Harapan",
        preferredLocale: "id",
        activeCurricula: ["SINGAPORE_MOE", "KURIKULUM_MERDEKA"],
        completeOnboarding: true,
      });
      expect(onConfirmed).toHaveBeenCalledTimes(1);
    });
    act(() => root.unmount());
  });

  it("does not ask students of a school about school and grade", async () => {
    const i18n = await makeI18n("id");
    const schoolStudent: Principal = {
      ...baseStudent,
      schoolManaged: true,
      schoolName: "SDN Bintang Galaksi 01",
      grade: 4,
      preferredLocale: "id",
    };

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuickProfileCheckModal
            open
            locale="id"
            user={schoolStudent}
            onDismiss={vi.fn()}
            onConfirmed={vi.fn()}
          />
        </I18nextProvider>
      );
    });

    expect(container.textContent).not.toContain("SDN Bintang Galaksi 01");
    expect(container.textContent).not.toContain("Kelas 4");
    // Language and curricula are still theirs to choose, and the current choice is marked.
    const curriculum = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Singapore MOE")
    );
    expect(curriculum?.textContent).toContain("Sudah diatur untukmu");
    expect(curriculum?.textContent).toContain("model batang");
    expect(container.querySelector('input[type="text"]')).toBeNull();
    expect(container.querySelector("select")).toBeNull();
    act(() => root.unmount());
  });

  it("dismisses cleanly via button or Escape and persists dismissal per account", async () => {
    const i18n = await makeI18n("en");
    const onDismiss = vi.fn();
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuickProfileCheckModal
            open
            locale="en"
            user={baseStudent}
            onDismiss={onDismiss}
            onConfirmed={vi.fn()}
          />
        </I18nextProvider>
      );
    });

    const laterBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Do this later")
    );
    await act(async () => {
      laterBtn?.click();
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onDismiss).toHaveBeenCalledTimes(2);

    expect(isQuickCheckDismissed("stu-1")).toBe(false);
    markQuickCheckDismissed("stu-1");
    expect(isQuickCheckDismissed("stu-1")).toBe(true);
    expect(isQuickCheckDismissed("stu-2")).toBe(false);

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 15 * 24 * 60 * 60 * 1000);
    expect(isQuickCheckDismissed("stu-1")).toBe(false);
    act(() => root.unmount());
  });

  it("supports the optional 3-step visual orientation after confirming", async () => {
    const i18n = await makeI18n("en");
    const onConfirmed = vi.fn();
    vi.spyOn(apiClient, "confirmProfileCheck").mockResolvedValue({
      studentId: "stu-1",
      schoolName: "SD Harapan",
      schoolManaged: false,
      grade: 2,
      preferredLocale: "en",
      activeCurricula: ["SINGAPORE_MOE"],
      profileCheckedAt: "2026-12-29T10:00:00Z",
      onboardingCompletedAt: null,
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuickProfileCheckModal
            open
            locale="en"
            user={baseStudent}
            onDismiss={vi.fn()}
            onConfirmed={onConfirmed}
          />
        </I18nextProvider>
      );
    });

    const tourBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Save & Take 3-Step Tour")
    );
    await act(async () => {
      tourBtn?.click();
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain("1 / 3");
      expect(container.textContent).toContain("Daily Orbit Mission");
    });

    const nextBtn = () =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Next");
    await act(async () => {
      nextBtn()?.click();
    });
    expect(container.textContent).toContain("2 / 3");
    expect(container.textContent).toContain("4 Built-In Math Tools");

    await act(async () => {
      nextBtn()?.click();
    });
    expect(container.textContent).toContain("3 / 3");
    expect(container.textContent).toContain("25 min/day");

    const doneBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Start Exploring")
    );
    await act(async () => {
      doneBtn?.click();
    });

    await vi.waitFor(() => {
      expect(onConfirmed).toHaveBeenCalledTimes(1);
    });
    act(() => root.unmount());
  });
});
