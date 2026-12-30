// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import { apiClient, useAuthStore } from "../../store/authStore";
import {
  ParentReauthModal,
  closeParentReauthModal,
  openParentReauthModal,
} from "./ParentReauthModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ParentReauthModal", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.getState().setUser({
      id: "par-1",
      role: "PARENT",
      displayName: "Parent One",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
      sessionLocked: true,
    });
    closeParentReauthModal();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    closeParentReauthModal();
    useAuthStore.getState().setUser(null);
    vi.restoreAllMocks();
  });

  it("prompts for password, shows invalid error on 401, and unlocks + closes on success", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
    });
    const spy = vi
      .spyOn(apiClient, "reauthenticateParent")
      .mockRejectedValueOnce(new ApiError(401, "invalid password"))
      .mockResolvedValueOnce({ verified: true, reauthExpiresAt: "2026-12-30T12:00:00Z" });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ParentReauthModal />
        </I18nextProvider>
      );
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      openParentReauthModal();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const input = container.querySelector("#parent-reauth-password") as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;
    const setVal = (v: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    await act(async () => {
      setVal("wrong");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain(resources.en.portals.parentLock.errorInvalidPassword);

    await act(async () => {
      setVal("correct");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState().user?.sessionLocked).toBe(false);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("closes and clears password and visibility state on session expiry and account switch", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
    });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ParentReauthModal />
        </I18nextProvider>
      );
    });

    const setVal = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    // Parent A opens modal, types password, and reveals it.
    await act(async () => {
      openParentReauthModal();
    });
    const inputA = container.querySelector("#parent-reauth-password") as HTMLInputElement;
    const toggleBtnA = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.auth.showPassword)
    )!;
    await act(async () => {
      setVal(inputA, "ParentASecret!");
      toggleBtnA.click();
    });
    expect(inputA.value).toBe("ParentASecret!");
    expect(inputA.type).toBe("text");

    // Session expires -> modal closes and unmounts.
    await act(async () => {
      useAuthStore.setState({ sessionExpired: true });
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Parent B signs in -> modal stays closed; reopening shows empty masked password.
    await act(async () => {
      useAuthStore.getState().setUser({
        id: "par-2",
        role: "PARENT",
        displayName: "Parent Two",
        preferredLocale: "en",
        timezone: "Asia/Jakarta",
        sessionLocked: true,
      });
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      openParentReauthModal();
    });
    const inputB = container.querySelector("#parent-reauth-password") as HTMLInputElement;
    expect(inputB.value).toBe("");
    expect(inputB.type).toBe("password");

    // Direct account switch while open (without sessionExpired) also closes and clears state.
    const toggleBtnB = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.auth.showPassword)
    )!;
    await act(async () => {
      setVal(inputB, "ParentBSecret!");
      toggleBtnB.click();
    });
    expect(inputB.type).toBe("text");

    await act(async () => {
      useAuthStore.getState().setUser({
        id: "par-3",
        role: "PARENT",
        displayName: "Parent Three",
        preferredLocale: "en",
        timezone: "Asia/Jakarta",
        sessionLocked: true,
      });
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      openParentReauthModal();
    });
    const inputC = container.querySelector("#parent-reauth-password") as HTMLInputElement;
    expect(inputC.value).toBe("");
    expect(inputC.type).toBe("password");
  });

  it("focuses the password, traps Tab, and restores focus on Escape", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources: structuredClone(resources), lng: "en" });
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ParentReauthModal />
        </I18nextProvider>
      );
    });
    await act(async () => openParentReauthModal());
    expect(document.activeElement?.id).toBe("parent-reauth-password");

    const press = (key: string, shiftKey = false) =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, cancelable: true }));
    const buttons = container.querySelectorAll<HTMLElement>("button");
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;
    last.focus();
    press("Tab");
    expect(document.activeElement).toBe(first);
    press("Tab", true);
    expect(document.activeElement).toBe(last);
    opener.focus();
    press("Tab");
    expect(document.activeElement).toBe(first);

    await act(async () => {
      press("Escape");
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
