// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import type { BrainGalaxyHub, MiniGameZone } from "@planetlogi/api-client";
import {
  generateFlexRound,
  generatePathfinderLevel,
  generateSpeedRound,
} from "@planetlogi/brain-games";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrainGalaxyPage } from "./BrainGalaxyPage";

const apiClientMock = vi.hoisted(() => ({
  getBrainGalaxyHub: vi.fn(),
  enterBrainGalaxyGame: vi.fn(),
  sendBrainGalaxyHeartbeat: vi.fn(),
  exitBrainGalaxySession: vi.fn(),
  submitBrainGalaxyScore: vi.fn(),
  me: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: apiClientMock,
}));

function makeZones(overrides: Partial<MiniGameZone>[] = []): MiniGameZone[] {
  const base: MiniGameZone[] = [
    {
      gameId: "orbit-pairs",
      zone: "MEMORY",
      title: "Orbit Pairs",
      description: "Match equivalent math pairs.",
      icon: "🪐",
      accentColor: "#22D3EE",
      entryCostAc: 1,
      unlockedToday: false,
      bestScore: 100,
    },
    {
      gameId: "rule-switcher",
      zone: "FLEXIBILITY",
      title: "Rule Switcher",
      description: "Switch between color and parity rules.",
      icon: "☄️",
      accentColor: "#818CF8",
      entryCostAc: 1,
      unlockedToday: true,
      bestScore: 45,
    },
    {
      gameId: "comet-blitz",
      zone: "SPEED",
      title: "Comet Blitz",
      description: "Pick the larger comet.",
      icon: "🌠",
      accentColor: "#FBBF24",
      entryCostAc: 1,
      unlockedToday: true,
      bestScore: 60,
    },
    {
      gameId: "balance-scale",
      zone: "PROBLEM_SOLVING",
      title: "Balance Scale",
      description: "Balance the weights.",
      icon: "⚖️",
      accentColor: "#34D399",
      entryCostAc: 1,
      unlockedToday: true,
      bestScore: 30,
    },
    {
      gameId: "star-pathfinder",
      zone: "ADVENTURE",
      title: "Star Pathfinder",
      description: "Pick 3 tiles that match the target.",
      icon: "🚀",
      accentColor: "#F472B6",
      entryCostAc: 1,
      unlockedToday: true,
      bestScore: 70,
    },
  ];
  return base.map((z, i) => ({ ...z, ...overrides[i] }));
}

function makeHub(overrides: Partial<BrainGalaxyHub> = {}): BrainGalaxyHub {
  return {
    localDate: "2026-12-29",
    isOpen: true,
    windowNotice: "Open 06:00–22:00",
    accountType: "INDIVIDUAL",
    idleTimeoutSec: 120,
    dailyCapSec: 1500,
    usedSec: 0,
    remainingSec: 1500,
    isLockedByTimer: false,
    zones: makeZones(),
    ...overrides,
  };
}

function makeI18n(locale: "en" | "id" = "en") {
  const i18n = createInstance();
  void i18n.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources,
    interpolation: { escapeValue: false },
  });
  return i18n;
}

function makeEnterResponse(zone: MiniGameZone, seed = 42) {
  return {
    sessionId: `sess-${zone.gameId}`,
    sessionDate: "2026-12-29",
    seed,
    idleTimeoutSec: 120,
    zone,
    heartbeat: {
      usedSec: 0,
      remainingSec: 1500,
      isLockedByTimer: false,
      currentIsOpen: true,
      currentUsedSec: 0,
      currentRemainingSec: 1500,
      currentLockedByTimer: false,
    },
  };
}

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

async function flushPromises() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function waitForText(el: HTMLElement, text: string) {
  for (let i = 0; i < 20; i++) {
    if ((el.textContent ?? "").includes(text)) return;
    await act(async () => {
      await Promise.resolve();
      if (vi.isFakeTimers()) {
        vi.advanceTimersByTime(0);
      } else {
        await new Promise((r) => setTimeout(r, 10));
      }
    });
  }
}

function findGameCardButton(el: HTMLElement, gameTitle: string): HTMLButtonElement {
  const heading = Array.from(el.querySelectorAll("h2")).find((h) =>
    (h.textContent ?? "").includes(gameTitle)
  );
  if (!heading) {
    throw new Error(`Game heading not found: ${gameTitle} in ${el.textContent}`);
  }
  const card = heading.parentElement?.parentElement;
  const btn = card?.querySelector("button");
  if (!btn) {
    throw new Error(`Game button not found for: ${gameTitle}`);
  }
  return btn;
}

async function renderPage(locale: "en" | "id" = "en") {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const i18n = makeI18n(locale);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>
          <BrainGalaxyPage locale={locale} />
        </I18nextProvider>
      </QueryClientProvider>
    );
  });
  await flushPromises();
  return container;
}

function findButton(el: HTMLElement, textIncludes: string): HTMLButtonElement | undefined {
  return Array.from(el.querySelectorAll("button")).find((btn) =>
    (btn.textContent ?? "").includes(textIncludes)
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  apiClientMock.getBrainGalaxyHub.mockResolvedValue(makeHub());
  apiClientMock.me.mockResolvedValue({ user: { id: "stu-1", astroCoins: 13 } });
  apiClientMock.sendBrainGalaxyHeartbeat.mockResolvedValue({
    usedSec: 10,
    remainingSec: 1490,
    isLockedByTimer: false,
    currentIsOpen: true,
    currentUsedSec: 10,
    currentRemainingSec: 1490,
    currentLockedByTimer: false,
  });
  apiClientMock.exitBrainGalaxySession.mockResolvedValue({
    usedSec: 10,
    remainingSec: 1490,
    isLockedByTimer: false,
    currentIsOpen: true,
    currentUsedSec: 10,
    currentRemainingSec: 1490,
    currentLockedByTimer: false,
  });
  apiClientMock.submitBrainGalaxyScore.mockResolvedValue({
    score: 15,
    bestScore: 45,
    isNewRecord: false,
  });
});

afterEach(() => {
  vi.useRealTimers();
  if (root) {
    act(() => {
      root.unmount();
    });
  }
  container?.remove();
});

describe("BrainGalaxyPage coin transparency and confirmation", () => {
  it("shows balance, clear price, and asks before calling enter API", async () => {
    const zones = makeZones();
    apiClientMock.enterBrainGalaxyGame.mockResolvedValue(makeEnterResponse(zones[0]!));

    const el = await renderPage("id");
    await waitForText(el, "13 AC");
    expect(el.textContent).toContain("13 AC");
    expect(el.textContent).toContain("Buka seharian: 1 Astro Coin");
    expect(el.textContent).toContain("Buka (1 koin)");
    expect(el.textContent).toContain("Main");

    const unlockBtn = findButton(el, "Buka (1 koin)");
    expect(unlockBtn).toBeTruthy();
    expect(unlockBtn?.disabled).toBe(false);

    await act(async () => {
      unlockBtn!.click();
    });
    expect(apiClientMock.enterBrainGalaxyGame).not.toHaveBeenCalled();

    const dialog = el.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain(
      "Buka Orbit Pairs seharian dengan 1 Astro Coin? Koinmu: 13."
    );

    const cancelBtn = findButton(dialog as HTMLElement, "Batal");
    await act(async () => {
      cancelBtn!.click();
    });
    expect(apiClientMock.enterBrainGalaxyGame).not.toHaveBeenCalled();
    expect(el.querySelector('[role="dialog"]')).toBeNull();

    // Re-open and confirm
    await act(async () => {
      findButton(el, "Buka (1 koin)")!.click();
    });
    const confirmBtn = findButton(el.querySelector('[role="dialog"]') as HTMLElement, "Buka (1 koin)");
    await act(async () => {
      confirmBtn!.click();
    });
    await flushPromises();
    expect(apiClientMock.enterBrainGalaxyGame).toHaveBeenCalledTimes(1);
    expect(apiClientMock.enterBrainGalaxyGame).toHaveBeenCalledWith("orbit-pairs", "id");
  });

  it("disables unlock button and explains why when coin balance is 0", async () => {
    apiClientMock.me.mockResolvedValue({ user: { id: "stu-1", astroCoins: 0 } });
    const el = await renderPage("id");
    await waitForText(el, "0 AC");

    expect(el.textContent).toContain("0 AC");
    const unlockBtn = findButton(el, "Buka (1 koin)");
    expect(unlockBtn?.disabled).toBe(true);
    expect(el.textContent).toContain("Selesaikan Daily Orbit untuk mendapat koin");

    // Unlocked game stays playable even with 0 coins
    const playBtn = findButton(el, "Main");
    expect(playBtn?.disabled).toBe(false);
  });
});

describe("BrainGalaxyPage while closed", () => {
  it.each([
    ["id", "2026-12-29", "Tutup. Buka lagi hari ini pukul 08.00."],
    ["id", "2026-12-30", "Tutup. Buka lagi besok pukul 08.00."],
    ["en", "2026-12-30", "Closed. Opens again tomorrow at 08:00."],
    ["id", undefined, "Sedang tutup."],
  ] as const)("says in %s when it opens again (%s)", async (locale, nextOpenDate, text) => {
    apiClientMock.me.mockResolvedValue({ user: { id: "stu-1", astroCoins: 43 } });
    apiClientMock.getBrainGalaxyHub.mockResolvedValue(
      makeHub({ isOpen: false, windowStart: "08:00", windowEnd: "18:00", nextOpenDate })
    );
    const el = await renderPage(locale);
    await waitForText(el, text);
    // Above the cards and on each of the five cards.
    expect(el.textContent!.split(text)).toHaveLength(7);
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>("button[aria-describedby]"));
    expect(buttons).toHaveLength(5);
    for (const button of buttons) {
      expect(button.disabled).toBe(true);
      expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe(text);
    }
  });
});

describe("BrainGalaxyPage round feedback and clock pause", () => {
  it("shows wrong feedback with rule reason and pauses clock in Rule Switcher", async () => {
    vi.useFakeTimers();
    const seed = 42;
    const zones = makeZones();
    const round0 = generateFlexRound(0, seed);
    apiClientMock.enterBrainGalaxyGame.mockResolvedValue(makeEnterResponse(zones[1]!, seed));

    const el = await renderPage("en");
    await waitForText(el, "Rule Switcher");
    const playBtn = findGameCardButton(el, "Rule Switcher");

    await act(async () => {
      playBtn.click();
    });
    await waitForText(el, "25:00");
    expect(el.textContent).toContain("25:00");

    // Intentionally pick the WRONG answer
    const wrongBtn = findButton(el, round0.expectedAccept ? "NO (Skip)" : "YES (Match)")!;
    await act(async () => {
      wrongBtn.click();
    });

    const status = el.querySelector('[role="status"]');
    expect(status).toBeTruthy();
    expect(status?.textContent).toContain("✗");
    expect(status?.textContent).toContain("Rule:");

    // Clock stands still during the 500ms feedback window
    await act(async () => {
      vi.advanceTimersByTime(499);
    });
    expect(el.textContent).toContain("25:00");
    expect(el.querySelector('[role="status"]')).toBeTruthy();

    // After feedback window closes, feedback disappears and next tick resumes countdown
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(el.querySelector('[role="status"]')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(el.textContent).toContain("24:59");

    // Submitting score sends only the single real move in order
    await act(async () => {
      findButton(el, "Save High Score")!.click();
    });
    await flushPromises();
    expect(apiClientMock.submitBrainGalaxyScore).toHaveBeenCalledWith("rule-switcher", {
      sessionId: "sess-rule-switcher",
      moves: [{ kind: "flex_answer", round: 0, accept: !round0.expectedAccept }],
    });
  });

  it("shows +20 and wrong evaluated values in Comet Blitz", async () => {
    vi.useFakeTimers();
    const seed = 42;
    const zones = makeZones();
    const round0 = generateSpeedRound(0, seed);
    apiClientMock.enterBrainGalaxyGame.mockResolvedValue(makeEnterResponse(zones[2]!, seed));

    const el = await renderPage("en");
    await waitForText(el, "Comet Blitz");
    const playBtn = findGameCardButton(el, "Comet Blitz");

    await act(async () => {
      playBtn.click();
    });
    await waitForText(el, round0.leftExpr);

    // Pick wrong comet first
    const wrongExpr = round0.winner === "left" ? round0.rightExpr : round0.leftExpr;
    await act(async () => {
      findButton(el, wrongExpr)!.click();
    });
    const wrongStatus = el.querySelector('[role="status"]');
    expect(wrongStatus?.textContent).toContain("✗");
    expect(wrongStatus?.textContent).toContain(`= ${round0.leftVal}`);
    expect(wrongStatus?.textContent).toContain(`= ${round0.rightVal}`);

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    // Pick winning comet on round 1
    const round1 = generateSpeedRound(1, seed);
    const winExpr = round1.winner === "left" ? round1.leftExpr : round1.rightExpr;
    await act(async () => {
      findButton(el, winExpr)!.click();
    });
    const rightStatus = el.querySelector('[role="status"]');
    expect(rightStatus?.textContent).toContain("✓");
    expect(rightStatus?.textContent).toContain("+20");
  });

  it("shows sum vs target, shakes once, and clears wrong 3-tile selection in Pathfinder", async () => {
    vi.useFakeTimers();
    const seed = 42;
    const zones = makeZones();
    const lvl0 = generatePathfinderLevel(0, seed);
    apiClientMock.enterBrainGalaxyGame.mockResolvedValue(makeEnterResponse(zones[4]!, seed));

    const el = await renderPage("en");
    await waitForText(el, "Star Pathfinder");
    const playBtn = findGameCardButton(el, "Star Pathfinder");

    await act(async () => {
      playBtn.click();
    });
    await waitForText(el, "(0/3)");

    // Pick indices 0, 1, 4 (wrong sum: target is 0 + 2 + 3)
    const tileButtons = Array.from(el.querySelectorAll("button")).filter((b) =>
      (b.textContent ?? "").includes("🚀")
    );
    const wrongIndices = [0, 1, 4];
    const wrongSum = wrongIndices.reduce((acc, i) => acc + lvl0.tiles[i]!, 0);
    expect(wrongSum).not.toBe(lvl0.targetSum);

    for (const idx of wrongIndices) {
      await act(async () => {
        tileButtons[idx]!.click();
      });
    }

    const status = el.querySelector('[role="status"]');
    expect(status?.textContent).toContain("✗");
    expect(status?.textContent).toContain(
      `${lvl0.tiles[0]} + ${lvl0.tiles[1]} + ${lvl0.tiles[4]} = ${wrongSum}, target ${lvl0.targetSum}`
    );
    expect(status?.className).toContain("planetlogi-shake");

    // After 500ms, selection clears so child isn't stuck
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(el.textContent).toContain("(0/3)");
  });

  it("omits shake class when prefers-reduced-motion is reduce", async () => {
    vi.useFakeTimers();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const seed = 42;
    const zones = makeZones();
    apiClientMock.enterBrainGalaxyGame.mockResolvedValue(makeEnterResponse(zones[4]!, seed));

    const el = await renderPage("en");
    await waitForText(el, "Star Pathfinder");
    const playBtn = findGameCardButton(el, "Star Pathfinder");

    await act(async () => {
      playBtn.click();
    });
    await waitForText(el, "(0/3)");

    const tileButtons = Array.from(el.querySelectorAll("button")).filter((b) =>
      (b.textContent ?? "").includes("🚀")
    );
    for (const idx of [0, 1, 4]) {
      await act(async () => {
        tileButtons[idx]!.click();
      });
    }

    const status = el.querySelector('[role="status"]');
    expect(status).toBeTruthy();
    expect(status?.className).not.toContain("planetlogi-shake");
  });
});
