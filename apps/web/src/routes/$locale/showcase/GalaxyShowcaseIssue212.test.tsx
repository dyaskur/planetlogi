// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { resources } from "@planetlogi/i18n";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient } from "../../../store/authStore";
import { GalaxyShowcasePage } from "./GalaxyShowcasePage";

vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="/buddy">{children}</a> }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; document.body.innerHTML = ""; vi.restoreAllMocks(); });
async function renderPage(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: locale, interpolation: { escapeValue: false } });
  const container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root!.render(<I18nextProvider i18n={i18n}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><GalaxyShowcasePage locale={locale} /></QueryClientProvider></I18nextProvider>));
  return container;
}
it.each(["en", "id"] as const)("shows empty guidance in %s", async (locale) => {
  vi.spyOn(apiClient, "getGalaxyShowcase").mockResolvedValue({ entries: [] });
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({ buddySaved: false } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);
  const container = await renderPage(locale);
  await vi.waitFor(() => expect(container.textContent).toContain(resources[locale].stories.showcase.missingBuddy));
  expect(container.textContent).toContain(resources[locale].stories.showcase.joinHint);
  expect(container.querySelector("a")).toBeTruthy();
});
it.each(["en", "id"] as const)("shows a retryable error in %s", async (locale) => {
  vi.spyOn(apiClient, "getGalaxyShowcase").mockRejectedValue(new Error("offline"));
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({ buddySaved: true } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);
  const container = await renderPage(locale);
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain(resources[locale].stories.showcase.error));
  expect(container.textContent).not.toContain(resources[locale].stories.showcase.empty);
  expect(container.textContent).toContain(resources[locale].stories.showcase.retry);
});

it.each(["en", "id"] as const)("shows a separate empty grade message for a saved Buddy in %s", async (locale) => {
  vi.spyOn(apiClient, "getGalaxyShowcase").mockResolvedValue({ entries: [] });
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({ buddySaved: true } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);
  const container = await renderPage(locale);
  await vi.waitFor(() => expect(container.textContent).toContain(resources[locale].stories.showcase.empty));
  expect(container.textContent).not.toContain(resources[locale].stories.showcase.missingBuddy);
  expect(container.textContent).toContain(resources[locale].stories.showcase.earnHint);
});
