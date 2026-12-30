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
});
