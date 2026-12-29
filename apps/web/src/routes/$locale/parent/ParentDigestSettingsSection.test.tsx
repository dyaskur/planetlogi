// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resources } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ParentDigestSettingsSection } from "./ParentDigestSettingsSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

async function flush() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function setReactInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function renderSection(
  childOverrides: Partial<{
    isSchoolManaged: boolean;
    schoolName: string;
    selfReportedSchoolName: string;
    grade: number;
  }> = {},
  lng = "en"
) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    lng,
    fallbackLng: "en",
    resources,
    interpolation: { escapeValue: false },
  });

  useAuthStore.getState().setUser({
    id: "parent-1",
    role: "PARENT",
    displayName: "Budi",
    preferredLocale: "en",
    timezone: "Asia/Jakarta",
  });

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  const child = {
    studentId: "child-1",
    firstName: "Raka",
    grade: 3,
    schoolName: "SD Bintang",
    selfReportedSchoolName: "SD Bintang",
    isSchoolManaged: false,
    nextPromotionDate: "1 Jul 2027",
    birthday: "2018-04-12",
    gender: "MALE",
    avatarItemId: "astro_fox",
    ...childOverrides,
  };

  await act(async () => {
    root?.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={qc}>
          <ParentDigestSettingsSection child={child} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  await flush();
  return container;
}

describe("ParentDigestSettingsSection", () => {
  beforeEach(() => {
    vi.spyOn(apiClient, "getDigestPreferences").mockResolvedValue({
      enabled: false,
      channel: "email",
      locale: "en",
      dayOfWeek: 0,
      hourLocal: 9,
      timezone: "Asia/Jakarta",
    });
    vi.spyOn(apiClient, "getProfileBundle").mockResolvedValue({
      parent: { name: "Budi", maskedEmail: "b***@local", maskedPhone: "***" },
      child: {
        studentId: "child-1",
        firstName: "Raka",
        grade: 3,
        schoolName: "SD Bintang",
        nextPromotionDate: "1 Jul 2027",
        birthday: "2018-04-12",
        gender: "MALE",
        avatarItemId: "astro_fox",
      },
      settings: {
        otpEnabled: false,
        language: "en",
        dailyOrbitCurricula: [],
        starDuelCurricula: [],
        brainGalaxyDailyCapMin: 25,
        brainGalaxyWindowStart: "08:00",
        brainGalaxyWindowEnd: "20:00",
        subscriptionPlanName: "All-Access",
        subscriptionValidUntil: "Open Beta",
        billingEnabled: false,
      },
    });
  });

  it.each([
    ["en", "WhatsApp (coming soon)", "email provider credentials"],
    ["id", "WhatsApp (segera hadir)", "kredensial penyedia email"],
  ])("explains delivery availability in %s", async (locale, label, notice) => {
    const container = await renderSection({}, locale);
    const select = container.querySelector("#digest-channel") as HTMLSelectElement;
    expect(select.value).toBe("email");
    expect(select.options[1]?.disabled).toBe(true);
    expect(select.options[1]?.text).toBe(label);
    expect(container.textContent).toContain(notice);
  });

  it("saves weekly digest preferences with opt-in, channel, and locale", async () => {
    const updateSpy = vi.spyOn(apiClient, "updateDigestPreferences").mockResolvedValue({
      enabled: true,
      channel: "email",
      locale: "id",
      dayOfWeek: 0,
      hourLocal: 9,
      timezone: "Asia/Jakarta",
    });

    const container = await renderSection();
    const toggle = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const localeSelect = container.querySelector("#digest-locale") as HTMLSelectElement;
    const form = toggle.closest("form")!;

    await act(async () => {
      toggle.click();
      setReactInputValue(localeSelect, "id");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(updateSpy).toHaveBeenCalledWith({
      enabled: true,
      channel: "email",
      locale: "id",
    });
    expect(container.textContent).toContain("Weekly digest preferences saved!");
  });

  it("allows parent-managed school and grade updates", async () => {
    const updateSpy = vi.spyOn(apiClient, "updateChildSchoolGrade").mockResolvedValue({
      child: {
        studentId: "child-1",
        firstName: "Raka",
        schoolName: "SD Nusantara",
        selfReportedSchoolName: "SD Nusantara",
        grade: 4,
        nextPromotionDate: "1 Jul 2027",
        birthday: "2018-04-12",
        gender: "MALE",
        avatarItemId: "astro_fox",
      },
    });

    const container = await renderSection();
    const schoolInput = container.querySelector("#child-school-name") as HTMLInputElement;
    const gradeSelect = container.querySelector("#child-grade") as HTMLSelectElement;
    const form = schoolInput.closest("form")!;

    await act(async () => {
      setReactInputValue(schoolInput, "SD Nusantara");
      setReactInputValue(gradeSelect, "4");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(updateSpy).toHaveBeenCalledWith("child-1", {
      schoolName: "SD Nusantara",
      grade: 4,
      otpCode: undefined,
    });
    expect(container.textContent).toContain("School and grade updated!");
  });

  it("locks school and grade fields for school-managed rosters", async () => {
    const container = await renderSection({
      isSchoolManaged: true,
      schoolName: "SDN Resmi 01",
    });

    expect(container.textContent).toContain(
      "Managed by your child's school roster. Please contact your school administrator"
    );
    const schoolInput = container.querySelector("#child-school-name") as HTMLInputElement;
    const gradeSelect = container.querySelector("#child-grade") as HTMLSelectElement;
    expect(schoolInput.disabled).toBe(true);
    expect(gradeSelect.disabled).toBe(true);
  });
});
