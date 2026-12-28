// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AdminCmsOverviewDTO } from "@planetlogi/api-client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../../i18n/init";
import { AdminCmsPage } from "./AdminCmsPage";
import { cmsId } from "./cmsI18n";

const mocks = vi.hoisted(() => ({
  getAdminCmsOverview: vi.fn(),
  previewCmsGenerator: vi.fn(),
  getAdminSupportTickets: vi.fn(),
  replyAdminSupportTicket: vi.fn(),
}));
vi.mock("../../../store/authStore", () => ({
  apiClient: mocks,
  resolveApiUrl: (path: string) => path,
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { id: "admin-1", role: "ADMIN", displayName: "Admin" } }),
}));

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

  async function click(label: string) {
    const buttons = [...container.querySelectorAll("button")].filter((b) => b.textContent === label);
    expect(buttons, label).toHaveLength(1);
    await act(async () => buttons[0]!.click());
  }

  it("shows which question was reported and opens exactly that question", async () => {
    await click(i18n.t("teacher-admin:admin.feedbackTab"));

    expect(container.textContent).toContain("g3_equiv_fraction (ID) — OPEN");
    expect(container.textContent).toContain("Dilaporkan dari Kuis Astro • seed 2230259377657585172");
    expect(container.textContent).toContain(cmsId.feedbackReasons.PICTURE);
    expect(container.textContent).toContain("help-center (ID) — OPEN");

    // Only the question report has the button; the Help Center ticket does not.
    await click(cmsId.feedbackOpenQuestionBtn);
    expect(mocks.previewCmsGenerator).toHaveBeenLastCalledWith("g3_equiv_fraction", "2230259377657585172");
    await act(async () => {
      await vi.waitFor(() => expect(container.textContent).toContain("Soal ID"));
    });
  });
});
