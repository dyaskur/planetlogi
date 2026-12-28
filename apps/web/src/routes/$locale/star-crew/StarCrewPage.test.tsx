// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { StarCrewView } from "@planetlogi/api-client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StarCrewPage } from "./StarCrewPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  apiClient: {
    getStarCrew: vi.fn(),
    joinStarCrew: vi.fn(),
    leaveStarCrew: vi.fn(),
  },
  authState: {
    user: { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 3 },
  },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.apiClient,
  resolveApiUrl: (path: string) => path,
  useAuthStore: (selector?: (state: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

const MEMBER_ONE = {
  studentId: "stu-1",
  maskedName: "Raka A.",
  grade: 3,
  buddyColor: "#6366F1",
  weeklySp: 70,
  isLeader: true,
};

const CREW_TWO: StarCrewView = {
  crewCode: "482910375",
  formattedCode: "482-910-375",
  name: "Comet Crew",
  weeklyTotalSp: 120,
  members: [
    MEMBER_ONE,
    {
      studentId: "stu-2",
      maskedName: "Dina B.",
      grade: 3,
      buddyColor: "#22D3EE",
      weeklySp: 50,
      isLeader: false,
    },
  ],
};

const CREW_SOLO: StarCrewView = {
  ...CREW_TWO,
  weeklyTotalSp: 70,
  members: [MEMBER_ONE],
};

async function flush(times = 8) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe("StarCrewPage leave confirmation", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mocks.apiClient.getStarCrew.mockReset();
    mocks.apiClient.joinStarCrew.mockReset();
    mocks.apiClient.leaveStarCrew.mockReset();
    mocks.apiClient.getStarCrew.mockResolvedValue(CREW_TWO);
    mocks.apiClient.leaveStarCrew.mockResolvedValue(CREW_SOLO);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    queryClient.clear();
    vi.restoreAllMocks();
  });

  async function mountPage(locale: Locale = "en") {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: ["social", "common"],
      defaultNS: "social",
      interpolation: { escapeValue: false },
    });
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <StarCrewPage locale={locale} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
    await flush();
  }

  function findButton(label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === label
    );
  }

  it("asks before leaving with the crew name and cancelling sends nothing", async () => {
    await mountPage("en");
    expect(container.textContent).toContain("Comet Crew");

    const leaveButton = findButton("Leave & Create Fresh Crew")!;
    expect(leaveButton).toBeTruthy();
    leaveButton.focus();
    act(() => leaveButton.click());

    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.textContent).toContain("Leave crew Comet Crew?");
    const cancel = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Cancel"
    )!;
    const confirm = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Leave crew"
    )!;
    expect(document.activeElement).toBe(cancel);
    expect(cancel.className).toContain("min-h-11");
    expect(confirm.className).toContain("min-h-11");

    act(() => cancel.click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.apiClient.leaveStarCrew).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(leaveButton);
  });

  it("confirming sends exactly one leave request", async () => {
    await mountPage("en");
    act(() => findButton("Leave & Create Fresh Crew")!.click());
    const confirm = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "Leave crew")!;
    act(() => {
      confirm.click();
      confirm.click();
    });
    await flush();

    expect(mocks.apiClient.leaveStarCrew).toHaveBeenCalledTimes(1);
    expect(mocks.apiClient.leaveStarCrew).toHaveBeenCalledWith(3);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("does not show the leave action for a solo crew", async () => {
    mocks.apiClient.getStarCrew.mockResolvedValue(CREW_SOLO);
    await mountPage("en");

    expect(container.textContent).toContain("Comet Crew");
    expect(findButton("Leave & Create Fresh Crew")).toBeUndefined();
    expect(container.textContent).not.toContain("Leave Star Crew");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.apiClient.leaveStarCrew).not.toHaveBeenCalled();
  });

  it("shows a translated error when leaving fails", async () => {
    mocks.apiClient.leaveStarCrew.mockRejectedValue(new Error("offline"));
    await mountPage("en");
    act(() => findButton("Leave & Create Fresh Crew")!.click());
    const confirm = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "Leave crew")!;
    act(() => confirm.click());
    await flush();

    const alert = container.querySelector<HTMLElement>('[role="alert"]')!;
    expect(alert).not.toBeNull();
    expect(alert.textContent).toBe(
      "We couldn't leave your crew. Check your connection and try again."
    );
    expect(mocks.apiClient.leaveStarCrew).toHaveBeenCalledTimes(1);
  });

  it("shows the Indonesian leave confirmation with the crew name", async () => {
    await mountPage("id");
    act(() => findButton("Keluar & Buat Kru Baru")!.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Keluar dari kru Comet Crew?");
    expect(
      Array.from(dialog.querySelectorAll("button")).some(
        (button) => button.textContent === "Batal"
      )
    ).toBe(true);
    expect(mocks.apiClient.leaveStarCrew).not.toHaveBeenCalled();
  });
});
