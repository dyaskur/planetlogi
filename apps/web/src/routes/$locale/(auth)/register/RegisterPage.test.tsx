// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryHistory, createRootRoute, createRouter } from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { ApiError } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PRIVACY_NOTICE_VERSION } from "../../../../config/privacyNotice";
import { apiClient } from "../../../../store/authStore";
import { RegisterPage } from "./RegisterPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function render(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: locale, fallbackLng: "en", interpolation: { escapeValue: false } });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <RegisterPage locale={locale} portalMode="parent" /> }),
    history: createMemoryHistory(),
  });
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}><RouterProvider router={router as never} /></I18nextProvider>);
  });
}

async function submit() {
  await act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
}

it.each(["en", "id"] as const)("links the notice in the language of the form, in a new tab (%s)", async (locale) => {
  await render(locale);
  const link = container.querySelector<HTMLAnchorElement>(`a[href="/${locale}/privacy"]`);
  expect(link?.target).toBe("_blank");
  expect(link?.textContent).toBe(resources[locale].auth.consent.readLink);
});

it("sends the version that was read, and says so when it is out of date", async () => {
  const register = vi.spyOn(apiClient, "registerParent").mockRejectedValue(new ApiError(412, "changed"));
  await render("en");
  await submit();
  expect(register).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(resources.en.auth.consent.required);

  await act(async () => container.querySelector<HTMLInputElement>("#reg-consent")!.click());
  await submit();
  expect(register).toHaveBeenCalledWith(
    expect.objectContaining({ parentalConsentAccepted: true, privacyNoticeVersion: PRIVACY_NOTICE_VERSION })
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(resources.en.auth.consent.outdated);
});
