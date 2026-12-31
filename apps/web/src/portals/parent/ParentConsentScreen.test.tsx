// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryHistory, createRootRoute, createRouter } from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PRIVACY_NOTICE_VERSION } from "../../config/privacyNotice";
import { ApiError } from "@planetlogi/api-client";
import { apiClient, useAuthStore } from "../../store/authStore";
import { ParentLockGate } from "./ParentLockGate";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
const PARENT = { id: "p1", role: "PARENT", displayName: "Rina", preferredLocale: "id", timezone: "Asia/Jakarta" } as User;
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
  await act(async () => useAuthStore.getState().setUser(null));
  vi.restoreAllMocks();
});

async function render(user: User) {
  useAuthStore.getState().setUser(user);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: "id", fallbackLng: "en", interpolation: { escapeValue: false } });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <ParentLockGate locale="id"><p id="private">data</p></ParentLockGate>,
    }),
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

it("asks a parent without consent once and then opens the page", async () => {
  const accept = vi.spyOn(apiClient, "acceptPrivacyNotice").mockResolvedValue({ ok: true });
  vi.spyOn(apiClient, "me").mockResolvedValue({ user: PARENT });
  await render({ ...PARENT, privacyConsentRequired: true });
  expect(container.querySelector("#private")).toBeNull();
  expect(container.querySelector('a[href="/id/privacy"]')).not.toBeNull();

  await submit();
  expect(accept).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(resources.id.auth.consent.required);

  await act(async () => container.querySelector<HTMLInputElement>("#consent-gate")!.click());
  await submit();
  expect(accept).toHaveBeenCalledExactlyOnceWith({ parentId: "p1", privacyNoticeVersion: PRIVACY_NOTICE_VERSION, locale: "id" });
  await vi.waitFor(() => expect(container.querySelector("#private")).not.toBeNull());
});

it("does not ask a parent who has agreed", async () => {
  await render(PARENT);
  expect(container.querySelector("#private")).not.toBeNull();
  expect(container.querySelector("#consent-gate")).toBeNull();
});

it("never agrees for a parent who signed in from another tab", async () => {
  const other = { ...PARENT, id: "p2", displayName: "Sari", privacyConsentRequired: true } as User;
  const accept = vi.spyOn(apiClient, "acceptPrivacyNotice").mockRejectedValue(new ApiError(409, "another account"));
  vi.spyOn(apiClient, "me").mockResolvedValue({ user: other });
  await render({ ...PARENT, privacyConsentRequired: true });
  await act(async () => container.querySelector<HTMLInputElement>("#consent-gate")!.click());
  await submit();
  expect(accept).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ parentId: "p1" }));
  await vi.waitFor(() => expect(useAuthStore.getState().user?.id).toBe("p2"));
  // The other parent gets a fresh form and has to tick the box.
  expect(container.querySelector("#private")).toBeNull();
  expect(container.querySelector<HTMLInputElement>("#consent-gate")!.checked).toBe(false);
});

it("ignores an answer that arrives after signing out", async () => {
  let answer!: (value: { ok: boolean }) => void;
  vi.spyOn(apiClient, "acceptPrivacyNotice").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const me = vi.spyOn(apiClient, "me").mockResolvedValue({ user: PARENT });
  await render({ ...PARENT, privacyConsentRequired: true });
  await act(async () => container.querySelector<HTMLInputElement>("#consent-gate")!.click());
  await submit();
  await act(async () => useAuthStore.getState().setUser(null));
  me.mockClear();
  await act(async () => { answer({ ok: true }); await new Promise((r) => setTimeout(r, 0)); });
  expect(me).not.toHaveBeenCalled();
  expect(container.querySelector("#private")).toBeNull();
});
