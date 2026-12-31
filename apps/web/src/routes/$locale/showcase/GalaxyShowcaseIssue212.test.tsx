// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { resources } from "@planetlogi/i18n";
import type { ShowcaseEntry } from "@planetlogi/api-client";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { GalaxyShowcasePage } from "./GalaxyShowcasePage";

vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="/buddy">{children}</a> }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; document.body.innerHTML = ""; useAuthStore.getState().setUser(null); vi.restoreAllMocks(); });
async function renderPage(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: locale, interpolation: { escapeValue: false } });
  const container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root!.render(<I18nextProvider i18n={i18n}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><GalaxyShowcasePage locale={locale} /></QueryClientProvider></I18nextProvider>));
  return container;
}
function signIn(totalSp: number) {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 1, totalSp } as User);
}
const ENTRY: ShowcaseEntry = {
  rank: 1, maskedName: "Maya K.", grade: 1, starPoints: 220,
  buddy: { bodyShape: "star", colorHex: "#22D3EE", hornsStyle: "halo", eyesStyle: "starry", mouthStyle: "smile", adjective: "Cosmic", fullName: "Cosmic Maya", avatarPackId: "space_pets", avatarItemId: "astro_fox" },
};
it.each([
  // [total SP, buddy saved, asks for a buddy, asks for SP]
  [220, false, 1, 0],
  [0, true, 0, 1],
  [0, false, 1, 1],
  [220, true, 0, 0],
] as const)("with %i SP and buddy saved %s asks only for what is missing, once", async (totalSp, buddySaved, buddy, sp) => {
  const text = resources.id.stories.showcase;
  signIn(0); // What was stored at sign-in may be old; the page asks again.
  vi.spyOn(apiClient, "me").mockResolvedValue({ user: { totalSp } } as Awaited<ReturnType<typeof apiClient.me>>);
  for (const entries of [[ENTRY], []]) {
    vi.spyOn(apiClient, "getGalaxyShowcase").mockResolvedValue({ entries });
    vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({ buddySaved } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);
    const container = await renderPage("id");
    await vi.waitFor(() => expect(container.textContent).toContain(entries.length ? "Total 220 SP" : buddy || sp ? text.title : text.empty));
    await vi.waitFor(() => expect(container.textContent!.split(text.missingBuddy)).toHaveLength(buddy + 1));
    await vi.waitFor(() => expect(container.textContent!.split(text.earnHint)).toHaveLength(sp + 1));
    await act(async () => root?.unmount());
    root = undefined;
    container.remove();
  }
});
it.each(["en", "id"] as const)("shows empty guidance in %s", async (locale) => {
  vi.spyOn(apiClient, "getGalaxyShowcase").mockResolvedValue({ entries: [] });
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({ buddySaved: false } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);
  const container = await renderPage(locale);
  await vi.waitFor(() => expect(container.textContent).toContain(resources[locale].stories.showcase.missingBuddy));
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
  signIn(5);
  vi.spyOn(apiClient, "me").mockResolvedValue({ user: { totalSp: 5 } } as Awaited<ReturnType<typeof apiClient.me>>);
  const container = await renderPage(locale);
  await vi.waitFor(() => expect(container.textContent).toContain(resources[locale].stories.showcase.empty));
  expect(container.textContent).not.toContain(resources[locale].stories.showcase.missingBuddy);
  expect(container.textContent).not.toContain(resources[locale].stories.showcase.earnHint);
});

it("offers a retry when the current Star Points can't be loaded", async () => {
  vi.spyOn(apiClient, "getGalaxyShowcase").mockResolvedValue({ entries: [] });
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({ buddySaved: true } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);
  const me = vi.spyOn(apiClient, "me").mockRejectedValueOnce(new Error("offline"));
  signIn(0);
  const container = await renderPage("id");
  const text = resources.id.stories.showcase;
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain(text.error));
  me.mockResolvedValue({ user: { totalSp: 0 } } as Awaited<ReturnType<typeof apiClient.me>>);
  await act(async () => container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
  await vi.waitFor(() => expect(container.textContent).toContain(text.earnHint));
});
