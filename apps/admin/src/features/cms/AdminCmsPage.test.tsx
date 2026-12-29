// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AdminCmsOverviewDTO } from "@planetlogi/api-client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n/init";
import { AdminCmsPage } from "./AdminCmsPage";
import { cmsEn, cmsId } from "./cmsI18n";

const mocks = vi.hoisted(() => ({
  getAdminCmsOverview: vi.fn(),
  saveCmsQuestion: vi.fn(),
  previewCmsGenerator: vi.fn(),
  getAdminSupportTickets: vi.fn(),
  replyAdminSupportTicket: vi.fn(),
  createCmsFeedback: vi.fn(),
  triageCmsFeedback: vi.fn(),
  getAdminSchools: vi.fn(),
  addAdminSchoolMember: vi.fn(),
}));
const authState = vi.hoisted(() => ({
  user: { id: "admin-1", role: "ADMIN" as "ADMIN" | "CONTENT_EDITOR", displayName: "Admin" },
}));
vi.mock("../../auth/authStore", () => {
  const useAuthStore = Object.assign(
    (selector: (s: { user: typeof authState.user; sessionExpired: boolean }) => unknown) =>
      selector({ user: authState.user, sessionExpired: false }),
    {
      getState: () => ({ user: authState.user, sessionExpired: false }),
    }
  );
  return {
    apiClient: mocks,
    canManageSchools: (u: { role?: string } | null | undefined) => u?.role === "ADMIN",
    currentSessionGeneration: () => 1,
    isSessionCurrent: () => true,
    isSchoolAdminSessionCurrent: () => authState.user.role === "ADMIN",
    useAccountScope: () => authState.user.id,
    resolveApiUrl: (path: string) => path,
    useAuthStore,
  };
});

const overview: AdminCmsOverviewDTO = {
  questions: [],
  templates: [
    { code: "g1_add_within_20", grade: 1, skillCode: "num-add-within-20" },
    { code: "g3_equiv_fraction", grade: 3, skillCode: "frac-equiv" },
  ],
  feedback: [
    {
      id: "fb-2",
      questionCode: "question-report",
      locale: "id",
      message: "",
      status: "OPEN",
      createdAt: "2026-12-28T00:00:00Z",
      question: {
        templateCode: "g3_equiv_fraction",
        seed: "2230259377657585172",
        mode: "ASTRO_QUIZ",
        reason: "PICTURE",
      },
    },
    {
      id: "fb-1",
      questionCode: "help-center",
      locale: "id",
      message: "Cetak kuis gagal",
      status: "OPEN",
      createdAt: "2026-12-27T00:00:00Z",
    },
  ],
  auditLogs: [],
};

describe("AdminCmsPage question reports", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    authState.user = { id: "admin-1", role: "ADMIN", displayName: "Admin" };
    mocks.getAdminSchools.mockResolvedValue({ schools: [] });
    mocks.getAdminCmsOverview.mockResolvedValue(overview);
    mocks.getAdminSupportTickets.mockResolvedValue({
      tickets: overview.feedback.map((fb) => ({
        ...fb,
        category: fb.questionCode === "question-report" ? "QUESTION" : "GENERAL",
        priority: "NORMAL",
        messages: [],
      })),
    });
    mocks.previewCmsGenerator.mockResolvedValue({ en: { stem: "EN stem" }, id: { stem: "Soal ID" } });
    await i18n.changeLanguage("id");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="id" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  async function click(label: string) {
    const buttons = [...container.querySelectorAll("button")].filter((b) => b.textContent === label);
    expect(buttons, label).toHaveLength(1);
    await act(async () => buttons[0]!.click());
  }

  it("shows which question was reported and opens exactly that question", async () => {
    await click(i18n.t("teacher-admin:admin.feedbackTab"));

    expect(container.textContent).toContain(
      `g3_equiv_fraction (ID) — ${cmsId.feedbackStatuses.OPEN}`
    );
    expect(container.textContent).toContain("Dilaporkan dari Kuis Astro • seed 2230259377657585172");
    expect(container.textContent).toContain(cmsId.feedbackReasons.PICTURE);
    expect(container.textContent).toContain(`help-center (ID) — ${cmsId.feedbackStatuses.OPEN}`);
    expect(container.textContent).not.toContain("(ID) — OPEN");

    // Only the question report has the button; the Help Center ticket does not.
    await click(cmsId.feedbackOpenQuestionBtn);
    expect(mocks.previewCmsGenerator).toHaveBeenLastCalledWith("g3_equiv_fraction", "2230259377657585172");
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("Soal ID"));
    });
  });

  it("shows a localized loading/unavailable state instead of a false no-replies thread", async () => {
    const pending = deferred<{ tickets: never[] }>();
    mocks.getAdminSupportTickets.mockReturnValueOnce(pending.promise);
    await click(i18n.t("teacher-admin:admin.feedbackTab"));

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getAdminSupportTickets).toHaveBeenCalledTimes(1));
    });
    expect(container.textContent).not.toContain(cmsId.feedbackNoMessages);
    expect(container.textContent).toContain(cmsId.feedbackMessagesLoading);

    await act(async () => {
      pending.reject(new Error("queue unavailable"));
    });
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain(cmsId.feedbackMessagesUnavailable));
    });
    expect(container.textContent).not.toContain(cmsId.feedbackNoMessages);
  });

  it("refreshes the support queue after creating a feedback ticket", async () => {
    mocks.createCmsFeedback.mockResolvedValueOnce({ id: "fb-3" });
    await click(i18n.t("teacher-admin:admin.feedbackTab"));
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getAdminSupportTickets).toHaveBeenCalledTimes(1));
    });

    const [codeInput, messageInput] = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="text"]')
    );
    await act(async () => {
      setInputValue(codeInput!, "help-center");
      setInputValue(messageInput!, "New ticket from test");
    });
    await click(cmsId.feedbackCreateBtn);
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getAdminSupportTickets).toHaveBeenCalledTimes(2));
    });
    expect(container.textContent).toContain(cmsId.feedbackCreateSuccess);
  });

  it("localizes message author roles instead of rendering raw API enum codes", async () => {
    mocks.getAdminSupportTickets.mockResolvedValueOnce({
      tickets: [
        {
          ...overview.feedback[1],
          category: "GENERAL",
          priority: "NORMAL",
          messages: [
            {
              id: "m-edit",
              visibility: "INTERNAL_NOTE",
              authorId: "editor-1",
              authorRole: "CONTENT_EDITOR",
              body: "Internal editor note",
              createdAt: "2026-12-28T01:00:00Z",
            },
          ],
        },
      ],
    });
    await click(i18n.t("teacher-admin:admin.feedbackTab"));
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("Internal editor note"));
    });
    expect(container.textContent).toContain(cmsId.feedbackAuthorRoles.CONTENT_EDITOR);
    expect(container.textContent).not.toContain("CONTENT_EDITOR");
  });

  it("applies default category and priority when filtering overview fallback tickets", async () => {
    const pending = deferred<{ tickets: never[] }>();
    mocks.getAdminSupportTickets.mockImplementation(() => pending.promise);
    await click(i18n.t("teacher-admin:admin.feedbackTab"));
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("help-center (ID)"));
    });
    const selects = Array.from(container.querySelectorAll<HTMLSelectElement>("select"));
    const categorySelect = selects.find((select) =>
      Array.from(select.options).some((option) => option.value === "QUESTION")
    )!;
    const prioritySelect = selects.find((select) =>
      Array.from(select.options).some((option) => option.value === "URGENT")
    )!;
    const setSelect = (select: HTMLSelectElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      setter?.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    };

    await act(async () => {
      setSelect(categorySelect, "QUESTION");
    });
    expect(container.textContent).toContain(cmsId.feedbackEmptyFiltered);
    await act(async () => {
      setSelect(categorySelect, "GENERAL");
    });
    expect(container.textContent).toContain("help-center (ID)");
    await act(async () => {
      setSelect(prioritySelect, "URGENT");
    });
    expect(container.textContent).toContain(cmsId.feedbackEmptyFiltered);
    await act(async () => {
      setSelect(prioritySelect, "NORMAL");
    });
    expect(container.textContent).toContain("help-center (ID)");
  });

  it("disables the submitted ticket reply draft while pending and preserves newer text", async () => {
    const pending = deferred<never>();
    mocks.replyAdminSupportTicket.mockReturnValueOnce(pending.promise);
    mocks.getAdminSupportTickets.mockResolvedValueOnce({
      tickets: [
        {
          ...overview.feedback[1],
          category: "GENERAL",
          priority: "NORMAL",
          messages: [],
        },
      ],
    });
    await click(i18n.t("teacher-admin:admin.feedbackTab"));
    await act(async () => {
      await vi.waitFor(() => {
        expect(mocks.getAdminSupportTickets).toHaveBeenCalledTimes(1);
        expect(container.querySelectorAll("textarea")).toHaveLength(1);
      });
    });

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      setInputValue(textarea, "First reply draft");
    });
    await click(cmsId.feedbackPublicReplyBtn);
    await act(async () => {
      await vi.waitFor(() => expect(mocks.replyAdminSupportTicket).toHaveBeenCalledTimes(1));
    });
    expect(textarea.disabled).toBe(true);

    await act(async () => {
      setInputValue(textarea, "Newer unsent draft");
    });
    await act(async () => {
      pending.resolve({
        ...overview.feedback[1],
        category: "GENERAL",
        priority: "NORMAL",
        messages: [],
      } as never);
    });
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain(cmsId.feedbackReplySent));
    });
    expect(textarea.value).toBe("Newer unsent draft");
  });

  it("hides school onboarding and blocks self-approval for CONTENT_EDITOR", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    authState.user = { id: "editor-1", role: "CONTENT_EDITOR", displayName: "Editor" };
    mocks.getAdminCmsOverview.mockResolvedValue({
      ...overview,
      questions: [
        {
          id: "q-review-1",
          code: "G3-SELF-1",
          grade: 3,
          skillCode: "frac-add-like",
          difficulty: 2,
          status: "REVIEW",
          stemEn: "1/5 + 2/5?",
          stemId: "1/5 + 2/5 berapa?",
          hintEn: "Add numerators.",
          hintId: "Jumlahkan pembilang.",
          correctAnswer: "3/5",
          solutionStepEn: "1/5 + 2/5 = 3/5",
          solutionStepId: "1/5 + 2/5 = 3/5",
          authorId: "editor-1",
          authorRole: "CONTENT_EDITOR",
          contentHash: "hash-1",
          validation: {
            structuralValid: true,
            errorCount: 0,
            warningCount: 0,
            checks: [],
            evaluatedAt: "2026-12-28T00:00:00Z",
          },
        },
      ],
    });
    await i18n.changeLanguage("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="en" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    expect(container.textContent).not.toContain(i18n.t("teacher-admin:admin.schoolsTab"));
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("G3-SELF-1"));
    });
    await click(i18n.t("teacher-admin:admin.openQuestion"));
    expect(container.textContent).toContain(cmsEn.selfReviewBlocked);
    const approveBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === cmsEn.approveReviewBtn
    );
    expect(approveBtn?.disabled).toBe(true);
  });

  it("shows school onboarding and requires >=12 char override reason for ADMIN self-approval", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.getAdminCmsOverview.mockResolvedValue({
      ...overview,
      questions: [
        {
          id: "q-review-2",
          code: "G3-ADMIN-1",
          grade: 3,
          skillCode: "frac-add-like",
          difficulty: 2,
          status: "REVIEW",
          stemEn: "2/5 + 2/5?",
          stemId: "2/5 + 2/5 berapa?",
          hintEn: "Add numerators.",
          hintId: "Jumlahkan pembilang.",
          correctAnswer: "4/5",
          solutionStepEn: "2/5 + 2/5 = 4/5",
          solutionStepId: "2/5 + 2/5 = 4/5",
          authorId: "admin-1",
          authorRole: "ADMIN",
          contentHash: "hash-2",
          validation: {
            structuralValid: true,
            errorCount: 0,
            warningCount: 0,
            checks: [],
            evaluatedAt: "2026-12-28T00:00:00Z",
          },
        },
      ],
    });
    await i18n.changeLanguage("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="en" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    expect(container.textContent).toContain(i18n.t("teacher-admin:admin.schoolsTab"));
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("G3-ADMIN-1"));
    });
    await click(i18n.t("teacher-admin:admin.openQuestion"));

    // Check all 4 attestation checkboxes.
    const checkboxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(checkboxes.length).toBeGreaterThanOrEqual(4);
    for (const cb of checkboxes.slice(0, 4)) {
      await act(async () => cb.click());
    }
    const approveBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === cmsEn.approveReviewBtn
    );
    expect(approveBtn?.disabled).toBe(true);

    const overrideInput = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[placeholder="${cmsEn.adminOverridePlaceholder}"]`
    );
    expect(overrideInput).toBeTruthy();
    await act(async () => setInputValue(overrideInput!, "Solo reviewer offline today"));
    expect(approveBtn?.disabled).toBe(false);
  });

  it("displays one-time staff credentials even after switching away from the Schools tab mid-request", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const pendingMember = deferred<Record<string, unknown>>();
    mocks.getAdminSchools.mockResolvedValue({
      schools: [
        {
          id: "sch-tab",
          name: "SDN Tab Switch",
          countryCode: "ID",
          timezone: "Asia/Jakarta",
          rolloverMonth: 7,
          rolloverDay: 1,
          licenseSeats: 50,
          classroomCount: 0,
          studentCount: 0,
          staffCount: 0,
          staff: [],
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
    });
    mocks.addAdminSchoolMember.mockReturnValueOnce(pendingMember.promise);

    await i18n.changeLanguage("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="en" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });

    const schoolsTabBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(i18n.t("teacher-admin:admin.schoolsTab"))
    )!;
    await act(async () => schoolsTabBtn.click());
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("SDN Tab Switch"));
    });

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
    const nameInput = [...container.querySelectorAll<HTMLInputElement>("input[type='text']")].find(
      (el) => el.closest("label")?.textContent?.includes(i18n.t("teacher-admin:admin.staffDisplayNameLabel"))
    )!;
    await act(async () => {
      setInputValue(emailInput, "kepsek@tabswitch.sch.id");
      setInputValue(nameInput, "Pak Budi");
    });

    const submitBtn = [...container.querySelectorAll<HTMLButtonElement>("button[type='submit']")].find((b) =>
      b.textContent?.includes(i18n.t("teacher-admin:admin.addStaffBtn"))
    )!;
    await act(async () => submitBtn.click());
    await act(async () => {
      await vi.waitFor(() => expect(mocks.addAdminSchoolMember).toHaveBeenCalledTimes(1));
    });

    // Switch back to editor tab before POST completes (unmounts AdminSchoolsOnboarding).
    const editorTabBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(i18n.t("teacher-admin:admin.editorTab"))
    )!;
    await act(async () => editorTabBtn.click());
    expect(container.textContent).not.toContain("SDN Tab Switch");

    await act(async () => {
      pendingMember.resolve({
        schoolId: "sch-tab",
        userId: "usr-tab-1",
        email: "kepsek@tabswitch.sch.id",
        displayName: "Pak Budi",
        role: "SCHOOL_ADMIN",
        createdNew: true,
        tempPassword: "pl-SurvivesTabSwitch99",
        createdAt: "2026-12-29T00:00:00Z",
      });
    });

    await act(async () => {
      await vi.waitFor(() => {
        expect(container.querySelector("[role='dialog']")?.textContent).toContain(
          "pl-SurvivesTabSwitch99"
        );
      });
    });
  });

  it("queues concurrent one-time credentials across tab switches without overwriting either", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const pendingA = deferred<Record<string, unknown>>();
    const pendingB = deferred<Record<string, unknown>>();
    mocks.getAdminSchools.mockResolvedValue({
      schools: [
        {
          id: "sch-q",
          name: "SDN Antrean",
          countryCode: "ID",
          timezone: "Asia/Jakarta",
          rolloverMonth: 7,
          rolloverDay: 1,
          licenseSeats: 50,
          classroomCount: 0,
          studentCount: 0,
          staffCount: 0,
          staff: [],
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
    });
    mocks.addAdminSchoolMember
      .mockReturnValueOnce(pendingA.promise)
      .mockReturnValueOnce(pendingB.promise);

    await i18n.changeLanguage("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="en" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });

    const clickTab = async (label: string) => {
      const btn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes(label)
      )!;
      await act(async () => btn.click());
    };
    const fillAndSubmitStaff = async (email: string, name: string) => {
      await act(async () => {
        await vi.waitFor(() => expect(container.textContent).toContain("SDN Antrean"));
      });
      const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
      const nameInput = [...container.querySelectorAll<HTMLInputElement>("input[type='text']")].find(
        (el) => el.closest("label")?.textContent?.includes(i18n.t("teacher-admin:admin.staffDisplayNameLabel"))
      )!;
      await act(async () => {
        setInputValue(emailInput, email);
        setInputValue(nameInput, name);
      });
      const submitBtn = [...container.querySelectorAll<HTMLButtonElement>("button[type='submit']")].find((b) =>
        b.textContent?.includes(i18n.t("teacher-admin:admin.addStaffBtn"))
      )!;
      await act(async () => submitBtn.click());
    };

    await clickTab(i18n.t("teacher-admin:admin.schoolsTab"));
    await fillAndSubmitStaff("a@antrean.sch.id", "Staff A");
    await act(async () => {
      await vi.waitFor(() => expect(mocks.addAdminSchoolMember).toHaveBeenCalledTimes(1));
    });

    await clickTab(i18n.t("teacher-admin:admin.editorTab"));
    await clickTab(i18n.t("teacher-admin:admin.schoolsTab"));
    await fillAndSubmitStaff("b@antrean.sch.id", "Staff B");
    await act(async () => {
      await vi.waitFor(() => expect(mocks.addAdminSchoolMember).toHaveBeenCalledTimes(2));
    });

    await act(async () => {
      pendingA.resolve({
        schoolId: "sch-q",
        userId: "usr-a",
        email: "a@antrean.sch.id",
        displayName: "Staff A",
        role: "SCHOOL_ADMIN",
        createdNew: true,
        tempPassword: "pl-FirstCred11",
        createdAt: "2026-12-29T00:00:00Z",
      });
    });
    await act(async () => {
      pendingB.resolve({
        schoolId: "sch-q",
        userId: "usr-b",
        email: "b@antrean.sch.id",
        displayName: "Staff B",
        role: "TEACHER",
        createdNew: true,
        tempPassword: "pl-SecondCred22",
        createdAt: "2026-12-29T00:00:00Z",
      });
    });

    await act(async () => {
      await vi.waitFor(() =>
        expect(container.querySelector("[role='dialog']")?.textContent).toContain("pl-FirstCred11")
      );
    });
    await click(i18n.t("teacher-admin:admin.closeModalBtn"));
    await act(async () => {
      await vi.waitFor(() =>
        expect(container.querySelector("[role='dialog']")?.textContent).toContain("pl-SecondCred22")
      );
    });
    await click(i18n.t("teacher-admin:admin.closeModalBtn"));
    expect(container.querySelector("[role='dialog']")).toBeNull();
  });

  it("ignores repeated Escape keydowns when advancing queued one-time credentials", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const pendingA = deferred<Record<string, unknown>>();
    const pendingB = deferred<Record<string, unknown>>();
    mocks.getAdminSchools.mockResolvedValue({
      schools: [
        {
          id: "sch-esc",
          name: "SDN Escape",
          countryCode: "ID",
          timezone: "Asia/Jakarta",
          rolloverMonth: 7,
          rolloverDay: 1,
          licenseSeats: 50,
          classroomCount: 0,
          studentCount: 0,
          staffCount: 0,
          staff: [],
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
    });
    mocks.addAdminSchoolMember
      .mockReturnValueOnce(pendingA.promise)
      .mockReturnValueOnce(pendingB.promise);

    await i18n.changeLanguage("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="en" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });

    const clickTab = async (label: string) => {
      const btn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes(label)
      )!;
      await act(async () => btn.click());
    };
    const fillAndSubmitStaff = async (email: string, name: string) => {
      await act(async () => {
        await vi.waitFor(() => expect(container.textContent).toContain("SDN Escape"));
      });
      const emailInput = container.querySelector<HTMLInputElement>("input[type='email']")!;
      const nameInput = [...container.querySelectorAll<HTMLInputElement>("input[type='text']")].find(
        (el) => el.closest("label")?.textContent?.includes(i18n.t("teacher-admin:admin.staffDisplayNameLabel"))
      )!;
      await act(async () => {
        setInputValue(emailInput, email);
        setInputValue(nameInput, name);
      });
      const submitBtn = [...container.querySelectorAll<HTMLButtonElement>("button[type='submit']")].find((b) =>
        b.textContent?.includes(i18n.t("teacher-admin:admin.addStaffBtn"))
      )!;
      await act(async () => submitBtn.click());
    };

    await clickTab(i18n.t("teacher-admin:admin.schoolsTab"));
    await fillAndSubmitStaff("a@escape.sch.id", "Staff A");
    await act(async () => {
      await vi.waitFor(() => expect(mocks.addAdminSchoolMember).toHaveBeenCalledTimes(1));
    });

    await clickTab(i18n.t("teacher-admin:admin.editorTab"));
    await clickTab(i18n.t("teacher-admin:admin.schoolsTab"));
    await fillAndSubmitStaff("b@escape.sch.id", "Staff B");
    await act(async () => {
      await vi.waitFor(() => expect(mocks.addAdminSchoolMember).toHaveBeenCalledTimes(2));
    });

    await act(async () => {
      pendingA.resolve({
        schoolId: "sch-esc",
        userId: "usr-a",
        email: "a@escape.sch.id",
        displayName: "Staff A",
        role: "SCHOOL_ADMIN",
        createdNew: true,
        tempPassword: "pl-FirstCred11",
        createdAt: "2026-12-29T00:00:00Z",
      });
      pendingB.resolve({
        schoolId: "sch-esc",
        userId: "usr-b",
        email: "b@escape.sch.id",
        displayName: "Staff B",
        role: "TEACHER",
        createdNew: true,
        tempPassword: "pl-SecondCred22",
        createdAt: "2026-12-29T00:00:00Z",
      });
    });

    await act(async () => {
      await vi.waitFor(() =>
        expect(container.querySelector("[role='dialog']")?.textContent).toContain("pl-FirstCred11")
      );
    });

    // Fresh Escape advances to the second queued credential.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: false, cancelable: true }));
    });
    expect(container.querySelector("[role='dialog']")?.textContent).toContain("pl-SecondCred22");

    // Repeated Escape must NOT dismiss the second credential.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: true, cancelable: true }));
    });
    expect(container.querySelector("[role='dialog']")?.textContent).toContain("pl-SecondCred22");

    // A distinct Escape keypress closes the modal.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: false, cancelable: true }));
    });
    expect(container.querySelector("[role='dialog']")).toBeNull();
  });

  it("localizes saved question status badges in Indonesian and loads bilingual sample draft prose from i18n", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.getAdminCmsOverview.mockResolvedValue({
      ...overview,
      questions: [
        {
          id: "q-pub-1",
          code: "G3-PUB-1",
          grade: 3,
          skillCode: "frac-add-like",
          difficulty: 2,
          status: "PUBLISHED",
          stemEn: "1/5 + 1/5?",
          stemId: "1/5 + 1/5 berapa?",
          hintEn: "Add.",
          hintId: "Jumlahkan.",
          correctAnswer: "2/5",
          solutionStepEn: "2/5",
          solutionStepId: "2/5",
        },
        {
          id: "q-rev-1",
          code: "G3-REV-1",
          grade: 3,
          skillCode: "frac-add-like",
          difficulty: 2,
          status: "REVIEW",
          stemEn: "2/5 + 1/5?",
          stemId: "2/5 + 1/5 berapa?",
          hintEn: "Add.",
          hintId: "Jumlahkan.",
          correctAnswer: "3/5",
          solutionStepEn: "3/5",
          solutionStepId: "3/5",
        },
      ],
    });
    await i18n.changeLanguage("id");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="id" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });

    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("G3-PUB-1"));
    });

    // Both bilingual sample draft values load from cmsEn.sampleDraft / cmsId.sampleDraft.
    const fieldValues = [...container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].map(
      (el) => el.value
    );
    expect(fieldValues).toContain(cmsEn.sampleDraft.stem);
    expect(fieldValues).toContain(cmsId.sampleDraft.stem);
    expect(fieldValues).toContain(cmsEn.sampleDraft.hint);
    expect(fieldValues).toContain(cmsId.sampleDraft.hint);
    expect(fieldValues).toContain(cmsEn.sampleDraft.solutionStep);
    expect(fieldValues).toContain(cmsId.sampleDraft.solutionStep);

    // Status badges show localized Indonesian labels instead of raw API enums.
    expect(container.textContent).toContain(cmsId.statusPublished);
    expect(container.textContent).toContain(cmsId.statusReview);
    const badgeTexts = [...container.querySelectorAll("span")].map((s) => s.textContent?.trim());
    expect(badgeTexts).not.toContain("PUBLISHED");
    expect(badgeTexts).not.toContain("REVIEW");
  });

  it("re-translates draft save error banner when switching locale", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.saveCmsQuestion.mockRejectedValueOnce(new Error("boom"));

    await i18n.changeLanguage("en");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <AdminCmsPage locale="en" />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });

    const enError = i18n.getFixedT("en")("teacher-admin:admin.saveError");
    const idError = i18n.getFixedT("id")("teacher-admin:admin.saveError");
    await click(i18n.getFixedT("en")("teacher-admin:admin.saveDraftBtn"));
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain(enError));
    });

    await act(async () => {
      await i18n.changeLanguage("id");
    });
    expect(container.textContent).toContain(idError);
    expect(container.textContent).not.toContain(enError);
  });
});
