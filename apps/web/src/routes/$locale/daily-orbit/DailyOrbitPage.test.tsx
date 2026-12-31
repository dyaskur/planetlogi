// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources, type Locale } from "@planetlogi/i18n";
import type { DailyOrbitSession, DailyOrbitSlot } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import {
  DailyOrbitPage,
  findFirstPendingSlot,
  findNextPendingSlot,
} from "./DailyOrbitPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

function stageFor(idx: number): { stageName: string; nodeShape: "circle" | "hexagon" | "star"; rewardSp: number } {
  if (idx <= 3) return { stageName: "Launchpad Warmup", nodeShape: "circle", rewardSp: 1 };
  if (idx <= 5) return { stageName: "Asteroid Hop", nodeShape: "circle", rewardSp: 1 };
  if (idx <= 8) return { stageName: "Nebula Push", nodeShape: "hexagon", rewardSp: 2 };
  return { stageName: "Supernova Finale", nodeShape: "star", rewardSp: 3 };
}

function makeSlot(index: number, status: DailyOrbitSlot["status"]): DailyOrbitSlot {
  const { stageName, nodeShape, rewardSp } = stageFor(index);
  return {
    index,
    stageName,
    nodeShape,
    rewardSp,
    status,
    earnedSp: status === "CORRECT" ? rewardSp : 0,
    question: {
      id: `q-${index}`,
      templateCode: `tpl-${index}`,
      seed: 100 + index,
      grade: 2,
      skillCode: `skill-${index}`,
      skillName: `Skill ${index}`,
      curriculumCode: "SINGAPORE_MOE",
      difficulty: 1,
      inputType: "single_numeric",
      locale: "en",
      stem: `What is ${index} + ${index}?`,
      ttsText: `What is ${index} plus ${index}?`,
      hints: [],
      parts: [{ key: "ans", label: "Answer" }],
    },
    submittedAnswer: status === "PENDING" ? undefined : { ans: status === "CORRECT" ? String(index * 2) : "0" },
    workedSolution:
      status === "PENDING"
        ? undefined
        : {
            correctAnswers: { ans: String(index * 2) },
            steps: [{ text: `${index} + ${index} = ${index * 2}` }],
          },
  };
}

function makeSession(statuses: DailyOrbitSlot["status"][]): DailyOrbitSession {
  const slots = statuses.map((st, i) => makeSlot(i + 1, st));
  const correctCount = slots.filter((s) => s.status === "CORRECT").length;
  const completedCount = slots.filter((s) => s.status !== "PENDING").length;
  const totalSpEarned = slots.reduce((sum, s) => sum + s.earnedSp, 0);
  return {
    localDate: "2026-12-29",
    isOpen: true,
    tier: "ELEMENTARY",
    unlockedTiers: ["ELEMENTARY"],
    activeCurricula: ["SINGAPORE_MOE"],
    changeQuestionUsed: 0,
    changeQuestionLimit: 3,
    correctCount,
    completedCount,
    totalSpEarned,
    completionBonusAwarded: completedCount === 10,
    todaySpBreakdown: {
      dailyOrbit: totalSpEarned,
      starDuels: 0,
      sundayMeteor: 0,
      totalToday: totalSpEarned,
    },
    slots,
  };
}

async function flushPromises() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderDailyOrbit(locale: Locale, session: DailyOrbitSession) {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({
    id: "student-1",
    role: "STUDENT",
    displayName: "Bintang",
    preferredLocale: locale,
    timezone: "Asia/Jakarta",
    grade: 2,
  } as User);

  vi.spyOn(apiClient, "getDailyOrbitToday").mockResolvedValue(session);
  vi.spyOn(apiClient, "getCurricula").mockResolvedValue({
    curricula: [
      { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "", skillCount: 5 },
      {
        code: "EXPLORER_SERIES",
        name: locale === "id" ? "Seri Eksplorasi Dunia Nyata" : "Real-World Explorer Series",
        description: "",
        skillCount: 4,
      },
    ],
  });
  vi.spyOn(apiClient, "getStreakStatus").mockResolvedValue({
    currentStreak: 4,
    longestStreak: 7,
    cryoShields: 1,
    maxCryoShields: 3,
    novaPetStage: 2,
    todayCorrectCount: session.correctCount,
    dailyMilestoneTarget: 5,
    reminderEnabled: false,
    reminderTimeLocal: "19:00",
  });

  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources,
    interpolation: { escapeValue: false },
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <DailyOrbitPage locale={locale} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  await flushPromises();
  return container;
}

describe("DailyOrbitPage helpers", () => {
  it("finds the first pending slot or returns null when all answered", () => {
    const withPending = makeSession([
      "CORRECT",
      "WRONG",
      "SKIPPED",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
    ]);
    expect(findFirstPendingSlot(withPending.slots)).toBe(4);

    const allDone = makeSession(Array(10).fill("CORRECT"));
    expect(findFirstPendingSlot(allDone.slots)).toBeNull();
  });

  it("finds the next pending slot after current and wraps around", () => {
    const slots = makeSession([
      "CORRECT",
      "PENDING",
      "CORRECT",
      "WRONG",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "WRONG",
      "CORRECT",
      "CORRECT",
    ]).slots;
    // From Q8, wraps around to Q2.
    expect(findNextPendingSlot(slots, 8)).toBe(2);
    // From Q2, no other pending slot remains.
    expect(findNextPendingSlot(slots, 2)).toBeNull();
  });
});

describe("DailyOrbitPage", () => {
  it("opens on the first pending slot after loading and sets aria-current", async () => {
    const session = makeSession([
      "CORRECT",
      "WRONG",
      "SKIPPED",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
    ]);
    const container = await renderDailyOrbit("en", session);

    expect(container.textContent).toContain("What is 4 + 4?");
    const q4 = container.querySelector('button[aria-label="Question 4, unanswered, 1 SP"]');
    expect(q4?.getAttribute("aria-current")).toBe("step");
  });

  it("exposes accessible labels for all four slot states (pending, correct, incorrect, skipped)", async () => {
    const session = makeSession([
      "CORRECT",
      "WRONG",
      "SKIPPED",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
      "PENDING",
    ]);
    const container = await renderDailyOrbit("id", session);

    expect(container.querySelector('button[aria-label="Soal 1, benar, 1 SP"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Soal 2, salah, 1 SP"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Soal 3, dilewati, 1 SP"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Soal 4, belum dijawab, 1 SP"]')).not.toBeNull();
  });

  it.each([
    ["en", "2026-12-29", "Opens today at 06:00."],
    ["en", "2026-12-30", "Opens tomorrow at 06:00."],
    ["id", "2026-12-29", "Buka hari ini pukul 06.00."],
    ["id", "2026-12-30", "Buka besok pukul 06.00."],
  ] as const)("names the next opening while closed (%s, %s)", async (locale, nextOpenDate, text) => {
    await renderDailyOrbit(locale, { ...makeSession(["PENDING"]), isOpen: false, nextOpenDate, nextOpenTime: "06:00" });
    expect(document.body.textContent).toContain(text);
  });

  it("shows summary when all 10 questions are answered and links to practice weak skill", async () => {
    const session = makeSession([
      "CORRECT",
      "CORRECT",
      "WRONG",
      "CORRECT",
      "CORRECT",
      "WRONG",
      "CORRECT",
      "SKIPPED",
      "CORRECT",
      "CORRECT",
    ]);
    const container = await renderDailyOrbit("id", session);
    await flushPromises();

    const summary = container.querySelector('[data-testid="daily-orbit-summary"]');
    expect(summary).not.toBeNull();
    expect(summary?.textContent).toContain("7 dari 10 benar");
    expect(summary?.textContent).toContain("+5 Koin Astro");
    expect(summary?.textContent).toContain("4 hari");
    expect(summary?.textContent).toContain("Lihat Pembahasan");
    expect(summary?.textContent).toContain("Besok pukul 06.00 waktu lokal");

    const practiceLink = summary?.querySelector('a[href="/id/training?grade=2&skill=skill-3"]');
    expect(practiceLink).not.toBeNull();
    expect(practiceLink?.textContent).toContain("Latih 10 soal");
  });

  it("advances to the next pending slot after an answer and wraps to See Results when done", async () => {
    const initial = makeSession([
      "CORRECT",
      "PENDING",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "PENDING",
      "CORRECT",
      "CORRECT",
    ]);
    const afterAnswer = makeSession([
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "CORRECT",
      "PENDING",
      "CORRECT",
      "CORRECT",
    ]);
    const container = await renderDailyOrbit("en", initial);
    const submitSpy = vi.spyOn(apiClient, "submitDailyOrbit").mockResolvedValue({
      slot: afterAnswer.slots[1]!,
      session: afterAnswer,
    });

    // Starts at Q2 (first pending).
    expect(container.textContent).toContain("What is 2 + 2?");
    const input = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "4");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(submitSpy).toHaveBeenCalledTimes(1);

    // Next goes to Q8 (next pending slot).
    const nextBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Next")
    );
    expect(nextBtn).toBeDefined();
    await act(async () => {
      nextBtn?.click();
    });
    expect(container.textContent).toContain("What is 8 + 8?");

    // Answering the last pending slot switches Next to "See Results" and opens summary.
    const allDone = makeSession(Array(10).fill("CORRECT"));
    submitSpy.mockResolvedValueOnce({
      slot: allDone.slots[7]!,
      session: allDone,
    });
    const q8Input = container.querySelector("input") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(q8Input, "16");
      q8Input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const q8Form = container.querySelector("form") as HTMLFormElement;
    await act(async () => {
      q8Form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    const seeResultsBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("See Results")
    );
    expect(seeResultsBtn).toBeDefined();
    await act(async () => {
      seeResultsBtn?.click();
    });
    expect(container.querySelector('[data-testid="daily-orbit-summary"]')).not.toBeNull();
  });

  it("loads curricula from API, includes Explorer Series, and disables unchecking the last one", async () => {
    const session = makeSession(Array(10).fill("PENDING"));
    const container = await renderDailyOrbit("id", session);

    const curriculaBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Filter Kurikulum")
    );
    await act(async () => {
      curriculaBtn?.click();
    });
    await flushPromises();

    expect(container.textContent).toContain("Seri Eksplorasi Dunia Nyata");
    expect(container.textContent).toContain("Pilih minimal satu");
    const checkboxes = Array.from(container.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
    const singaporeBox = checkboxes.find((cb) => cb.checked);
    expect(singaporeBox?.disabled).toBe(true);

    // Pressing Escape closes the menu.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(container.textContent).not.toContain("Pilih minimal satu");
  });

  it("says when a small curriculum was filled up from the others", async () => {
    const session = makeSession(Array(10).fill("PENDING"));
    const note = "Sebagian soal diambil dari kurikulum lain";
    expect((await renderDailyOrbit("id", session)).textContent).not.toContain(note);
    expect((await renderDailyOrbit("id", { ...session, curriculaFilled: true })).textContent).toContain(note);
  });
});
