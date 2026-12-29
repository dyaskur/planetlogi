// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n/init";
import { StaffCredentialModal, type CredentialModalData } from "./StaffCredentialModal";

const credA: CredentialModalData = {
  schoolName: "SDN Satu",
  member: {
    schoolId: "sch-1",
    userId: "usr-a",
    email: "a@satu.sch.id",
    displayName: "Bu A",
    role: "SCHOOL_ADMIN",
    createdNew: true,
    tempPassword: "pl-FirstPassword11",
    createdAt: "2026-12-29T00:00:00Z",
  },
};

const credB: CredentialModalData = {
  schoolName: "SDN Dua",
  member: {
    schoolId: "sch-2",
    userId: "usr-b",
    email: "b@dua.sch.id",
    displayName: "Pak B",
    role: "TEACHER",
    createdNew: true,
    tempPassword: "pl-SecondPassword22",
    createdAt: "2026-12-29T00:00:00Z",
  },
};

describe("StaffCredentialModal focus and clipboard isolation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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

  it("keeps focus on the Copy button when parent rerenders with a new onClose identity", async () => {
    const firstClose = vi.fn();
    const secondClose = vi.fn();

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={firstClose} />
        </I18nextProvider>
      );
    });

    const copyBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Copy Password")
    )!;
    await act(async () => copyBtn.focus());
    expect(document.activeElement).toBe(copyBtn);

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={secondClose} />
        </I18nextProvider>
      );
    });
    expect(document.activeElement).toBe(copyBtn);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(firstClose).not.toHaveBeenCalled();
    expect(secondClose).toHaveBeenCalledTimes(1);
  });

  it("does not mark credential B as copied when credential A clipboard write finishes late", async () => {
    let resolveCopyA!: () => void;
    const writeText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCopyA = resolve;
        })
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={() => {}} />
        </I18nextProvider>
      );
    });

    const copyBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Copy Password")
    )!;
    await act(async () => copyBtn.click());
    expect(writeText).toHaveBeenCalledWith("pl-FirstPassword11");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credB} onClose={() => {}} />
        </I18nextProvider>
      );
    });
    await act(async () => {
      resolveCopyA();
    });

    expect(container.textContent).toContain("pl-SecondPassword22");
    expect(container.textContent).toContain("Copy Password");
    expect(container.textContent).not.toContain("Copied");
  });

  it("ignores repeated Escape keydowns and toggles print isolation body class", async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={onClose} />
        </I18nextProvider>
      );
    });

    expect(document.body.classList.contains("admin-credential-modal-open")).toBe(true);
    expect(container.querySelector('[data-credential-print-root="true"]')).not.toBeNull();

    const repeatEvt = new KeyboardEvent("keydown", { key: "Escape", repeat: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(repeatEvt);
    });
    expect(onClose).not.toHaveBeenCalled();

    const freshEvt = new KeyboardEvent("keydown", { key: "Escape", repeat: false, cancelable: true });
    await act(async () => {
      window.dispatchEvent(freshEvt);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(freshEvt.defaultPrevented).toBe(true);

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={null} onClose={onClose} />
        </I18nextProvider>
      );
    });
    expect(document.body.classList.contains("admin-credential-modal-open")).toBe(false);

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={onClose} />
        </I18nextProvider>
      );
    });
    expect(document.body.classList.contains("admin-credential-modal-open")).toBe(true);
    await act(async () => root.unmount());
    expect(document.body.classList.contains("admin-credential-modal-open")).toBe(false);
    root = createRoot(container);
  });

  it("clears copied state when dismissed so reopening does not retain copied status", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={() => {}} />
        </I18nextProvider>
      );
    });

    const copyBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Copy Password")
    )!;
    await act(async () => copyBtn.click());
    expect(container.textContent).toContain("Copied");

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={null} onClose={() => {}} />
        </I18nextProvider>
      );
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={() => {}} />
        </I18nextProvider>
      );
    });
    expect(container.textContent).toContain("Copy Password");
    expect(container.textContent).not.toContain("Copied");
  });

  it("applies wrapping classes to credential values and shrink-0 to row labels", async () => {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <StaffCredentialModal credModal={credA} onClose={() => {}} />
        </I18nextProvider>
      );
    });

    const card = container.querySelector('[data-credential-print-root="true"]')?.firstElementChild;
    expect(card?.className).toContain("min-w-0");
    expect(card?.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(card?.className).toContain("overflow-y-auto");
    expect(container.querySelector("dl")?.className).toContain("overflow-y-auto");
    const actionBar = container.querySelector('[class*="print:hidden"]');
    expect(actionBar?.className).toContain("shrink-0");

    const rows = [...container.querySelectorAll("dl > div")];
    expect(rows).toHaveLength(5);
    for (const row of rows.slice(0, 4)) {
      const dt = row.querySelector("dt")!;
      const dd = row.querySelector("dd")!;
      expect(dt.className).toContain("shrink-0");
      expect(dd.className).toContain("min-w-0");
      expect(dd.className).toContain("[overflow-wrap:anywhere]");
    }
    const tempPasswordDd = container.querySelector('[data-testid="staff-temp-password"]')!;
    expect(tempPasswordDd.className).toContain("min-w-0");
    expect(tempPasswordDd.className).toContain("[overflow-wrap:anywhere]");
  });
});
