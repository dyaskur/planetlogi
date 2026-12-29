// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { ApiError, type AdminSchoolSummary } from "@planetlogi/api-client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n/init";
import { adminAppEn, adminAppId } from "../../i18n/adminAppI18n";
import { AdminSchoolsOnboarding } from "./AdminSchoolsOnboarding";

const mocks = vi.hoisted(() => ({
  getAdminSchools: vi.fn(),
  createAdminSchool: vi.fn(),
  addAdminSchoolMember: vi.fn(),
  revokeAdminSchoolMember: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  gen: 1,
  scope: "admin-1",
  sessionExpired: false,
}));

vi.mock("../../auth/authStore", () => ({
  apiClient: mocks,
  currentSessionGeneration: () => authState.gen,
  isSessionCurrent: (expectedGen: number, expectedScope: string) =>
    expectedGen === authState.gen &&
    !authState.sessionExpired &&
    authState.scope === expectedScope,
  isSchoolAdminSessionCurrent: (expectedGen: number, expectedScope: string) =>
    expectedGen === authState.gen &&
    !authState.sessionExpired &&
    authState.scope === expectedScope,
  useAccountScope: () => authState.scope,
  useAuthStore: (selector: (s: { sessionExpired: boolean }) => unknown) =>
    selector({ sessionExpired: authState.sessionExpired }),
}));

const initialSchool: AdminSchoolSummary = {
  id: "sch-1",
  name: "SDN Bintang Galaksi 01",
  countryCode: "ID",
  timezone: "Asia/Jakarta",
  rolloverMonth: 7,
  rolloverDay: 1,
  licenseSeats: 150,
  classroomCount: 3,
  studentCount: 72,
  staffCount: 1,
  staff: [
    {
      userId: "usr-1",
      email: "teacher@galaksi.sch.id",
      displayName: "Ibu Sari",
      role: "TEACHER",
      createdAt: "2026-12-01T00:00:00Z",
    },
  ],
  createdAt: "2026-12-01T00:00:00Z",
};

describe("AdminSchoolsOnboarding", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.getAdminSchools.mockReset();
    mocks.createAdminSchool.mockReset();
    mocks.addAdminSchoolMember.mockReset();
    mocks.revokeAdminSchoolMember.mockReset();
    authState.gen = 1;
    authState.scope = "admin-1";
    authState.sessionExpired = false;
    onlineManager.setOnline(true);
    mocks.getAdminSchools.mockResolvedValue({ schools: [initialSchool] });
    await i18n.changeLanguage("en");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function render() {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider
            client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
          >
            <AdminSchoolsOnboarding />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
  }

  function setInputValue(el: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function submitFormContaining(text: string) {
    const btn = [...container.querySelectorAll<HTMLButtonElement>("button[type='submit']")].find((b) =>
      b.textContent?.includes(text)
    );
    expect(btn, `submit button ${text}`).toBeTruthy();
    await act(async () => {
      btn!.click();
    });
    await flush();
  }

  it("renders schools with counts and staff list", async () => {
    await render();
    expect(container.textContent).toContain("SDN Bintang Galaksi 01");
    expect(container.textContent).toContain("Classrooms: 3");
    expect(container.textContent).toContain("Students: 72");
    expect(container.textContent).toContain("Ibu Sari");
    expect(container.textContent).toContain("teacher@galaksi.sch.id");
  });

  it("shows conflict message when creating a duplicate school name", async () => {
    mocks.createAdminSchool.mockRejectedValue(
      new ApiError(409, "school conflict", "duplicate school name")
    );
    await render();

    const nameInput = container.querySelector<HTMLInputElement>(
      "input[placeholder*='SDN']"
    );
    expect(nameInput).toBeTruthy();
    await act(async () => setInputValue(nameInput!, "SDN Bintang Galaksi 01"));
    await submitFormContaining("Create School");

    expect(container.textContent).toContain("A school with that name already exists.");
  });

  it("opens one-time credential dialog when a new staff account is created", async () => {
    mocks.addAdminSchoolMember.mockResolvedValue({
      schoolId: "sch-1",
      userId: "usr-new",
      email: "principal@galaksi.sch.id",
      displayName: "Pak Budi",
      role: "SCHOOL_ADMIN",
      createdNew: true,
      tempPassword: "pl-TestTempPassword99",
      createdAt: "2026-12-29T00:00:00Z",
    });
    await render();

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']");
    expect(emailInput).toBeTruthy();
    await act(async () => setInputValue(emailInput!, "principal@galaksi.sch.id"));
    await submitFormContaining("Add Staff Member");

    const dialog = container.querySelector("[role='dialog']");
    expect(dialog).toBeTruthy();
    expect(dialog!.textContent).toContain("One-Time Staff Credentials");
    expect(dialog!.textContent).toContain("pl-TestTempPassword99");

    // Closing the dialog clears the temporary password from the DOM
    const doneBtn = [...dialog!.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Done")
    );
    await act(async () => doneBtn!.click());
    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.textContent).not.toContain("pl-TestTempPassword99");
  });

  it("revokes an existing staff member", async () => {
    mocks.revokeAdminSchoolMember.mockResolvedValue(undefined);
    await render();

    const revokeBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Revoke")
    );
    expect(revokeBtn).toBeTruthy();
    await act(async () => revokeBtn!.click());
    await flush();

    expect(mocks.revokeAdminSchoolMember).toHaveBeenCalledWith("sch-1", "usr-1");
    expect(container.textContent).toContain("Staff membership revoked.");
  });

  it("clears the one-time credential dialog on session expiry and account switch", async () => {
    mocks.addAdminSchoolMember.mockResolvedValue({
      schoolId: "sch-1",
      userId: "usr-new",
      email: "principal@galaksi.sch.id",
      displayName: "Pak Budi",
      role: "SCHOOL_ADMIN",
      createdNew: true,
      tempPassword: "pl-ExpirePassword42",
      createdAt: "2026-12-29T00:00:00Z",
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderWithClient = async () => {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={qc}>
              <AdminSchoolsOnboarding />
            </QueryClientProvider>
          </I18nextProvider>
        );
      });
      await flush();
    };
    await renderWithClient();

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']");
    await act(async () => setInputValue(emailInput!, "principal@galaksi.sch.id"));
    await submitFormContaining("Add Staff Member");
    expect(container.textContent).toContain("pl-ExpirePassword42");

    authState.sessionExpired = true;
    await renderWithClient();
    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.textContent).not.toContain("pl-ExpirePassword42");

    // Re-open and confirm an account switch clears the credential dialog too.
    authState.sessionExpired = false;
    await renderWithClient();
    const emailInput2 = container.querySelector<HTMLInputElement>("input[type='email']");
    await act(async () => setInputValue(emailInput2!, "principal@galaksi.sch.id"));
    await submitFormContaining("Add Staff Member");
    expect(container.textContent).toContain("pl-ExpirePassword42");

    authState.scope = "admin-2";
    await renderWithClient();
    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.textContent).not.toContain("pl-ExpirePassword42");
  });

  it("renders Indonesian copy without missing keys", async () => {
    await i18n.changeLanguage("id");
    await render();
    expect(container.textContent).toContain("Onboarding Sekolah B2B");
    expect(container.textContent).toContain("SDN Bintang Galaksi 01");
    expect(container.textContent).toContain("Cabut Akses");
  });

  it("never stores tempPassword in MutationCache during display or after unmount", async () => {
    mocks.addAdminSchoolMember.mockResolvedValue({
      schoolId: "sch-1",
      userId: "usr-new",
      email: "principal@galaksi.sch.id",
      displayName: "Pak Budi",
      role: "SCHOOL_ADMIN",
      createdNew: true,
      tempPassword: "pl-NeverInCache77",
      createdAt: "2026-12-29T00:00:00Z",
    });
    const qc = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { networkMode: "always", gcTime: 0, retry: false },
      },
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={qc}>
            <AdminSchoolsOnboarding />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']");
    await act(async () => setInputValue(emailInput!, "principal@galaksi.sch.id"));
    await submitFormContaining("Add Staff Member");

    expect(container.textContent).toContain("pl-NeverInCache77");
    const serialized = JSON.stringify(qc.getMutationCache().getAll().map((m) => m.state));
    expect(serialized).not.toContain("pl-NeverInCache77");
    expect(serialized).not.toContain("principal@galaksi.sch.id");
    expect(serialized).not.toContain("Pak Budi");

    await act(async () => root.unmount());
    expect(qc.getMutationCache().getAll()).toHaveLength(0);
    root = createRoot(container);
  });

  it("ignores late createAdminSchool responses after session expiry so cleared queries stay empty", async () => {
    let resolveCreate!: (value: AdminSchoolSummary) => void;
    mocks.createAdminSchool.mockReturnValueOnce(
      new Promise<AdminSchoolSummary>((resolve) => {
        resolveCreate = resolve;
      })
    );
    const qc = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { networkMode: "always", gcTime: 0, retry: false },
      },
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={qc}>
            <AdminSchoolsOnboarding />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();

    const nameInput = container.querySelector<HTMLInputElement>("input[placeholder*='SDN']")!;
    await act(async () => setInputValue(nameInput, "SDN Terlambat"));
    await submitFormContaining("Create School");

    authState.sessionExpired = true;
    authState.gen += 1;
    await act(async () => root.unmount());
    qc.removeQueries();
    await act(async () => {
      resolveCreate({
        ...initialSchool,
        id: "sch-late",
        name: "SDN Terlambat",
      });
    });
    await flush();

    expect(qc.getQueryData(["admin-schools", "admin-1"])).toBeUndefined();
    root = createRoot(container);
  });

  it("prevents an offline-paused mutation from running after an account switch", async () => {
    const qc = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { networkMode: "online", gcTime: Infinity, retry: false },
      },
    });
    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={qc}>
              <AdminSchoolsOnboarding />
            </QueryClientProvider>
          </I18nextProvider>
        );
      });
      await flush();

      onlineManager.setOnline(false);
      const nameInput = container.querySelector<HTMLInputElement>("input[placeholder*='SDN']")!;
      await act(async () => setInputValue(nameInput, "SDN Offline"));
      await submitFormContaining("Create School");
      expect(mocks.createAdminSchool).not.toHaveBeenCalled();

      authState.scope = "admin-2";
      authState.gen += 1;
      await act(async () => {
        onlineManager.setOnline(true);
      });
      await flush();

      expect(mocks.createAdminSchool).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("localizes backend validation errors for school creation and staff onboarding in EN and ID", async () => {
    mocks.createAdminSchool.mockRejectedValue(
      new ApiError(400, "invalid input", 'timezone "Mars/Olympus" is not a valid IANA timezone')
    );
    await i18n.changeLanguage("en");
    await render();
    let nameInput = container.querySelector<HTMLInputElement>("input[placeholder*='SDN']")!;
    await act(async () => setInputValue(nameInput, "SDN Mars"));
    await submitFormContaining("Create School");
    expect(container.textContent).toContain(adminAppEn.schoolErrors.invalidTimezone);
    expect(container.textContent).not.toContain("Mars/Olympus");

    await i18n.changeLanguage("id");
    await render();
    nameInput = container.querySelector<HTMLInputElement>("input[placeholder*='SDN']")!;
    await act(async () => setInputValue(nameInput, "SDN Mars ID"));
    await submitFormContaining("Buat Sekolah");
    expect(container.textContent).toContain(adminAppId.schoolErrors.invalidTimezone);
    expect(container.textContent).not.toContain("Mars/Olympus");
    expect(container.textContent).not.toContain("IANA timezone");

    mocks.addAdminSchoolMember.mockRejectedValue(
      new ApiError(
        400,
        "invalid input",
        "displayName must be between 2 and 100 characters for a new account"
      )
    );
    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
    await act(async () => setInputValue(emailInput, "newstaff@galaksi.sch.id"));
    await submitFormContaining("Tambah Staf");
    expect(container.textContent).toContain(adminAppId.schoolErrors.displayNameRequired);
    expect(container.textContent).not.toContain("for a new account");
  });

  it("distinguishes missing membership vs missing school 404 on staff revoke in EN and ID", async () => {
    mocks.revokeAdminSchoolMember.mockRejectedValueOnce(
      new ApiError(404, "not found", "school member not found")
    );
    await i18n.changeLanguage("en");
    await render();
    let revokeBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Revoke")
    )!;
    await act(async () => revokeBtn.click());
    await flush();
    expect(container.textContent).toContain(adminAppEn.schoolErrors.memberNotFound);

    mocks.revokeAdminSchoolMember.mockRejectedValueOnce(
      new ApiError(404, "not found", "school not found")
    );
    await i18n.changeLanguage("id");
    await render();
    revokeBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Cabut Akses")
    )!;
    await act(async () => revokeBtn.click());
    await flush();
    expect(container.textContent).toContain(adminAppId.schoolErrors.schoolNotFound);
  });

  it("blocks rapid duplicate staff submissions synchronously while a request is pending", async () => {
    let resolveAdd!: (val: Record<string, unknown>) => void;
    mocks.addAdminSchoolMember.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAdd = resolve;
      })
    );
    await i18n.changeLanguage("en");
    await render();

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
    await act(async () => setInputValue(emailInput, "rapid@galaksi.sch.id"));
    const form = emailInput.closest("form")!;

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mocks.addAdminSchoolMember).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveAdd({
        schoolId: "sch-1",
        userId: "usr-rapid",
        email: "rapid@galaksi.sch.id",
        displayName: "Rapid Staff",
        role: "TEACHER",
        createdNew: false,
        createdAt: "2026-12-29T00:00:00Z",
      });
    });
    await flush();
    expect(container.textContent).toContain("rapid@galaksi.sch.id");
  });

  it("re-translates school and staff banners when switching locale without dropping interpolated values", async () => {
    const createdSchool: AdminSchoolSummary = {
      id: "sch-new",
      name: "SDN Merdeka 09",
      countryCode: "ID",
      timezone: "Asia/Jakarta",
      rolloverMonth: 7,
      rolloverDay: 1,
      licenseSeats: 100,
      classroomCount: 0,
      studentCount: 0,
      staffCount: 0,
      staff: [],
      createdAt: "2026-12-29T00:00:00Z",
    };
    mocks.getAdminSchools
      .mockResolvedValueOnce({ schools: [initialSchool] })
      .mockResolvedValue({ schools: [initialSchool, createdSchool] });
    mocks.createAdminSchool.mockResolvedValueOnce(createdSchool);
    mocks.addAdminSchoolMember.mockResolvedValueOnce({
      schoolId: "sch-new",
      userId: "usr-2",
      email: "budi@galaksi.sch.id",
      displayName: "Pak Budi",
      role: "SCHOOL_ADMIN",
      createdNew: false,
      createdAt: "2026-12-29T00:00:00Z",
    });

    await i18n.changeLanguage("en");
    await render();

    const schoolNameInput = container.querySelector<HTMLInputElement>(
      `input[placeholder="${i18n.t("teacher-admin:admin.schoolNamePlaceholder")}"]`
    )!;
    await act(async () => setInputValue(schoolNameInput, "SDN Merdeka 09"));
    await submitFormContaining(i18n.t("teacher-admin:admin.createSchoolBtn"));
    await flush();
    expect(container.textContent).toContain('School "SDN Merdeka 09" created.');

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
    await act(async () => setInputValue(emailInput, "budi@galaksi.sch.id"));
    await submitFormContaining(i18n.t("teacher-admin:admin.addStaffBtn"));
    await flush();
    expect(container.textContent).toContain("budi@galaksi.sch.id");
    expect(container.textContent).toContain("Existing School Admin account");

    await act(async () => {
      await i18n.changeLanguage("id");
    });
    expect(container.textContent).toContain('Sekolah "SDN Merdeka 09" berhasil dibuat.');
    expect(container.textContent).toContain("Akun Admin Sekolah yang sudah ada (budi@galaksi.sch.id) ditautkan ke sekolah ini.");
  });
});
