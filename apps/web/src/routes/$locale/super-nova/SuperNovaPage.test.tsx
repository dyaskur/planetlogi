// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import {
  ApiError,
  type QuestionReview,
  type RenderedQuestion,
  type SuperNovaHubSummary,
  type SuperSightSession,
  type SuperWarpClock,
} from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";
import { SuperNovaPage } from "./SuperNovaPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function renderPage(): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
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
          <SuperNovaPage locale="en" />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text)
  );
}

it("does not show misleading points after a hit in Super Sight practice mode", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  const mockSceneA = [
    { id: "obj-1", kind: "ringed_planet", x: 0.18, y: 0.25, scale: 1, rotation: 0, color: "#6366F1", accent: "#FBBF24" },
    { id: "obj-2", kind: "star", x: 0.5, y: 0.22, scale: 1, rotation: 0, color: "#FBBF24", accent: "#FEF08A" },
  ];
  const mockSceneB = [
    { id: "obj-1", kind: "ringed_planet", x: 0.18, y: 0.25, scale: 1, rotation: 0, color: "#22D3EE", accent: "#FBBF24" },
    { id: "obj-2", kind: "star", x: 0.5, y: 0.22, scale: 1, rotation: 0, color: "#FBBF24", accent: "#FEF08A" },
  ];
  const start = vi.spyOn(apiClient, "startSuperSight").mockResolvedValue({
    sessionId: "sight-1",
    puzzleId: "p1",
    title: "Cosmic Observatory",
    foundCount: 0,
    wrongCount: 0,
    maxWrong: 5,
    score: 0,
    completed: false,
    foundPoints: [],
    sceneA: mockSceneA,
    sceneB: mockSceneB,
    timeLimitSec: 300,
  } as SuperSightSession);
  vi.spyOn(apiClient, "tapSuperSight").mockResolvedValue({
    hit: true,
    session: {
      sessionId: "sight-1",
      puzzleId: "p1",
      title: "Cosmic Observatory",
      foundCount: 1,
      wrongCount: 0,
      maxWrong: 5,
      score: 10,
      completed: true,
      foundPoints: [{ id: 1, x: 0.18, y: 0.25, radius: 0.08, found: true }],
      sceneA: mockSceneA,
      sceneB: mockSceneB,
      timeLimitSec: 300,
    } as SuperSightSession,
  });

  const container = await renderPage();
  await vi.waitFor(() => expect(findButton(container, resources.en.stories.superNova.practiceMode)).toBeTruthy());

  await act(async () => {
    findButton(container, resources.en.stories.superNova.practiceMode)!.click();
  });
  await act(async () => {
    findButton(container, resources.en.stories.superNova.sightStart)!.click();
  });

  await vi.waitFor(() => expect(start).toHaveBeenCalledWith(true, "en"));
  await vi.waitFor(() => expect(container.querySelector('rect[role="button"]')).toBeTruthy());

  await act(async () => {
    container
      .querySelector('rect[role="button"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.sightHitPractice)
  );
  expect(container.textContent).toContain(
    resources.en.stories.superNova.sightPracticeScore.replace("{{score}}", "10")
  );
  expect(container.textContent).not.toContain("+10 S");
});

it("disables challenge starts when closed and lets students switch to Practice Mode", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: false,
    windowNotice: "closed on Sunday",
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);

  const container = await renderPage();
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.switchToPractice)
  );

  expect(findButton(container, resources.en.stories.superNova.sightStart)!.disabled).toBe(true);
  expect(findButton(container, resources.en.stories.superNova.warpStart)!.disabled).toBe(true);

  await act(async () => {
    findButton(container, resources.en.stories.superNova.switchToPractice)!.click();
  });

  expect(findButton(container, resources.en.stories.superNova.sightStart)!.disabled).toBe(false);
  expect(findButton(container, resources.en.stories.superNova.warpStart)!.disabled).toBe(false);
});

it("shows 403, 409, and network error messages when challenge starts fail", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  const sightSpy = vi.spyOn(apiClient, "startSuperSight");
  const warpSpy = vi.spyOn(apiClient, "startSuperWarp");

  const container = await renderPage();
  await vi.waitFor(() =>
    expect(findButton(container, resources.en.stories.superNova.sightStart)).toBeTruthy()
  );

  sightSpy.mockRejectedValueOnce(new ApiError(403, "closed"));
  await act(async () => {
    findButton(container, resources.en.stories.superNova.sightStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.closedError)
  );

  warpSpy.mockRejectedValueOnce(new ApiError(409, "already done"));
  await act(async () => {
    findButton(container, resources.en.stories.superNova.warpStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.alreadyDoneError)
  );

  warpSpy.mockRejectedValueOnce(new Error("offline"));
  await act(async () => {
    findButton(container, resources.en.stories.superNova.warpStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.startError)
  );
});

const ui = resources.en.stories.superNova;
const warpUi = resources.en.social.superWarp;

function numeric(
  stem: string,
  parts: NonNullable<RenderedQuestion["parts"]> = [{ key: "answer" }]
): Partial<RenderedQuestion> {
  return { stem, inputType: parts.length > 1 ? "multi_numeric" : "single_numeric", parts };
}

async function startWarp(
  questions: Array<Partial<RenderedQuestion>>,
  pausesLeft: number | null = 3,
  durationSec = 120
): Promise<HTMLElement> {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  vi.spyOn(apiClient, "startSuperWarp").mockResolvedValue({
    sessionId: "warp-1",
    isPractice: false,
    durationSec,
    autoSkipSec: 10,
    ...(pausesLeft === null ? {} : { pausesLeft }),
    questions: questions.map((question, idx) => ({
      index: idx + 1,
      question: { id: `q${idx + 1}`, ...question } as RenderedQuestion,
    })),
  });
  const container = await renderPage();
  await vi.waitFor(() => expect(findButton(container, ui.warpStart)).toBeTruthy());
  await act(async () => findButton(container, ui.warpStart)!.click());
  await vi.waitFor(() => expect(container.textContent).toContain(questions[0]!.stem));
  return container;
}

async function press(container: HTMLElement, text: string) {
  await act(async () => findButton(container, text)!.click());
}

async function fill(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function mockFinish(result: { score: number; expired?: boolean; review?: QuestionReview[] }) {
  return vi
    .spyOn(apiClient, "finishSuperWarp")
    .mockResolvedValue({ ...result, hub: {} as SuperNovaHubSummary });
}

function warpClock(extra: Partial<SuperWarpClock>): SuperWarpClock {
  return { sessionId: "warp-1", paused: true, remainingSec: 119, pausesLeft: 2, ...extra };
}

it("asks two-part and multiple choice Super Warp questions with their own inputs", async () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const finish = mockFinish({ score: 3 });
  const container = await startWarp([
    numeric("Split 41", [
      { key: "tens", label: "Tens" },
      { key: "ones", label: "Ones" },
    ]),
    {
      stem: "Which is greatest?",
      inputType: "mcq",
      options: [
        { key: "A", label: "32" },
        { key: "B", label: "41" },
      ],
    },
    numeric("Length of the rover?", [{ key: "answer", suffix: "cm" }]),
  ]);

  const [tens, ones] = Array.from(container.querySelectorAll("form input")) as HTMLInputElement[];
  expect(Array.from(container.querySelectorAll("form label")).map((l) => l.textContent)).toEqual([
    "Tens",
    "Ones",
  ]);
  expect(document.activeElement).toBe(tens);
  await fill(tens!, " 4 ");
  await fill(ones!, "1");
  await press(container, ui.submitAnswer);

  // The options are shown, and one tap is the answer. A tap that belongs to
  // the previous question does not count.
  expect(container.textContent).toContain("Which is greatest?");
  expect(container.querySelector("form input")).toBeNull();
  expect(findButton(container, ui.submitAnswer)).toBeUndefined();
  await press(container, "41");
  expect(container.textContent).toContain("Which is greatest?");
  // The keyboard goes to the options as well.
  expect(document.activeElement).toBe(findButton(container, "32"));
  now += 1000;
  await press(container, "41");

  expect(container.textContent).toContain("Length of the rover?");
  expect(container.querySelector("form")!.textContent).toContain("cm");
  const length = container.querySelector("form input") as HTMLInputElement;
  expect(length.getAttribute("aria-label")).toBe(ui.answerLabel);
  await fill(length, "12");
  await press(container, ui.submitAnswer);

  await vi.waitFor(() =>
    expect(finish).toHaveBeenCalledWith(
      "warp-1",
      { 1: { tens: "4", ones: "1" }, 2: { choice: "B" }, 3: { answer: "12" } },
      "en"
    )
  );
  await vi.waitFor(() =>
    expect(container.textContent).toContain(ui.warpResultScore.replace("{{score}}", "3"))
  );
});

it("pauses and resumes Super Warp on the server and goes on with the server's time", async () => {
  const pause = vi.spyOn(apiClient, "pauseSuperWarp").mockResolvedValue(warpClock({}));
  const resume = vi
    .spyOn(apiClient, "resumeSuperWarp")
    .mockRejectedValueOnce(new ApiError(429, "slow down"))
    .mockResolvedValue(warpClock({ paused: false, remainingSec: 95, pausesLeft: 0 }));
  const container = await startWarp([numeric("1 + 1 = ?"), numeric("2 + 2 = ?")]);
  expect(container.textContent).toContain(warpUi.pausesLeft.replace("{{left}}", "3"));

  await press(container, ui.warpPauseAfter);
  expect(pause).not.toHaveBeenCalled();
  await press(container, ui.submitAnswer);
  await vi.waitFor(() => expect(pause).toHaveBeenCalledWith("warp-1", 1, "en"));
  expect(container.textContent).toContain(ui.warpPausedTitle);
  expect(container.textContent).not.toContain("2 + 2 = ?");

  // A refused resume keeps the sprint paused and can be tried again.
  await vi.waitFor(() => expect(findButton(container, ui.warpResume)!.disabled).toBe(false));
  await press(container, ui.warpResume);
  await vi.waitFor(() => expect(container.textContent).toContain(warpUi.resumeFailed));
  expect(container.textContent).not.toContain("2 + 2 = ?");

  await press(container, ui.warpResume);
  await vi.waitFor(() => expect(container.textContent).toContain("2 + 2 = ?"));
  expect(resume.mock.calls).toEqual([
    ["warp-1", 1, "en"],
    ["warp-1", 1, "en"],
  ]);
  expect(container.textContent).toContain("1:35");
  expect(findButton(container, ui.warpPauseAfter)!.disabled).toBe(true);
});

it("takes the time a slow resume reply needed off the clock", async () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(apiClient, "pauseSuperWarp").mockResolvedValue(warpClock({ remainingSec: 100 }));
  vi.spyOn(apiClient, "resumeSuperWarp").mockImplementation(async () => {
    now += 4000;
    return warpClock({ paused: false, remainingSec: 100 });
  });
  const container = await startWarp([numeric("1 + 1 = ?"), numeric("2 + 2 = ?")]);
  await press(container, ui.warpPauseAfter);
  await press(container, ui.submitAnswer);
  await vi.waitFor(() => expect(findButton(container, ui.warpResume)!.disabled).toBe(false));
  now += 60_000;
  await press(container, ui.warpResume);
  await vi.waitFor(() => expect(container.textContent).toContain("2 + 2 = ?"));
  expect(container.textContent).toContain("1:36");
});

it("plays on after a resume without a reply and numbers the next pause", async () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const pause = vi
    .spyOn(apiClient, "pauseSuperWarp")
    .mockResolvedValue(warpClock({ remainingSec: 100 }));
  vi.spyOn(apiClient, "resumeSuperWarp").mockImplementation(async () => {
    now += 5000;
    throw new Error("offline");
  });
  const container = await startWarp([
    numeric("1 + 1 = ?"),
    numeric("2 + 2 = ?"),
    numeric("3 + 3 = ?"),
  ]);
  await press(container, ui.warpPauseAfter);
  await press(container, ui.submitAnswer);
  await vi.waitFor(() => expect(findButton(container, ui.warpResume)!.disabled).toBe(false));
  await press(container, ui.warpResume);

  // The server's clock may be running, so the page doesn't sit on a pause.
  await vi.waitFor(() => expect(container.textContent).toContain("2 + 2 = ?"));
  expect(container.textContent).toContain("1:35");
  expect(container.textContent).not.toContain(warpUi.resumeFailed);

  await press(container, ui.warpPauseAfter);
  await fill(container.querySelector("form input") as HTMLInputElement, "4");
  await press(container, ui.submitAnswer);
  await vi.waitFor(() => expect(pause).toHaveBeenLastCalledWith("warp-1", 2, "en"));
});

it("sends the answers when the sprint ends while a pause waits for its reply", async () => {
  vi.spyOn(apiClient, "pauseSuperWarp").mockReturnValue(new Promise(() => {}));
  const finish = mockFinish({ score: 1 });
  const container = await startWarp([numeric("1 + 1 = ?"), numeric("2 + 2 = ?")], 3, 2);
  await press(container, ui.warpPauseAfter);
  await fill(container.querySelector("form input") as HTMLInputElement, "2");
  await press(container, ui.submitAnswer);
  // Two seconds were left, so the page does not wait the usual five for a reply.
  await vi.waitFor(
    () => expect(finish).toHaveBeenCalledWith("warp-1", { 1: { answer: "2" } }, "en"),
    { timeout: 4000 }
  );
});

it("repeats the same pause number when the first try got no reply", async () => {
  const pause = vi
    .spyOn(apiClient, "pauseSuperWarp")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(warpClock({}));
  const container = await startWarp([
    numeric("1 + 1 = ?"),
    numeric("2 + 2 = ?"),
    numeric("3 + 3 = ?"),
  ]);
  for (const next of ["2 + 2 = ?", null]) {
    await press(container, ui.warpPauseAfter);
    await fill(container.querySelector("form input") as HTMLInputElement, "4");
    await press(container, ui.submitAnswer);
    if (next) await vi.waitFor(() => expect(container.textContent).toContain(next));
  }
  await vi.waitFor(() => expect(pause).toHaveBeenCalledTimes(2));
  expect(pause.mock.calls.map((call) => call[1])).toEqual([1, 1]);
  expect(container.textContent).toContain(ui.warpPausedTitle);
});

it("says so and plays on when Super Warp could not be paused", async () => {
  vi.spyOn(apiClient, "pauseSuperWarp").mockRejectedValue(new ApiError(409, "limit"));
  const container = await startWarp([numeric("1 + 1 = ?"), numeric("2 + 2 = ?")]);
  await press(container, ui.warpPauseAfter);
  await press(container, ui.submitAnswer);
  await vi.waitFor(() => expect(container.textContent).toContain(warpUi.pauseFailed));
  expect(container.textContent).toContain("2 + 2 = ?");
});

it("offers no pause when the API can't stop its clock", async () => {
  const container = await startWarp([numeric("1 + 1 = ?")], null);
  expect(findButton(container, ui.warpPauseAfter)).toBeUndefined();
  expect(findButton(container, ui.warpFinish)).toBeTruthy();
});

it("tells a sprint that came in too late apart from one without right answers", async () => {
  mockFinish({ score: 0, expired: true });
  const container = await startWarp([numeric("1 + 1 = ?")]);
  await press(container, ui.warpFinish);
  await vi.waitFor(() => expect(container.textContent).toContain(warpUi.expiredTitle));
  expect(container.textContent).toContain(warpUi.expiredBody);
  expect(container.textContent).not.toContain(ui.warpResultScore.replace("{{score}}", "0"));
});

it("shows ended-game message and Start Again without safely-locked copy on Warp SESSION_NOT_FOUND", async () => {
  vi.spyOn(apiClient, "finishSuperWarp").mockRejectedValue(
    new ApiError(404, "super warp session not found", "super warp session not found", false, "SESSION_NOT_FOUND")
  );
  const container = await startWarp([numeric("1 + 1 = ?")]);
  await press(container, ui.warpFinish);
  await vi.waitFor(() => expect(container.textContent).toContain(ui.sessionNotFoundTitle));
  expect(container.textContent).toContain(ui.sessionNotFoundBody);
  expect(findButton(container, ui.startAgain)).toBeTruthy();
  expect(container.textContent).not.toContain(warpUi.finishErrorBody);
  expect(container.textContent).not.toContain("safely locked");
});

function sight(over: Partial<SuperSightSession> = {}): SuperSightSession {
  return {
    sessionId: "sight-1",
    puzzleId: "p1",
    title: "Cosmic Observatory",
    foundCount: 0,
    wrongCount: 0,
    maxWrong: 5,
    score: 0,
    completed: false,
    foundPoints: [],
    sceneA: [{ id: "o1", kind: "star", x: 0.5, y: 0.5, scale: 1, rotation: 0, color: "#FBBF24", accent: "#FEF08A" }],
    sceneB: [{ id: "o1", kind: "star", x: 0.5, y: 0.5, scale: 1, rotation: 90, color: "#FBBF24", accent: "#FEF08A" }],
    timeLimitSec: 300,
    ...over,
  };
}

async function startSight(session: SuperSightSession): Promise<HTMLElement> {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  vi.spyOn(apiClient, "startSuperSight").mockResolvedValue(session);
  const container = await renderPage();
  await vi.waitFor(() => expect(findButton(container, ui.sightStart)).toBeTruthy());
  await press(container, ui.sightStart);
  await vi.waitFor(() => expect(container.querySelector('rect[role="button"]')).toBeTruthy());
  return container;
}

async function tapSight(container: HTMLElement) {
  await act(async () => {
    container
      .querySelector('rect[role="button"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

const sightTimeUp = sight({ foundCount: 2, score: 20, completed: true, endReason: "time_up" });

it("ends a Super Sight round at 0:00, once, and shows the score", async () => {
  const finish = vi.spyOn(apiClient, "finishSuperSight").mockResolvedValue(sightTimeUp);
  const tap = vi.spyOn(apiClient, "tapSuperSight");
  const container = await startSight(sight({ foundCount: 2, score: 20, timeLimitSec: 1 }));
  expect(container.textContent).toContain(ui.sightTapHint);

  await vi.waitFor(() => expect(container.textContent).toContain(ui.sightTimeUp), { timeout: 3000 });
  await vi.waitFor(() => expect(container.textContent).toContain("+20 S"));
  expect(container.textContent).toContain(ui.sightTimeUpFound.replace("{{found}}", "2"));
  expect(container.textContent).not.toContain(ui.sightTapHint);
  expect(container.textContent).not.toContain(ui.sightComplete);

  await tapSight(container);
  expect(tap).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledWith("sight-1", "en");
});

it("ends the round as soon as a phone wakes up after the deadline", async () => {
  const finish = vi.spyOn(apiClient, "finishSuperSight").mockResolvedValue(sightTimeUp);
  const container = await startSight(sight({ foundCount: 2, score: 20 }));
  const awakeAt = Date.now() + 10 * 60_000;
  vi.spyOn(Date, "now").mockReturnValue(awakeAt);
  await vi.waitFor(() => expect(container.textContent).toContain("+20 S"), { timeout: 3000 });
  expect(finish).toHaveBeenCalledTimes(1);
});

it("offers a retry when the score could not be saved at 0:00", async () => {
  const finish = vi
    .spyOn(apiClient, "finishSuperSight")
    .mockRejectedValueOnce(new ApiError(503, "try again"))
    .mockResolvedValue(sightTimeUp);
  const container = await startSight(sight({ foundCount: 2, score: 20, timeLimitSec: 1 }));
  await vi.waitFor(() => expect(container.textContent).toContain(ui.sightFinishError), { timeout: 3000 });
  expect(findButton(container, ui.backToHub)).toBeTruthy();
  await press(container, ui.retry);
  await vi.waitFor(() => expect(container.textContent).toContain("+20 S"));
  expect(finish).toHaveBeenCalledTimes(2);
});

it("asks before leaving a running Super Sight round, then saves its score", async () => {
  const finish = vi
    .spyOn(apiClient, "finishSuperSight")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(sight({ foundCount: 2, score: 20, completed: true, endReason: "left" }));
  const container = await startSight(sight({ foundCount: 2, score: 20 }));

  await press(container, ui.backToHub);
  expect(container.textContent).toContain(ui.sightLeaveBody.replace("{{score}}", "20"));
  await press(container, ui.sightLeaveCancel);
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(finish).not.toHaveBeenCalled();

  await press(container, ui.backToHub);
  await press(container, ui.sightLeaveConfirm);
  await vi.waitFor(() => expect(container.textContent).toContain(ui.sightFinishError));
  const hubLoads = vi.mocked(apiClient.getSuperNovaHub).mock.calls.length;
  await press(container, ui.retry);
  await vi.waitFor(() => expect(findButton(container, ui.sightStart)).toBeTruthy());
  expect(finish).toHaveBeenCalledTimes(2);
  expect(vi.mocked(apiClient.getSuperNovaHub).mock.calls.length).toBeGreaterThan(hubLoads);
});

it("never calls a tap after the deadline wrong", async () => {
  vi.spyOn(apiClient, "tapSuperSight").mockResolvedValue({ hit: false, session: sightTimeUp });
  const container = await startSight(sight({ foundCount: 2, score: 20 }));
  await tapSight(container);
  await vi.waitFor(() => expect(container.textContent).toContain(ui.sightTimeUp));
  expect(container.textContent).toContain("+20 S");
  expect(container.textContent).not.toContain(ui.sightMiss);
});

it("renders two procedural object lists and handles Sight SESSION_NOT_FOUND cleanly", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  const sceneA = [
    { id: "obj-planet", kind: "ringed_planet", x: 0.14, y: 0.22, scale: 1, rotation: 0, color: "#6366F1", accent: "#FBBF24" },
    { id: "obj-flag", kind: "flag", x: 0.89, y: 0.84, scale: 1, rotation: 0, color: "#FBBF24", accent: "#EF4444" },
  ];
  const sceneB = [
    { id: "obj-planet", kind: "ringed_planet", x: 0.14, y: 0.22, scale: 1, rotation: 0, color: "#22D3EE", accent: "#FBBF24" },
  ];
  vi.spyOn(apiClient, "startSuperSight").mockResolvedValue({
    sessionId: "sight-proc-1",
    puzzleId: "ss-2026-W50-a1",
    title: "Cosmic Observatory #1",
    foundCount: 0,
    wrongCount: 0,
    maxWrong: 5,
    score: 0,
    completed: false,
    foundPoints: [],
    sceneA,
    sceneB,
    timeLimitSec: 300,
  } as SuperSightSession);
  vi.spyOn(apiClient, "tapSuperSight").mockRejectedValue(
    new ApiError(404, "super sight session not found", "super sight session not found", false, "SESSION_NOT_FOUND")
  );

  const container = await renderPage();
  await vi.waitFor(() => expect(findButton(container, ui.sightStart)).toBeTruthy());
  await act(async () => {
    findButton(container, ui.sightStart)!.click();
  });

  await vi.waitFor(() => expect(container.querySelector('[data-testid="super-sight-scene-a"]')).toBeTruthy());
  const svgA = container.querySelector('[data-testid="super-sight-scene-a"]')!;
  const svgB = container.querySelector('[data-testid="super-sight-scene-b"]')!;
  expect(svgA.querySelectorAll("[data-object-id]").length).toBe(2);
  expect(svgB.querySelectorAll("[data-object-id]").length).toBe(1);
  // Keyboard hotspot still exists for the missing object in Scene B.
  expect(svgB.querySelectorAll('rect[role="button"]').length).toBe(2);

  await act(async () => {
    svgB
      .querySelector('rect[role="button"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await vi.waitFor(() => expect(container.textContent).toContain(ui.sessionNotFoundTitle));
  expect(findButton(container, ui.startAgain)).toBeTruthy();
  expect(container.textContent).not.toContain("safely locked");
});

const passSeconds = (sec: number) => act(async () => vi.advanceTimersByTimeAsync(sec * 1000));
const box = (container: HTMLElement) => container.querySelector("form input") as HTMLInputElement;
const pressEnter = (container: HTMLElement) =>
  act(async () => container.querySelector("form")!.requestSubmit());

it("counts what is typed when the 10 seconds of a Super Warp question end", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const finish = mockFinish({ score: 2 });
    const container = await startWarp([
      numeric("1 + ? = 10"),
      numeric("Split 41", [{ key: "tens" }, { key: "ones" }]),
      numeric("3 + 3 = ?"),
      numeric("4 + 4 = ?"),
    ]);
    await fill(box(container), "9");
    await passSeconds(10);
    expect(container.textContent).toContain("Split 41");
    expect(box(container).value).toBe("");

    // Half an answer stays open, and so does an empty box.
    await passSeconds(1);
    await fill(box(container), "4");
    await passSeconds(9);
    expect(container.textContent).toContain("3 + 3 = ?");
    await passSeconds(10);
    expect(container.textContent).toContain("4 + 4 = ?");

    // The last question ends the sprint with what is in its box.
    await passSeconds(1);
    await fill(box(container), " 8 ");
    await passSeconds(9);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith("warp-1", { 1: { answer: "9" }, 4: { answer: "8" } }, "en");
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["its own 10 seconds", 120, 10],
  ["the two minutes", 5, 5],
])("leaves a half-filled last question open when %s end", async (_, durationSec, wait) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const finish = mockFinish({ score: 0 });
    const split = numeric("Split 41", [{ key: "tens" }, { key: "ones" }]);
    const container = await startWarp([split], 3, durationSec);
    await fill(box(container), "4");
    await passSeconds(wait);
    expect(finish).toHaveBeenCalledWith("warp-1", {}, "en");
  } finally {
    vi.useRealTimers();
  }
});

it("keeps late keys of the question that ran out away from the next one", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const finish = mockFinish({ score: 0 });
    const container = await startWarp([numeric("1 + 1 = ?"), numeric("2 + 2 = ?"), numeric("3 + 3 = ?")]);
    await passSeconds(10);
    expect(container.textContent).toContain("2 + 2 = ?");
    await fill(box(container), "2");
    expect(box(container).value).toBe("");
    await pressEnter(container);
    expect(container.textContent).toContain("2 + 2 = ?");

    // A digit that is still held down repeats for longer than the guard.
    await passSeconds(1);
    const key = (repeat: boolean) => {
      const event = new KeyboardEvent("keydown", { key: "2", repeat, bubbles: true, cancelable: true });
      box(container).dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(key(true)).toBe(true);
    expect(key(false)).toBe(false);
    expect(key(true)).toBe(false);

    await fill(box(container), "4");
    await pressEnter(container);
    expect(container.textContent).toContain("3 + 3 = ?");
    // An empty second press right after an answer skips nothing.
    await pressEnter(container);
    expect(container.textContent).toContain("3 + 3 = ?");
    await press(container, ui.warpFinish);
    expect(finish).toHaveBeenCalledWith("warp-1", { 2: { answer: "4" } }, "en");
  } finally {
    vi.useRealTimers();
  }
});

it("shows wrong Super Warp answers first and is kind about a result of 0", async () => {
  const item = (index: number, extra: Partial<QuestionReview>): QuestionReview => ({
    index,
    question: { id: `q${index}`, ...numeric(`Stem ${index}`) } as RenderedQuestion,
    answered: true,
    isCorrect: false,
    workedSolution: { correctAnswers: { answer: `${index}0` }, steps: [{ text: `Step ${index}` }] },
    ...extra,
  });
  mockFinish({
    score: 0,
    review: [item(1, { answered: false }), item(2, { submittedAnswer: { answer: "7" } })],
  });
  const container = await startWarp([numeric("Stem 1"), numeric("Stem 2")]);
  await press(container, ui.warpFinish);
  await vi.waitFor(() => expect(container.textContent).toContain(ui.warpResultNone));
  expect(container.textContent).not.toContain(ui.warpResultScore.replace("{{score}}", "0"));

  const player = resources.en.player;
  const rows = Array.from(container.querySelectorAll("section > ol > li"));
  expect(rows).toHaveLength(2);
  expect(rows[0]!.textContent).toContain(player.reviewWrong);
  expect(rows[0]!.textContent).toContain(`${player.yourAnswer}: 7`);
  expect(rows[0]!.textContent).toContain(`${player.correctAnswer}: 20`);
  expect(rows[1]!.textContent).toContain(player.reviewUnanswered);
  expect(rows[0]!.textContent).not.toContain("Step 2");
  await act(async () => rows[0]!.querySelector("button")!.click());
  expect(rows[0]!.textContent).toContain("Step 2");
});
