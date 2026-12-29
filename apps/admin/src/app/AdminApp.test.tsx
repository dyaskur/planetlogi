// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { I18nextProvider } from "react-i18next";
import { ApiError, type Principal } from "@planetlogi/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminRouter } from "./router";
import { apiClient, useAuthStore } from "../auth/authStore";
import { queryClient } from "../auth/queryClient";
import { cmsApi } from "../features/cms/cmsApi";
import adminI18n, { ADMIN_LOCALE_STORAGE_KEY } from "../i18n/init";
import { adminAppEn, adminAppId } from "../i18n/adminAppI18n";

const adminPrincipal: Principal = {
  id: "adm-1",
  role: "ADMIN",
  displayName: "Admin Utama",
  grade: 0,
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
};

const editorPrincipal: Principal = {
  id: "edt-1",
  role: "CONTENT_EDITOR",
  displayName: "Editor Bilingual",
  grade: 0,
  preferredLocale: "id",
  timezone: "Asia/Jakarta",
};

const studentPrincipal: Principal = {
  id: "stu-1",
  role: "STUDENT",
  displayName: "Raka",
  grade: 3,
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("apps/admin router, login, role gate, and credential isolation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.localStorage.clear();
    queryClient.clear();
    useAuthStore.setState({
      user: null,
      hydrated: false,
      hydrationError: false,
      sessionExpired: false,
      logoutError: false,
    });
    vi.spyOn(apiClient, "refresh").mockRejectedValue(new ApiError(401, "unauthenticated"));
    vi.spyOn(cmsApi, "getOverview").mockResolvedValue({
      questions: [],
      templates: [],
      feedback: [],
      auditLogs: [],
    });
    vi.spyOn(apiClient, "getAdminSchools").mockResolvedValue({
      schools: [
        {
          id: "sch-1",
          name: "SDN Orbit 01",
          countryCode: "ID",
          timezone: "Asia/Jakarta",
          rolloverMonth: 7,
          rolloverDay: 1,
          licenseSeats: 100,
          classroomCount: 1,
          studentCount: 20,
          staffCount: 0,
          staff: [],
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
    });
    vi.spyOn(apiClient, "addAdminSchoolMember").mockResolvedValue({
      schoolId: "sch-1",
      userId: "usr-new",
      email: "kepsek@orbit.sch.id",
      displayName: "Pak Kepala",
      role: "SCHOOL_ADMIN",
      createdNew: true,
      tempPassword: "pl-AdminGateTemp77",
      createdAt: "2026-12-29T00:00:00Z",
    });
    await adminI18n.changeLanguage("en");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderAt(path: string) {
    const history = createMemoryHistory({ initialEntries: [path] });
    const router = createAdminRouter(history);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={adminI18n}>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    return { history, router };
  }

  function setInputValue(el: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("redirects / using saved locale and recovers from transient hydration failure", async () => {
    window.localStorage.setItem(ADMIN_LOCALE_STORAGE_KEY, "id");
    const meSpy = vi
      .spyOn(apiClient, "me")
      .mockRejectedValueOnce(new Error("temporary outage"))
      .mockResolvedValueOnce({ user: adminPrincipal });

    const { history } = await renderAt("/");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminAppId.hydrationError);
    });
    expect(history.location.pathname).toBe("/id");

    const retryBtn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === adminAppId.retryHydration
    )!;
    await act(async () => retryBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Admin Utama");
    });
    expect(meSpy).toHaveBeenCalledTimes(2);
  });

  it("redirects guests to localized login, handles 401, and signs in staff", async () => {
    vi.spyOn(apiClient, "me").mockRejectedValue(new ApiError(401, "unauthenticated"));
    vi.spyOn(apiClient, "login")
      .mockRejectedValueOnce(new ApiError(401, "invalid credentials"))
      .mockResolvedValueOnce({ user: adminPrincipal });

    const { history } = await renderAt("/en");
    await vi.waitFor(() => {
      expect(history.location.pathname).toBe("/en/login");
      expect(container.textContent).toContain(adminAppEn.loginTitle);
    });

    const idInput = container.querySelector<HTMLInputElement>("#admin-identifier")!;
    const pwInput = container.querySelector<HTMLInputElement>("#admin-password")!;
    await act(async () => {
      setInputValue(idInput, "admin@planetlogi.local");
      setInputValue(pwInput, "wrong");
    });
    const submitBtn = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => submitBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminI18n.t("auth:errorInvalidCredentials"));
    });

    await act(async () => setInputValue(pwInput, "correct-password"));
    await act(async () => submitBtn.click());
    await vi.waitFor(() => {
      expect(history.location.pathname).toBe("/en");
      expect(container.textContent).toContain("Admin Utama");
    });
  });

  it("denies non-staff roles without calling CMS APIs and retries failed logout", async () => {
    vi.spyOn(apiClient, "me").mockResolvedValue({ user: studentPrincipal });
    const overviewSpy = vi.spyOn(cmsApi, "getOverview");
    const schoolsSpy = vi.spyOn(apiClient, "getAdminSchools");
    const logoutSpy = vi
      .spyOn(apiClient, "logout")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: true });

    const { history } = await renderAt("/en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminAppEn.accessDeniedTitle);
    });
    expect(overviewSpy).not.toHaveBeenCalled();
    expect(schoolsSpy).not.toHaveBeenCalled();

    const signOutBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(adminAppEn.signOutSwitchBtn)
    )!;
    await act(async () => signOutBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminI18n.t("auth:errorLogoutFailed"));
    });

    const retryBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(adminI18n.t("auth:retryLogout"))
    )!;
    await act(async () => retryBtn.click());
    await vi.waitFor(() => {
      expect(history.location.pathname).toBe("/en/login");
    });
    expect(logoutSpy).toHaveBeenCalledTimes(2);
  });

  it("hides CMS and temporary school credentials immediately on session expiry", async () => {
    vi.spyOn(apiClient, "me").mockResolvedValue({ user: adminPrincipal });
    await renderAt("/en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Schools Onboarding");
    });

    const schoolsTab = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Schools Onboarding")
    )!;
    await act(async () => schoolsTab.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain("SDN Orbit 01");
    });

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
    await act(async () => setInputValue(emailInput, "kepsek@orbit.sch.id"));
    const addBtn = [...container.querySelectorAll<HTMLButtonElement>("button[type='submit']")].find(
      (b) => b.textContent?.includes("Add Staff Member")
    )!;
    await act(async () => addBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain("pl-AdminGateTemp77");
    });

    await act(async () => {
      useAuthStore.getState().markSessionExpired();
    });
    expect(container.textContent).toContain(adminAppEn.sessionExpiredTitle);
    expect(container.textContent).not.toContain("pl-AdminGateTemp77");
    expect(container.textContent).not.toContain("SDN Orbit 01");
    expect(queryClient.getQueryData(["admin-schools", "adm-1"])).toBeUndefined();
  });

  it("ignores late previous-account overview responses after switching ADMIN to CONTENT_EDITOR", async () => {
    const staleOverview = deferred<Awaited<ReturnType<typeof apiClient.getAdminCmsOverview>>>();
    vi.spyOn(apiClient, "me").mockResolvedValue({ user: adminPrincipal });
    vi.spyOn(cmsApi, "getOverview")
      .mockReturnValueOnce(staleOverview.promise)
      .mockResolvedValueOnce({
        questions: [],
        templates: [],
        feedback: [],
        auditLogs: [
          {
            id: "log-editor",
            action: "QUESTION_SAVED",
            actorId: "edt-1",
            targetType: "question",
            targetId: "q-editor",
            summary: "Editor fresh data",
            recordedAt: "2026-12-29T00:00:00Z",
          },
        ],
      });

    await renderAt("/en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Schools Onboarding");
    });

    await act(async () => {
      useAuthStore.getState().setUser(editorPrincipal);
    });
    await act(async () => {
      staleOverview.resolve({
        questions: [],
        templates: [],
        feedback: [],
        auditLogs: [
          {
            id: "log-admin-stale",
            action: "SCHOOL_CREATED",
            actorId: "adm-1",
            targetType: "school",
            targetId: "sch-secret",
            summary: "LEAKED ADMIN DATA",
            recordedAt: "2026-12-29T00:00:00Z",
          },
        ],
      });
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(container.textContent).not.toContain("Schools Onboarding");
    const auditTab = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Audit Logs")
    )!;
    await act(async () => auditTab.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Editor fresh data");
    });
    expect(container.textContent).not.toContain("LEAKED ADMIN DATA");
  });

  it("gates direct /en/login submission until session hydration completes", async () => {
    const pendingMe = deferred<{ user: Principal }>();
    vi.spyOn(apiClient, "me").mockReturnValueOnce(pendingMe.promise);

    const { history } = await renderAt("/en/login");
    expect(container.textContent).toContain(adminAppEn.loadingSession);
    expect(container.querySelector("#admin-identifier")).toBeNull();

    await act(async () => {
      pendingMe.resolve({ user: adminPrincipal });
    });
    await vi.waitFor(() => {
      expect(history.location.pathname).toBe("/en");
      expect(container.textContent).toContain("Admin Utama");
    });
  });

  it("shows transient hydration error and retry on direct /id/login before rendering form", async () => {
    const meSpy = vi
      .spyOn(apiClient, "me")
      .mockRejectedValueOnce(new Error("temporary outage"))
      .mockRejectedValueOnce(new ApiError(401, "unauthenticated"));

    await renderAt("/id/login");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminAppId.hydrationError);
      expect(container.querySelector("#admin-identifier")).toBeNull();
    });

    const retryBtn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === adminAppId.retryHydration
    )!;
    await act(async () => retryBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminAppId.loginTitle);
      expect(container.querySelector("#admin-identifier")).not.toBeNull();
    });
    expect(meSpy).toHaveBeenCalledTimes(2);
  });

  it("hides late staff credentials after a same-account ADMIN to CONTENT_EDITOR downgrade", async () => {
    const pendingMember = deferred<Awaited<ReturnType<typeof apiClient.addAdminSchoolMember>>>();
    vi.spyOn(apiClient, "me").mockResolvedValue({ user: adminPrincipal });
    vi.spyOn(apiClient, "addAdminSchoolMember").mockReturnValueOnce(pendingMember.promise);

    await renderAt("/en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Schools Onboarding");
    });

    const schoolsTab = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Schools Onboarding")
    )!;
    await act(async () => schoolsTab.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain("SDN Orbit 01");
    });

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
    const nameInput = [...container.querySelectorAll<HTMLInputElement>("input[type='text']")].find(
      (el) => el.closest("label")?.textContent?.includes("Display Name")
    )!;
    await act(async () => {
      setInputValue(emailInput, "kepsek@orbit.sch.id");
      setInputValue(nameInput, "Pak Downgrade");
    });
    const addBtn = [...container.querySelectorAll<HTMLButtonElement>("button[type='submit']")].find(
      (b) => b.textContent?.includes("Add Staff Member")
    )!;
    await act(async () => addBtn.click());
    await vi.waitFor(() => {
      expect(apiClient.addAdminSchoolMember).toHaveBeenCalledTimes(1);
    });

    // Same-account role downgrade preserves id/scope and sessionGeneration.
    await act(async () => {
      useAuthStore.getState().syncRefreshedUser({ ...adminPrincipal, role: "CONTENT_EDITOR" });
    });
    expect(container.textContent).not.toContain("Schools Onboarding");

    await act(async () => {
      pendingMember.resolve({
        schoolId: "sch-1",
        userId: "usr-down",
        email: "kepsek@orbit.sch.id",
        displayName: "Pak Downgrade",
        role: "SCHOOL_ADMIN",
        createdNew: true,
        tempPassword: "pl-DowngradedSecret88",
        createdAt: "2026-12-29T00:00:00Z",
      });
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.textContent).not.toContain("pl-DowngradedSecret88");
  });

  it("re-translates login error banner when switching locale after a failed login", async () => {
    vi.spyOn(apiClient, "me").mockRejectedValue(new ApiError(401, "unauthenticated"));
    vi.spyOn(apiClient, "login").mockRejectedValueOnce(new ApiError(401, "invalid credentials"));

    await renderAt("/en/login");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminAppEn.loginTitle);
    });

    const idInput = container.querySelector<HTMLInputElement>("#admin-identifier")!;
    const pwInput = container.querySelector<HTMLInputElement>("#admin-password")!;
    await act(async () => {
      setInputValue(idInput, "admin@planetlogi.local");
      setInputValue(pwInput, "wrong");
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });

    const enError = adminI18n.getFixedT("en")("auth:errorInvalidCredentials");
    const idError = adminI18n.getFixedT("id")("auth:errorInvalidCredentials");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(enError);
    });

    const toggleBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(adminI18n.getFixedT("en")("common:language.id"))
    )!;
    await act(async () => toggleBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain(idError);
    });
    expect(container.textContent).not.toContain(enError);
  });

  it("re-translates session-expired relogin error banner when switching locale", async () => {
    vi.spyOn(apiClient, "me").mockResolvedValue({ user: adminPrincipal });
    vi.spyOn(apiClient, "login").mockRejectedValueOnce(new ApiError(401, "invalid credentials"));

    await renderAt("/en");
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Admin Utama");
    });

    await act(async () => {
      useAuthStore.getState().markSessionExpired();
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain(adminAppEn.sessionExpiredTitle);
    });

    const idInput = container.querySelector<HTMLInputElement>("#admin-relogin-identifier")!;
    const pwInput = container.querySelector<HTMLInputElement>("#admin-relogin-password")!;
    await act(async () => {
      setInputValue(idInput, "admin@planetlogi.local");
      setInputValue(pwInput, "wrong");
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });

    const enError = adminI18n.getFixedT("en")("auth:errorInvalidCredentials");
    const idError = adminI18n.getFixedT("id")("auth:errorInvalidCredentials");
    await vi.waitFor(() => {
      expect(container.textContent).toContain(enError);
    });

    const toggleBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(adminI18n.getFixedT("en")("common:language.id"))
    )!;
    await act(async () => toggleBtn.click());
    await vi.waitFor(() => {
      expect(container.textContent).toContain(idError);
    });
    expect(container.textContent).not.toContain(enError);
  });
});
