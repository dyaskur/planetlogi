// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRootRoute, createRouter } from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveFeedItem } from "@planetlogi/api-client";
import { apiClient } from "../../../../store/authStore";
import { ForgotPasswordPage } from "../forgot-password/ForgotPasswordPage";
import { LoginPage } from "./LoginPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pilot = (n: number, source: LiveFeedItem["source"] = "STAR_DUELS"): LiveFeedItem => ({
  id: `f${n}`,
  maskedName: `Pilot ${n}.`,
  grade: 2,
  avatarId: "astro_fox",
  points: 3,
  source,
  submittedAt: "2026-12-31T00:00:00Z",
});

describe("sign-in page of each site", () => {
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

  async function render(page: React.ReactNode, locale: "en" | "id", client = new QueryClient()) {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, fallbackLng: "en", interpolation: { escapeValue: false } });
    const router = createRouter({ routeTree: createRootRoute({ component: () => page }), history: createMemoryHistory() });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={client}>
            <RouterProvider router={router as never} />
          </QueryClientProvider>
        </I18nextProvider>
      );
    });
  }

  it.each([
    ["parent", "en"], ["parent", "id"], ["teacher", "en"], ["teacher", "id"],
  ] as const)("speaks to a %s (%s)", async (portalMode, locale) => {
    const feed = vi.spyOn(apiClient, "getLiveFeed").mockResolvedValue({ items: [pilot(1), pilot(2), pilot(3)] });
    await render(<LoginPage locale={locale} portalMode={portalMode} />, locale);
    const own = resources[locale].auth.login[portalMode];
    expect(container.querySelector("h1")?.textContent).toBe(own.title);
    expect(container.querySelector('label[for="loginId"]')?.textContent).toBe(own.loginIdLabel);
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe(own.submit);
    expect(container.querySelector(`a[href="/${locale}/forgot-password"]`)?.textContent).toBe(own.resetParentPasswordLink);
    expect(container.textContent).not.toContain("pilot1");
    expect(container.textContent).not.toContain(resources[locale].auth.liveFeedTitle);
    expect(feed).not.toHaveBeenCalled();
  });

  it("lists real pilots for students, with the activity in the language of the page", async () => {
    vi.spyOn(apiClient, "getLiveFeed").mockResolvedValue({ items: [pilot(1), pilot(2), pilot(3, "DAILY_ORBIT")] });
    await render(<LoginPage locale="id" portalMode="student" />, "id");
    await vi.waitFor(() => expect(container.textContent).toContain("Pilot 3."));
    expect(container.textContent).toContain("Duel Bintang");
    expect(container.textContent).toContain("Orbit Harian");
    expect(container.querySelector('label[for="loginId"]')?.textContent).toBe("ID Login");
  });

  it.each([
    ["fails", () => Promise.reject(new Error("offline"))],
    ["is empty", () => Promise.resolve({ items: [] })],
    ["has only two pilots", () => Promise.resolve({ items: [pilot(1), pilot(2)] })],
  ])("shows no list when the feed %s", async (_name, answer) => {
    vi.spyOn(apiClient, "getLiveFeed").mockImplementation(answer);
    await render(<LoginPage locale="en" portalMode="student" />, "en");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(container.textContent).not.toContain(resources.en.auth.liveFeedTitle);
    expect(container.textContent).not.toContain("Raka S.");
  });

  it("removes the list when a later refresh fails", async () => {
    const feed = vi.spyOn(apiClient, "getLiveFeed").mockResolvedValueOnce({ items: [pilot(1), pilot(2), pilot(3)] });
    const client = new QueryClient();
    await render(<LoginPage locale="en" portalMode="student" />, "en", client);
    await vi.waitFor(() => expect(container.textContent).toContain("Pilot 3."));
    feed.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { await client.refetchQueries({ queryKey: ["auth-live-feed"] }); });
    await vi.waitFor(() => expect(container.textContent).not.toContain("Pilot 3."));
    expect(container.textContent).not.toContain(resources.en.auth.liveFeedTitle);
  });

  it.each(["parent", "teacher"] as const)("names the new-password page after its use for a %s", async (portalMode) => {
    await render(<ForgotPasswordPage locale="id" portalMode={portalMode} />, "id");
    expect(container.querySelector("h1")?.textContent).toBe("Atur Ulang Kata Sandi");
    expect(container.querySelector('label[for="reset-email"]')?.textContent).toBe("Email");
    expect(container.querySelector("main")?.textContent).not.toMatch(/orang tua|siswa/i);
  });
});
