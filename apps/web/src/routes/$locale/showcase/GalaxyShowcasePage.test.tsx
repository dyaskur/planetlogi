// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import type { ShowcaseEntry } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalaxyShowcasePage } from "./GalaxyShowcasePage";

const apiClientMock = vi.hoisted(() => ({
  getGalaxyShowcase: vi.fn(),
  getCustomizationOptions: vi.fn(),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: apiClientMock,
  useAuthStore: (
    selector: (state: { user: { id: string; displayName: string; grade: number } }) => unknown
  ) => selector({ user: { id: "stu-1", displayName: "Raka", grade: 1 } }),
}));

function entry(overrides: Partial<ShowcaseEntry> & Pick<ShowcaseEntry, "rank" | "maskedName" | "grade" | "starPoints" | "buddy">): ShowcaseEntry {
  return overrides;
}

const entriesByGrade: Record<number, ShowcaseEntry[]> = {
  1: [
    entry({
      rank: 1,
      maskedName: "Raka S.",
      grade: 1,
      starPoints: 68,
      buddy: {
        bodyShape: "star",
        colorHex: "#22D3EE",
        hornsStyle: "halo",
        eyesStyle: "starry",
        mouthStyle: "smile",
        adjective: "Cosmic",
        fullName: "Cosmic Raka",
        avatarPackId: "space_pets",
        avatarItemId: "astro_fox",
      },
    }),
    entry({
      rank: 2,
      maskedName: "Maya K.",
      grade: 1,
      starPoints: 52,
      buddy: {
        bodyShape: "round",
        colorHex: "#FBBF24",
        hornsStyle: "antennae",
        eyesStyle: "visor",
        mouthStyle: "grin",
        adjective: "Turbo",
        fullName: "Turbo Maya",
        avatarPackId: "mini_bots",
        avatarItemId: "beep_bot",
      },
    }),
  ],
  2: [
    entry({
      rank: 1,
      maskedName: "Siti R.",
      grade: 2,
      starPoints: 44,
      buddy: {
        bodyShape: "pear",
        colorHex: "#EC4899",
        hornsStyle: "comet_horns",
        eyesStyle: "bright",
        mouthStyle: "cat",
        adjective: "Nova",
        fullName: "Nova Siti",
        avatarPackId: "star_royals",
        avatarItemId: "aurora_knight",
      },
    }),
  ],
  3: [],
};

async function makeI18n(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["stories"],
    defaultNS: "stories",
  });
  return i18n;
}

async function waitForAssertion(assertion: () => void) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  throw lastError;
}

const mounted: Array<{ root: ReturnType<typeof createRoot>; container: HTMLDivElement; client: QueryClient }> = [];

async function mountPage(locale: "en" | "id") {
  const i18n = await makeI18n(locale);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const tree: ReactNode = (
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <GalaxyShowcasePage locale={locale} />
      </I18nextProvider>
    </QueryClientProvider>
  );
  await act(async () => {
    root.render(tree);
  });
  mounted.push({ root, container, client });
  return container;
}

async function clickButton(container: HTMLElement, label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.includes(label)
  );
  if (!button) {
    throw new Error(`button not found: ${label}`);
  }
  await act(async () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  apiClientMock.getCustomizationOptions.mockResolvedValue({ buddySaved: true });
  apiClientMock.getGalaxyShowcase.mockImplementation((grade: number) =>
    Promise.resolve({ entries: entriesByGrade[grade] ?? [] })
  );
});

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    await act(async () => {
      entry.root.unmount();
    });
    entry.container.remove();
    entry.client.clear();
  }
});

describe("GalaxyShowcasePage", () => {
  it.each(["en", "id"] as const)(
    "renders real eligible API entries, filters by grade and localizes labels in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      const container = await mountPage(locale);

      await waitForAssertion(() => {
        expect(apiClientMock.getGalaxyShowcase).toHaveBeenCalledWith(1);
        expect(container.textContent).toContain(t("showcase.title"));
        expect(container.textContent).toContain((locale === "id" ? "Raka Kosmik" : "Cosmic Raka"));
        expect(container.textContent).toContain("Raka S.");
        expect(container.querySelector('svg[role="img"]')?.getAttribute("aria-label")).toBe(locale === "id" ? "Raka Kosmik" : "Cosmic Raka");
        expect(container.textContent).toContain(t("showcase.rankLabel", { rank: 1 }));
        expect(container.textContent).toContain(t("showcase.spLabel", { sp: 68 }));
      });
      expect(container.textContent).toContain((locale === "id" ? "Maya Turbo" : "Turbo Maya"));
      expect(container.textContent).not.toContain("Ethan L.");
      expect(container.textContent).not.toContain("Zero S.");

      await clickButton(container, t("showcase.gradeFilter", { grade: 2 }));
      await waitForAssertion(() => {
        expect(apiClientMock.getGalaxyShowcase).toHaveBeenCalledWith(2);
        expect(container.textContent).toContain((locale === "id" ? "Siti Nova" : "Nova Siti"));
        expect(container.textContent).toContain("Siti R.");
      });
      expect(container.textContent).not.toContain((locale === "id" ? "Raka Kosmik" : "Cosmic Raka"));
    }
  );

  it.each(["en", "id"] as const)(
    "shows the localized empty state when no eligible creations exist in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      const container = await mountPage(locale);

      await waitForAssertion(() => {
        expect(apiClientMock.getGalaxyShowcase).toHaveBeenCalledWith(1);
        expect(container.textContent).toContain((locale === "id" ? "Raka Kosmik" : "Cosmic Raka"));
      });

      await clickButton(container, t("showcase.gradeFilter", { grade: 3 }));
      await waitForAssertion(() => {
        expect(apiClientMock.getGalaxyShowcase).toHaveBeenCalledWith(3);
        expect(container.textContent).toContain(t("showcase.empty"));
      });
      expect(container.textContent).not.toContain((locale === "id" ? "Raka Kosmik" : "Cosmic Raka"));
    }
  );
});
