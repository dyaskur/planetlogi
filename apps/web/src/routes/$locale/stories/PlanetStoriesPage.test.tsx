// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import { ApiError, type PlanetWorld, type StoryChapterViewer } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanetStoriesPage } from "./PlanetStoriesPage";

const apiClientMock = vi.hoisted(() => ({
  getStoryPlanets: vi.fn(),
  me: vi.fn(),
  refresh: vi.fn(),
  openStoryChapter: vi.fn(),
  unlockStoryChapter: vi.fn(),
  bookmarkStoryPage: vi.fn(),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: apiClientMock,
  useAuthStore: (
    selector: (state: { user: { id: string; displayName: string; grade: number } }) => unknown
  ) => selector({ user: { id: "stu-1", displayName: "Raka", grade: 1 } }),
}));

const authoredPages: Record<"en" | "id", string[]> = {
  en: [
    "Ali woke up beneath a soft green sky where every stone on Terra Pebble hummed like a tiny bell.",
    "Beside his cozy burrow lay a basket with 3 glowing pebbles, and his friend Pip rolled over 2 more.",
    "Page 3 authored English prose.",
  ],
  id: [
    "Ali terbangun di bawah langit hijau lembut, tempat setiap batu di Planet Kerikil berdenging seperti lonceng kecil.",
    "Di samping liangnya yang hangat ada keranjang berisi 3 kerikil bercahaya, lalu sahabatnya Pip menggelindingkan 2 lagi.",
    "Halaman 3 prosa Indonesia yang ditulis.",
  ],
};

function planetsFor(locale: "en" | "id", overrides: Partial<PlanetWorld["chapters"][number]>[] = []): PlanetWorld[] {
  const id = locale === "id";
  const chapters = [
    {
      code: "terra_pebble-ch0",
      index: 0,
      title: id ? "Bab Pembuka — Ali si Penjelajah Bintang" : "Opening Chapter — Ali the Star Explorer",
      unlockCostAc: 0,
      unlocked: true,
      lastPageRead: 1,
      pageCount: 20,
      completed: false,
    },
    {
      code: "terra_pebble-ch1",
      index: 1,
      title: id ? "Bab 1 — Orbit Rahasia Planet Kerikil" : "Chapter 1 — The Hidden Orbit of Terra Pebble",
      unlockCostAc: 20,
      unlocked: false,
      lastPageRead: 1,
      pageCount: 20,
      completed: false,
    },
  ].map((chapter, index) => ({ ...chapter, ...overrides[index] }));

  return [
    {
      grade: 1,
      code: "terra_pebble",
      name: id ? "Planet Kerikil" : "Terra Pebble",
      accentColor: "#10B981",
      chapters,
    },
  ];
}

function viewerFor(locale: "en" | "id", chapterCode: string, lastPageRead = 1): StoryChapterViewer {
  const id = locale === "id";
  return {
    planetCode: "terra_pebble",
    planetName: id ? "Planet Kerikil" : "Terra Pebble",
    chapterCode,
    title: id ? "Bab Pembuka — Ali si Penjelajah Bintang" : "Opening Chapter — Ali the Star Explorer",
    accentColor: "#10B981",
    lastPageRead,
    completed: lastPageRead >= 20,
    pages: Array.from({ length: 20 }, (_, index) => ({
      page: index + 1,
      sceneTheme: `terra_pebble_scene_${(index % 4) + 1}`,
      text: authoredPages[locale][index] ?? `authored page ${index + 1}`,
    })),
  };
}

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

function findButton(container: HTMLElement, label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.includes(label)
  );
  if (!button) {
    throw new Error(`button not found: ${label}`);
  }
  return button;
}

async function clickButton(container: HTMLElement, label: string) {
  const button = findButton(container, label);
  await act(async () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const mounted: Array<{ root: ReturnType<typeof createRoot>; container: HTMLDivElement; client: QueryClient }> = [];

async function mountPage(locale: "en" | "id") {
  const i18n = await makeI18n(locale);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const tree: ReactNode = (
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <PlanetStoriesPage locale={locale} />
      </I18nextProvider>
    </QueryClientProvider>
  );
  await act(async () => {
    root.render(tree);
  });
  mounted.push({ root, container, client });
  return { container, client, root, i18n };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  apiClientMock.bookmarkStoryPage.mockResolvedValue({ ok: true });
  apiClientMock.me.mockResolvedValue({ user: { astroCoins: 43 } });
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

describe("PlanetStoriesPage", () => {
  it("ignores an older open after a different chapter is unlocked", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    let resolveOpen!: (v: StoryChapterViewer) => void;
    apiClientMock.openStoryChapter.mockReturnValueOnce(new Promise(resolve => { resolveOpen = resolve; }));
    apiClientMock.unlockStoryChapter.mockResolvedValueOnce({ ...viewerFor("en", "terra_pebble-ch1"), title: "Unlocked chapter" });
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false));
    await clickButton(container, "Unlock chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlocked chapter"));
    await act(async () => { resolveOpen(viewerFor("en", "terra_pebble-ch0")); });
    expect(container.textContent).toContain("Unlocked chapter");
  });

  it("clears a pending open when leaving during locale loading", async () => {
    apiClientMock.getStoryPlanets.mockImplementation(async (loc: "en" | "id") => ({ planets: planetsFor(loc, [{}, { unlocked: true }]) }));
    let rejectNext!: (e: Error) => void;
    apiClientMock.openStoryChapter.mockImplementation((code: string, loc: "en" | "id") => code.endsWith("ch1") ? new Promise((_resolve, reject) => { rejectNext = reject; }) : loc === "id" ? new Promise(() => {}) : Promise.resolve(viewerFor(loc, code)));
    const { container, root, client, i18n } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    await clickButton(container, "20");
    await waitForAssertion(() => expect(findButton(container, "Next chapter").disabled).toBe(false));
    await clickButton(container, "Next chapter");
    await act(async () => { await i18n.changeLanguage("id"); root.render(<QueryClientProvider client={client}><I18nextProvider i18n={i18n}><PlanetStoriesPage locale="id" /></I18nextProvider></QueryClientProvider>); });
    await clickButton(container, resources.id.stories.stories.backToWorlds);
    await act(async () => { rejectNext(new Error("offline")); });
    expect(container.textContent).not.toContain(resources.id.stories.stories.openError);
    expect(container.textContent).not.toContain(resources.id.stories.stories.retry);
  });

  it.each(["open", "unlock"])("loads the selected locale after a pending %s", async (mode) => {
    apiClientMock.getStoryPlanets.mockImplementation(async (loc: "en" | "id") => ({ planets: planetsFor(loc) }));
    let resolveRequest!: (v: StoryChapterViewer) => void;
    const pending = new Promise<StoryChapterViewer>(resolve => { resolveRequest = resolve; });
    apiClientMock.openStoryChapter.mockImplementation((code: string, loc: "en" | "id") => mode === "open" && loc === "en" ? pending : Promise.resolve(viewerFor(loc, code)));
    apiClientMock.unlockStoryChapter.mockReturnValue(pending);
    const { container, root, client, i18n } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    if (mode === "open") await clickButton(container, "Read Chapter");
    else { await clickButton(container, "Unlock (20 AC)"); await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false)); await clickButton(container, "Unlock chapter"); }
    await act(async () => { await i18n.changeLanguage("id"); root.render(<QueryClientProvider client={client}><I18nextProvider i18n={i18n}><PlanetStoriesPage locale="id" /></I18nextProvider></QueryClientProvider>); });
    await act(async () => { resolveRequest(viewerFor("en", mode === "open" ? "terra_pebble-ch0" : "terra_pebble-ch1")); });
    await waitForAssertion(() => expect(container.textContent).toContain(authoredPages.id[0]!));
    expect(container.textContent).not.toContain(authoredPages.en[0]!);
  });

  it("ignores a late next chapter response after leaving", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en", [{}, { unlocked: true }]) });
    let resolveNext!: (v: StoryChapterViewer) => void;
    apiClientMock.openStoryChapter.mockImplementation((code: string, loc: "en" | "id") => code.endsWith("ch1") ? new Promise(resolve => { resolveNext = resolve; }) : Promise.resolve(viewerFor(loc, code)));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    await clickButton(container, "20");
    await waitForAssertion(() => expect(findButton(container, "Next chapter").disabled).toBe(false));
    await clickButton(container, "Next chapter");
    await clickButton(container, "Back to Planet Worlds");
    await act(async () => { resolveNext(viewerFor("en", "terra_pebble-ch1")); });
    expect(container.textContent).toContain("Chapter Timeline");
    expect(container.textContent).not.toContain("Page 1 of 20");
  });

  it("keeps final-save retry available during locale loading", async () => {
    apiClientMock.getStoryPlanets.mockImplementation(async (loc: "en" | "id") => ({ planets: planetsFor(loc) }));
    apiClientMock.openStoryChapter.mockImplementation((code: string, loc: "en" | "id") => loc === "id" ? new Promise(() => {}) : Promise.resolve(viewerFor(loc, code)));
    apiClientMock.bookmarkStoryPage.mockRejectedValueOnce(new Error("offline"));
    const { container, root, client, i18n } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    await clickButton(container, "20");
    await waitForAssertion(() => expect(container.textContent).toContain("couldn't save your page"));
    await act(async () => { await i18n.changeLanguage("id"); root.render(<QueryClientProvider client={client}><I18nextProvider i18n={i18n}><PlanetStoriesPage locale="id" /></I18nextProvider></QueryClientProvider>); });
    await waitForAssertion(() => expect(container.textContent).toContain(resources.id.stories.stories.bookmarkError));
    expect(findButton(container, resources.id.stories.stories.backToWorlds).disabled).toBe(true);
    expect(findButton(container, resources.id.stories.stories.retry).disabled).toBe(false);
  });

  it.each(["success", "lost response"])("refreshes the balance after a canceled unlock: %s", async (outcome) => {
    const worlds = planetsFor("en");
    worlds[0]!.chapters.push({ ...worlds[0]!.chapters[1]!, code: "terra_pebble-ch2", title: "Chapter 2", unlockCostAc: 25 });
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: worlds });
    let balance = 43;
    apiClientMock.me.mockImplementation(async () => ({ user: { astroCoins: balance } }));
    let settle!: () => void;
    apiClientMock.unlockStoryChapter.mockReturnValueOnce(new Promise((resolve, reject) => { settle = () => { balance = 23; worlds[0]!.chapters[1]!.unlocked = true; if (outcome === "success") resolve(viewerFor("en", "terra_pebble-ch1")); else reject(new Error("lost response")); }; }));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false));
    await clickButton(container, "Unlock chapter");
    await clickButton(container, "Cancel");
    await clickButton(container, "Unlock (25 AC)");
    await waitForAssertion(() => expect(container.textContent).toContain("Your coins: 43 AC"));
    await act(async () => { settle(); });
    await waitForAssertion(() => expect(container.textContent).toContain("2 more AC"));
    expect(findButton(container, "Unlock chapter").disabled).toBe(true);
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Chapter 2");
  });

  it("does not retry a confirmed insufficient-funds response with a low balance", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    apiClientMock.me.mockResolvedValueOnce({ user: { astroCoins: 43 } }).mockResolvedValue({ user: { astroCoins: 5 } });
    apiClientMock.unlockStoryChapter.mockRejectedValueOnce(new ApiError(400, "insufficient funds"));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false));
    await clickButton(container, "Unlock chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("15 more AC"));
    expect(findButton(container, "Unlock chapter").disabled).toBe(true);
    expect(apiClientMock.unlockStoryChapter).toHaveBeenCalledTimes(1);
  });

  it("ignores a canceled chapter recovery after another dialog opens", async () => {
    const worlds = planetsFor("en");
    worlds[0]!.chapters.push({ ...worlds[0]!.chapters[1]!, code: "terra_pebble-ch2", title: "Chapter 2", unlockCostAc: 25 });
    let rejectUnlock!: (reason: Error) => void;
    apiClientMock.unlockStoryChapter.mockReturnValueOnce(new Promise((_, reject) => { rejectUnlock = reject; }));
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: worlds });
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false));
    await clickButton(container, "Unlock chapter");
    await clickButton(container, "Cancel");
    await clickButton(container, "Unlock (25 AC)");
    worlds[0]!.chapters[1]!.unlocked = true;
    await act(async () => { rejectUnlock(new Error("lost response")); });
    await waitForAssertion(() => expect(container.textContent).toContain("Chapter 2"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Chapter 2");
    expect(apiClientMock.openStoryChapter).not.toHaveBeenCalled();
  });

  it("turns narration off across EN to ID to EN switches", async () => {
    apiClientMock.getStoryPlanets.mockImplementation(async (locale: "en" | "id") => ({ planets: planetsFor(locale) }));
    apiClientMock.openStoryChapter.mockImplementation(async (code: string, locale: "en" | "id") => viewerFor(locale, code));
    const { container, root, client, i18n } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Aloud: OFF"));
    await clickButton(container, "Read Aloud: OFF");
    expect(container.textContent).toContain("Read Aloud: ON");
    for (const locale of ["id", "en"] as const) {
      await act(async () => {
        await i18n.changeLanguage(locale);
        root.render(<QueryClientProvider client={client}><I18nextProvider i18n={i18n}><PlanetStoriesPage locale={locale} /></I18nextProvider></QueryClientProvider>);
      });
      await waitForAssertion(() => expect(container.textContent).toContain(resources[locale].stories.stories.ttsOff));
      expect(container.textContent).not.toContain(resources[locale].stories.stories.ttsOn);
    }
  });

  it("clears a failed open when another chapter opens", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en", [{}, { unlocked: true }]) });
    apiClientMock.openStoryChapter.mockRejectedValueOnce(new Error("offline")).mockImplementation(async (code: string, locale: "en" | "id") => viewerFor(locale, code));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain(resources.en.stories.stories.openError));
    const buttons = Array.from(container.querySelectorAll("button")).filter(b => b.textContent?.includes("Read Chapter"));
    await act(async () => { buttons[1]!.click(); });
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    expect(container.textContent).not.toContain(resources.en.stories.stories.openError);
  });

  it("clears a failed bookmark when moving to another chapter", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en", [{}, { unlocked: true }]) });
    apiClientMock.openStoryChapter.mockImplementation(async (code: string, locale: "en" | "id") => viewerFor(locale, code));
    apiClientMock.bookmarkStoryPage.mockRejectedValueOnce(new Error("offline"));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    await clickButton(container, "Next Page");
    await waitForAssertion(() => expect(container.textContent).toContain(resources.en.stories.stories.bookmarkError));
    await clickButton(container, "Back to Planet Worlds");
    const buttons = Array.from(container.querySelectorAll("button")).filter(b => b.textContent?.includes("Read Chapter"));
    await act(async () => { buttons[1]!.click(); });
    await waitForAssertion(() => expect(apiClientMock.openStoryChapter).toHaveBeenCalledWith("terra_pebble-ch1", "en"));
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    expect(container.textContent).not.toContain(resources.en.stories.stories.bookmarkError);
  });

  it("refreshes an expired session when loading the unlock balance", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    apiClientMock.me.mockRejectedValueOnce(new ApiError(401, "expired"));
    apiClientMock.refresh.mockResolvedValueOnce({ user: { astroCoins: 43 } });
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(container.textContent).toContain("Your coins: 43 AC"));
    expect(apiClientMock.refresh).toHaveBeenCalledOnce();
  });

  it("shows the insufficient coins message for the API error", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    apiClientMock.unlockStoryChapter.mockRejectedValueOnce(new ApiError(400, "insufficient funds"));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false));
    await clickButton(container, "Unlock chapter");
    const i18n = await makeI18n("en");
    await waitForAssertion(() => expect(container.textContent).toContain(i18n.t("stories.insufficient")));
  });

  it("recovers an unlock whose response was lost after the server committed", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValueOnce({ planets: planetsFor("en") }).mockResolvedValue({ planets: planetsFor("en", [{}, { unlocked: true }]) });
    apiClientMock.unlockStoryChapter.mockRejectedValueOnce(new Error("offline"));
    apiClientMock.openStoryChapter.mockResolvedValue(viewerFor("en", "terra_pebble-ch1"));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(findButton(container, "Unlock chapter").disabled).toBe(false));
    await clickButton(container, "Unlock chapter");
    await waitForAssertion(() => expect(apiClientMock.openStoryChapter).toHaveBeenCalledWith("terra_pebble-ch1", "en"));
  });

  it("requires a successful final bookmark before replay", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    apiClientMock.openStoryChapter.mockImplementation(async (code: string, locale: "en" | "id") => viewerFor(locale, code));
    apiClientMock.bookmarkStoryPage.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true });
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    await clickButton(container, "20");
    await waitForAssertion(() => expect(container.textContent).toContain("couldn't save your page"));
    expect(findButton(container, "Read again from the beginning").disabled).toBe(true);
    await clickButton(container, "Try again");
    await waitForAssertion(() => expect(findButton(container, "Read again from the beginning").disabled).toBe(false));
    await clickButton(container, "Read again from the beginning");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    expect(apiClientMock.bookmarkStoryPage.mock.calls.map((call: unknown[]) => call[1])).toEqual([20, 20, 1]);
  });

  it("keeps the ending when the next chapter unlock is canceled", async () => {
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    apiClientMock.openStoryChapter.mockImplementation(async (code: string, locale: "en" | "id") => viewerFor(locale, code));
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 1 of 20"));
    await clickButton(container, "20");
    await clickButton(container, "Next chapter");
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" })); });
    await waitForAssertion(() => expect(container.textContent).toContain("Your coins"));
    await clickButton(container, "Cancel");
    expect(container.textContent).toContain("Page 20 of 20");
    expect(container.textContent).toContain("The End");
    expect(apiClientMock.unlockStoryChapter).not.toHaveBeenCalled();
  });

  it("reloads the chapter in the new language while keeping the page", async () => {
    apiClientMock.getStoryPlanets.mockImplementation(async (locale: "en" | "id") => ({ planets: planetsFor(locale) }));
    apiClientMock.openStoryChapter.mockImplementation(async (code: string, locale: "en" | "id") => viewerFor(locale, code, 7));
    const { container, root, client, i18n } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Read Chapter"));
    await clickButton(container, "Read Chapter");
    await waitForAssertion(() => expect(container.textContent).toContain("Page 7 of 20"));
    await clickButton(container, "10");
    await waitForAssertion(() => {
      expect(container.textContent).toContain("Page 10 of 20");
      expect(apiClientMock.bookmarkStoryPage).toHaveBeenCalledExactlyOnceWith("terra_pebble-ch0", 10);
    });
    await act(async () => {
      await i18n.changeLanguage("id");
      root.render(<QueryClientProvider client={client}><I18nextProvider i18n={i18n}><PlanetStoriesPage locale="id" /></I18nextProvider></QueryClientProvider>);
    });
    await waitForAssertion(() => {
      expect(apiClientMock.openStoryChapter).toHaveBeenCalledWith("terra_pebble-ch0", "id");
      expect(container.textContent).toContain("Halaman 10 dari 20");
      expect(container.textContent).toContain("Planet Kerikil");
      expect(apiClientMock.bookmarkStoryPage).toHaveBeenCalledExactlyOnceWith("terra_pebble-ch0", 10);
    });
  });

  it("does not allow a purchase when the balance is too low", async () => {
    apiClientMock.me.mockResolvedValue({ user: { astroCoins: 5 } });
    apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor("en") });
    const { container } = await mountPage("en");
    await waitForAssertion(() => expect(container.textContent).toContain("Unlock (20 AC)"));
    await clickButton(container, "Unlock (20 AC)");
    await waitForAssertion(() => expect(container.textContent).toContain("15 more AC"));
    expect(findButton(container, "Unlock chapter").disabled).toBe(true);
    expect(apiClientMock.unlockStoryChapter).not.toHaveBeenCalled();
  });

  it.each(["en", "id"] as const)(
    "renders authored bilingual content, localizes labels and saves bookmarks in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      const planets = planetsFor(locale);
      apiClientMock.getStoryPlanets.mockResolvedValue({ planets });
      apiClientMock.openStoryChapter.mockResolvedValue(viewerFor(locale, "terra_pebble-ch0"));

      const { container } = await mountPage(locale);

      await waitForAssertion(() => {
        expect(container.textContent).toContain(t("stories.title"));
        expect(container.textContent).toContain(planets[0]!.name);
        expect(container.textContent).toContain(planets[0]!.chapters[0]!.title);
        expect(container.textContent).toContain(planets[0]!.chapters[1]!.title);
      });
      expect(container.textContent).toContain(t("stories.readAction"));
      expect(container.textContent).toContain(t("stories.unlockAction", { cost: 20 }));
      expect(apiClientMock.getStoryPlanets).toHaveBeenCalledWith(locale);

      await clickButton(container, t("stories.readAction"));
      await waitForAssertion(() => {
        expect(apiClientMock.openStoryChapter).toHaveBeenCalledWith("terra_pebble-ch0", locale);
        expect(container.textContent).toContain(authoredPages[locale][0]!);
      });
      expect(container.textContent).toContain(t("stories.pageOf", { current: 1, total: 20 }));

      await clickButton(container, t("stories.nextPage"));
      await waitForAssertion(() => {
        expect(apiClientMock.bookmarkStoryPage).toHaveBeenCalledWith("terra_pebble-ch0", 2);
        expect(container.textContent).toContain(authoredPages[locale][1]!);
      });
      expect(container.textContent).toContain(t("stories.pageOf", { current: 2, total: 20 }));
    }
  );

  it.each(["en", "id"] as const)(
    "keeps locked chapters behind the 20 AC unlock flow and localizes failures in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor(locale) });
      apiClientMock.unlockStoryChapter.mockRejectedValue(new Error("insufficient funds"));

      const { container } = await mountPage(locale);
      await waitForAssertion(() => {
        expect(container.textContent).toContain(t("stories.unlockAction", { cost: 20 }));
      });
      const readButtons = Array.from(container.querySelectorAll("button")).filter((button) =>
        button.textContent?.includes(t("stories.readAction"))
      );
      expect(readButtons).toHaveLength(1);

      await clickButton(container, t("stories.unlockAction", { cost: 20 }));
      await waitForAssertion(() => expect(container.textContent).toContain(t("stories.confirmBalance", { balance: 43, remaining: 23 })));
      expect(apiClientMock.unlockStoryChapter).not.toHaveBeenCalled();
      await clickButton(container, t("stories.confirmUnlock"));
      await waitForAssertion(() => {
        expect(apiClientMock.unlockStoryChapter).toHaveBeenCalledWith("terra_pebble-ch1", locale);
        expect(container.textContent).toContain(t("stories.unlockFailed"));
      });
      expect(apiClientMock.openStoryChapter).not.toHaveBeenCalled();
      expect(apiClientMock.bookmarkStoryPage).not.toHaveBeenCalled();
    }
  );

  it.each(["en", "id"] as const)(
    "unlocks a locked chapter for 20 AC and opens authored content in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor(locale) });
      apiClientMock.unlockStoryChapter.mockResolvedValue(viewerFor(locale, "terra_pebble-ch1", 1));

      const { container } = await mountPage(locale);
      await waitForAssertion(() => {
        expect(container.textContent).toContain(t("stories.unlockAction", { cost: 20 }));
      });

      await clickButton(container, t("stories.unlockAction", { cost: 20 }));
      await waitForAssertion(() => expect(container.textContent).toContain(t("stories.confirmBalance", { balance: 43, remaining: 23 })));
      expect(apiClientMock.unlockStoryChapter).not.toHaveBeenCalled();
      await clickButton(container, t("stories.confirmUnlock"));
      await waitForAssertion(() => {
        expect(apiClientMock.unlockStoryChapter).toHaveBeenCalledWith("terra_pebble-ch1", locale);
        expect(container.textContent).toContain(authoredPages[locale][0]!);
        expect(container.textContent).toContain(t("stories.pageOf", { current: 1, total: 20 }));
      });
      expect(apiClientMock.openStoryChapter).not.toHaveBeenCalled();
    }
  );

  it.each(["en", "id"] as const)(
    "opens an unlocked chapter at the server bookmark from the unlock callback in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      apiClientMock.getStoryPlanets.mockResolvedValue({ planets: planetsFor(locale) });
      apiClientMock.unlockStoryChapter.mockResolvedValue(viewerFor(locale, "terra_pebble-ch1", 7));

      const { container } = await mountPage(locale);
      await waitForAssertion(() => {
        expect(container.textContent).toContain(t("stories.unlockAction", { cost: 20 }));
      });

      await clickButton(container, t("stories.unlockAction", { cost: 20 }));
      await waitForAssertion(() => expect(container.textContent).toContain(t("stories.confirmBalance", { balance: 43, remaining: 23 })));
      expect(apiClientMock.unlockStoryChapter).not.toHaveBeenCalled();
      await clickButton(container, t("stories.confirmUnlock"));
      await waitForAssertion(() => {
        expect(apiClientMock.unlockStoryChapter).toHaveBeenCalledWith("terra_pebble-ch1", locale);
        expect(container.textContent).toContain(t("stories.pageOf", { current: 7, total: 20 }));
        expect(container.textContent).toContain("authored page 7");
      });
      expect(apiClientMock.openStoryChapter).not.toHaveBeenCalled();
    }
  );

  it.each(["en", "id"] as const)(
    "resumes a saved chapter bookmark after unlocking in %s",
    async (locale) => {
      const i18n = await makeI18n(locale);
      const t = i18n.t.bind(i18n);
      apiClientMock.getStoryPlanets.mockResolvedValue({
        planets: planetsFor(locale, [
          {},
          { unlocked: true, lastPageRead: 7 },
        ]),
      });
      apiClientMock.openStoryChapter.mockResolvedValue(viewerFor(locale, "terra_pebble-ch1", 7));

      const { container } = await mountPage(locale);
      await waitForAssertion(() => {
        expect(container.textContent).toContain(t("stories.continuePage", { page: 7, total: 20 }));
      });

      await clickButton(container, t("stories.continuePage", { page: 7, total: 20 }));
      await waitForAssertion(() => {
        expect(apiClientMock.openStoryChapter).toHaveBeenCalledWith("terra_pebble-ch1", locale);
        expect(container.textContent).toContain(t("stories.pageOf", { current: 7, total: 20 }));
        expect(container.textContent).toContain(`authored page 7`);
      });
    }
  );
});
