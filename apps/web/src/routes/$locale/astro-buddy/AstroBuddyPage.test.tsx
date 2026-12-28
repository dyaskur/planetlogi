// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { AstroBuddyPage } from "./AstroBuddyPage";

vi.mock("@tanstack/react-router", () => ({ useBlocker: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

async function renderPage(locale: "en" | "id" = "en"): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <AstroBuddyPage locale={locale} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

it("gives Astro Buddy color choices translated names and exposes the selected one", async () => {
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({
    buddySaved: true,
    buddy: {
      bodyShape: "round",
      colorHex: "#6366F1",
      hornsStyle: "antennae",
      eyesStyle: "bright",
      mouthStyle: "smile",
      adjective: "Starry",
      fullName: "Starry Raka",
      avatarPackId: "space_pets",
      avatarItemId: "astro_fox",
    },
    avatarPacks: [],
    colors: ["#6366F1", "#22D3EE", "#10B981"],
    adjectives: ["Starry", "Cosmic"],
  } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);

  const container = await renderPage("en");

  await vi.waitFor(() => expect(container.querySelectorAll("button[aria-pressed]")).toHaveLength(3));
  const indigo = container.querySelector<HTMLButtonElement>(
    `button[aria-label="${resources.en.stories.customization.colorOption.replace("{{color}}", resources.en.stories.customization.colors["6366F1"])}"]`
  );
  const cyan = container.querySelector<HTMLButtonElement>(
    `button[aria-label="${resources.en.stories.customization.colorOption.replace("{{color}}", resources.en.stories.customization.colors["22D3EE"])}"]`
  );
  expect(indigo?.getAttribute("aria-label")).not.toContain("#");
  expect(indigo?.getAttribute("aria-pressed")).toBe("true");
  expect(cyan?.getAttribute("aria-pressed")).toBe("false");

  await act(async () => {
    cyan!.click();
  });

  expect(cyan?.getAttribute("aria-pressed")).toBe("true");
  expect(indigo?.getAttribute("aria-pressed")).toBe("false");
});

it("localizes Astro Buddy color names in Indonesian", async () => {
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({
    buddySaved: true,
    buddy: {
      bodyShape: "round",
      colorHex: "#6366F1",
      hornsStyle: "antennae",
      eyesStyle: "bright",
      mouthStyle: "smile",
      adjective: "Starry",
      fullName: "Starry Raka",
      avatarPackId: "space_pets",
      avatarItemId: "astro_fox",
    },
    avatarPacks: [],
    colors: ["#22D3EE"],
    adjectives: ["Starry"],
  } as Awaited<ReturnType<typeof apiClient.getCustomizationOptions>>);

  const container = await renderPage("id");

  await vi.waitFor(() => {
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Warna: Biru Langit"]'
    );
    expect(button).toBeTruthy();
    expect(button?.getAttribute("aria-pressed")).toBe("false");
  });
});

it.each(["en", "id"] as const)("keeps %s edits after a failed save", async (locale) => {
  vi.spyOn(apiClient, "getCustomizationOptions").mockResolvedValue({
    buddySaved: true,
    buddy: { bodyShape: "round", colorHex: "#6366F1", hornsStyle: "antennae", eyesStyle: "bright", mouthStyle: "smile", adjective: "Starry", fullName: "Starry Raka", avatarPackId: "space_pets", avatarItemId: "astro_fox" },
    avatarPacks: [], colors: ["#6366F1", "#22D3EE"], adjectives: ["Starry", "Cosmic"],
  });
  vi.spyOn(apiClient, "saveAstroBuddy").mockRejectedValue(new Error("offline"));
  const container = await renderPage(locale);
  await vi.waitFor(() => expect(container.querySelectorAll("button[aria-pressed]")).toHaveLength(2));
  const select = container.querySelector("select")!;
  await act(async () => { select.value = "Cosmic"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.querySelector('svg[role="img"]')?.getAttribute("aria-label")).toBe(locale === "id" ? "Raka Kosmik" : "Cosmic Raka");
  await act(async () => { select.value = "Starry"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  const cyan = container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")[1]!;
  await act(async () => cyan.click());
  const save = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(resources[locale].stories.customization.saveButton))!;
  await act(async () => save.click());
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe(resources[locale].stories.customization.saveError));
  expect(cyan.getAttribute("aria-pressed")).toBe("true");
  expect(container.textContent).toContain(locale === "id" ? "Raka Berbintang" : "Starry Raka");
});
