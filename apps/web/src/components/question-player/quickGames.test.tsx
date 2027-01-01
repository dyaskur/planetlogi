// @vitest-environment jsdom

import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { ApiError, type DiagramSpec, type RenderedQuestion } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventsPage } from "../../routes/$locale/events/EventsPage";
import { StarDuelsPage } from "../../routes/$locale/star-duels/StarDuelsPage";
import { SuperNovaPage } from "../../routes/$locale/super-nova/SuperNovaPage";
import { PracticeReviewView } from "../../routes/$locale/training/PracticeReviewView";
import { SpeedDrillView } from "../../routes/$locale/training/SpeedDrillView";
import { AnswerFields } from "./AnswerFields";
import { QuestionStem } from "./QuestionStem";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
  getSuperNovaHub: vi.fn(),
  startSuperWarp: vi.fn(),
  startSpeedDrill: vi.fn(),
  getActiveSpeedDrill: vi.fn(),
  finishSpeedDrill: vi.fn(),
  getPracticeReview: vi.fn(),
  getDuelLobby: vi.fn(),
  startDuel: vi.fn(),
  submitDuel: vi.fn(),
  getEventsHub: vi.fn(),
  startSundayMeteor: vi.fn(),
  submitSundayMeteor: vi.fn(),
}));

vi.mock("../../store/authStore", () => ({ apiClient: api, useAccountScope: () => "pilot", useAuthStore: () => "Asia/Jakarta" }));

function question(extra: Partial<RenderedQuestion>): RenderedQuestion {
  return {
    id: "q1",
    templateCode: "g1_count_objects_10",
    seed: 1,
    grade: 1,
    skillCode: "count",
    skillName: "Counting",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 1,
    inputType: "single_numeric",
    locale: "id",
    stem: "Hitung benda kosmik di bawah ini. Ada berapa benda semuanya?",
    ttsText: "",
    hints: [],
    parts: [{ key: "answer", suffix: "benda" }],
    ...extra,
  };
}

const COUNT_OBJECTS = question({
  diagram: { type: "object_count", params: { count: 5, icon: "planet" } },
});
const PICTURE_LABEL = resources.id.player.diagram.objectCount;
const TENS_ONES = question({
  id: "q2",
  inputType: "multi_numeric",
  stem: "Uraikan bilangan 41 menjadi puluhan dan satuan.",
  parts: [
    { key: "tens", label: "Puluhan" },
    { key: "ones", label: "Satuan" },
  ],
});
const BIGGEST = question({
  id: "q3",
  inputType: "mcq",
  stem: "Manakah bilangan PALING BESAR?",
  parts: undefined,
  options: [
    { key: "A", label: "32" },
    { key: "B", label: "41" },
  ],
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function render(node: ReactNode) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "id",
    fallbackLng: "id",
    ns: Object.keys(resources.id),
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "$", component: () => <>{node}</> }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/id/game"] }),
  });
  await router.load();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
}

async function press(text: string) {
  const find = () =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  await vi.waitFor(() => expect(find(), `button "${text}"`).toBeTruthy());
  await act(async () => find()!.click());
}

async function type(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function expectPicture() {
  await vi.waitFor(() => expect(container.textContent).toContain(COUNT_OBJECTS.stem));
  const pictures = Array.from(container.querySelectorAll('[role="group"]'));
  expect(pictures.filter((el) => el.getAttribute("aria-label") === PICTURE_LABEL)).toHaveLength(1);
}

const drill = {
  drillId: "spd-1",
  grade: 1,
  curriculum: "SINGAPORE_MOE",
  difficultyFilter: "all",
  status: "ACTIVE",
  durationSec: 120,
  remainingSec: 118,
  elapsedSec: 2,
  serverNow: "2026-12-28T09:00:02Z",
  startedAt: "2026-12-28T09:00:00Z",
  deadlineAt: "2026-12-28T09:02:00Z",
  pauseCount: 0,
  maxPauses: 3,
  totalQuestions: 1,
  totalAnswered: 0,
  correctCount: 0,
  accuracyPct: 0,
  questionsPerMin: 0,
  answeredIndexes: [],
  correctIndexes: [],
  bookmarkedIndexes: [],
  questions: [COUNT_OBJECTS],
};

async function startDuel(questions: RenderedQuestion[]) {
  api.getDuelLobby.mockResolvedValue({
    active: [],
    localDate: "2026-12-28",
    energyLeft: 3,
    energyMax: 3,
    opponents: [{ id: "o1", maskedName: "Nova K.", grade: 1, relation: "RANDOM", buddyColor: "#22D3EE", buddyName: "Nova", weeklySp: 0 }],
    incoming: [],
    history: [],
    rules: [],
  });
  api.startDuel.mockResolvedValue({
    duel: { id: "duel-1", status: "IN_PROGRESS", opponent: { maskedName: "Nova K." }, questions },
    energyLeft: 2,
  });
  await render(<StarDuelsPage locale="id" />);
  await press(resources.id.social.duels.randomDuel);
  await press(resources.id.social.duels.confirmStartGo);
}

async function startMeteor(questions: RenderedQuestion[]) {
  api.getEventsHub.mockResolvedValue({
    sundayMeteorOpen: true,
    sundayWindowNotice: "",
    creatorQuarter: "2026-Q4",
    creatorTheme: "",
    creatorEntries: [],
  });
  api.startSundayMeteor.mockResolvedValue({ sessionId: "meteor-1", questions });
  await render(<EventsPage locale="id" />);
  await press(resources.id.social.events.sundayStart);
}

describe("a question about a picture shows its picture", () => {
  it("in Super Warp", async () => {
    api.getSuperNovaHub.mockResolvedValue({ isOpen: true, weeklyDiamondScore: 0, history: [] });
    api.startSuperWarp.mockResolvedValue({
      sessionId: "warp-1",
      isPractice: false,
      durationSec: 120,
      autoSkipSec: 10,
      questions: [{ index: 1, question: COUNT_OBJECTS }],
    });
    await render(<SuperNovaPage locale="id" />);
    await press(resources.id.stories.superNova.warpStart);
    await expectPicture();
  });

  it("in Speed Drill, without the raw answer key, and again in its review", async () => {
    api.getActiveSpeedDrill.mockRejectedValue(new ApiError(404, "none"));
    api.startSpeedDrill.mockResolvedValue(drill);
    api.finishSpeedDrill.mockResolvedValue({
      ...drill,
      status: "COMPLETED",
      reviewItems: [{ questionIndex: 1, question: COUNT_OBJECTS, bookmarked: false }],
    });
    await render(
      <SpeedDrillView
        locale="id"
        grade={1}
        curriculum="SINGAPORE_MOE"
        difficulty="all"
        onBackToSkills={() => {}}
      />
    );
    await press(resources.id.training.speedDrill.startBtn);
    await expectPicture();
    expect(container.textContent).not.toContain("answer");
    expect(container.querySelector("form")!.textContent).toContain("benda");
    expect(container.querySelector("form input")!.getAttribute("aria-label")).toBe(
      resources.id.player.yourAnswer
    );

    await press(resources.id.training.speedDrill.finishBtn);
    await vi.waitFor(() =>
      expect(container.textContent).toContain(resources.id.training.speedDrill.reviewHeading)
    );
    await expectPicture();
  });

  it("in the review of a training session", async () => {
    api.getPracticeReview.mockResolvedValue({
      sessionId: "trn-1",
      skillName: "Menghitung",
      totalQuestions: 1,
      correct: 0,
      starsEarned: 0,
      bookmarkedIndexes: [],
      items: [{ questionIndex: 1, question: COUNT_OBJECTS, bookmarked: false, answered: false }],
    });
    await render(<PracticeReviewView locale="id" sessionId="trn-1" onBackToSkills={() => {}} />);
    await expectPicture();
  });

  it("in Star Duels", async () => {
    await startDuel([COUNT_OBJECTS]);
    await expectPicture();
  });

  it("in Sunday Meteor", async () => {
    await startMeteor([COUNT_OBJECTS]);
    await expectPicture();
    expect(container.textContent).toContain("benda");
  });
});

describe("answers go out under the keys that the server grades", () => {
  it("in Star Duels", async () => {
    api.submitDuel.mockResolvedValue({ outcome: "WIN", opponent: { maskedName: "Nova K." } });
    await startDuel([TENS_ONES, BIGGEST]);
    await vi.waitFor(() => expect(container.querySelector("#duel-ans-0-tens")).toBeTruthy());
    await type("#duel-ans-0-tens", " 4 ");
    await type("#duel-ans-0-ones", "1");
    await press("41");
    await press(resources.id.social.duels.submitDuel);
    await vi.waitFor(() =>
      expect(api.submitDuel).toHaveBeenCalledWith(
        "duel-1",
        { 0: { tens: "4", ones: "1" }, 1: { choice: "B" } },
        "id"
      )
    );
  });

  it("in Sunday Meteor", async () => {
    api.submitSundayMeteor.mockResolvedValue({ correct: 3, total: 3, rewardSp: 1 });
    await startMeteor([COUNT_OBJECTS, TENS_ONES, BIGGEST]);
    await vi.waitFor(() => expect(container.querySelector("#meteor-ans-0-answer")).toBeTruthy());
    await type("#meteor-ans-0-answer", " 5 ");
    await type("#meteor-ans-1-tens", "4");
    await type("#meteor-ans-1-ones", "1");
    await press("41");
    await press(resources.id.social.events.sundaySubmit);
    await vi.waitFor(() =>
      expect(api.submitSundayMeteor).toHaveBeenCalledWith(
        "meteor-1",
        { 0: { answer: "5" }, 1: { tens: "4", ones: "1" }, 2: { choice: "B" } },
        "id"
      )
    );
  });
});

function Fields({ of }: { of: RenderedQuestion }) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <AnswerFields
      question={of}
      idPrefix="t"
      values={values}
      onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
      labelFor={(part) => part.label ?? "Jawabanmu"}
    />
  );
}

it("moves from box to box with Enter and lets the last one submit the form", async () => {
  await render(<Fields of={TENS_ONES} />);
  const [tens, ones] = Array.from(container.querySelectorAll("input"));
  expect(container.querySelector('label[for="t-tens"]')!.textContent).toBe("Puluhan");
  expect(container.querySelector('label[for="t-ones"]')!.textContent).toBe("Satuan");

  const enter = (repeat = false) =>
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, repeat });
  tens!.focus();
  const first = enter();
  await act(async () => void tens!.dispatchEvent(first));
  expect(first.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(ones);

  // Held down, Enter stops here instead of answering question after question.
  const held = enter(true);
  await act(async () => void ones!.dispatchEvent(held));
  expect(held.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(ones);

  const last = enter();
  await act(async () => void ones!.dispatchEvent(last));
  expect(last.defaultPrevented).toBe(false);
});

// One generated picture for every template that can't be solved without it.
const REQUIRED_PICTURES: Record<string, DiagramSpec> = {
  g1_count_objects_10: { type: "object_count", params: { count: 5, icon: "planet" } },
  g1_shapes_identify: { type: "shape_figure", params: { shape: "pentagon" } },
  g1_shapes_sides_corners: { type: "shape_figure", params: { shape: "rectangle" } },
  g1_pictograph_read: { type: "pictograph", params: { rows: [{ count: 5, label: "Biru" }, { count: 0, label: "Emas" }, { count: 2, label: "Toska" }], scale: 1, unit: "★" } },
  g1_pictograph_compare: { type: "pictograph", params: { rows: [{ count: 0, label: "Merah" }, { count: 2, label: "Biru" }], scale: 1, unit: "★" } },
  g1_pictograph_most_least: { type: "pictograph", params: { rows: [{ count: 2, label: "Merah" }, { count: 0, label: "Biru" }, { count: 0, label: "Emas" }], scale: 1, unit: "★" } },
  g1_pictograph_tally: { type: "pictograph", params: { rows: [{ count: 6, label: "Merah" }, { count: 4, label: "Biru" }, { count: 5, label: "Emas" }, { count: 6, label: "Tanda turus", tally: true }], scale: 1, unit: "★" } },
  g1_clock_oclock_half: { type: "clock", params: { hour: 11, minute: 0 } },
  g2_fraction_shaded: { type: "fraction_bar", params: { denominator: 5, numerator: 3 } },
  g2_clock_five_min: { type: "clock", params: { hour: 11, minute: 10 } },
  g2_scaled_pictograph: { type: "pictograph", params: { rows: [{ count: 2, label: "Jumat" }, { count: 5, label: "Senin" }], scale: 3, unit: "★" } },
  g3_bar_chart_read: { type: "bar_chart", params: { bars: [{ label: "A", value: 0 }, { label: "B", value: 8 }, { label: "C", value: 8 }], orientation: "vertical", tickCount: 4, tickStep: 2 } },
  g3_bar_chart_horizontal: { type: "bar_chart", params: { bars: [{ label: "A", value: 8 }, { label: "B", value: 8 }, { label: "C", value: 0 }], orientation: "horizontal", tickCount: 4, tickStep: 2 } },
  g3_bar_chart_compare: { type: "bar_chart", params: { bars: [{ label: "A", value: 6 }, { label: "B", value: 6 }], orientation: "horizontal", tickCount: 6, tickStep: 2 } },
  g3_bar_chart_story: { type: "bar_chart", params: { bars: [{ label: "A", value: 4 }, { label: "B", value: 0 }, { label: "C", value: 8 }], orientation: "horizontal", tickCount: 5, tickStep: 2 } },
  g4_bar_chart_diff: { type: "bar_chart", params: { bars: [{ label: "Tim A", value: 80 }, { label: "Tim B", value: 40 }, { label: "Tim C", value: 25 }], yLabel: "SP" } },
  g6_pie_chart_read: { type: "pie_chart", params: { slices: [{ color: "#6366F1", label: "Mat", pct: 25 }, { color: "#22D3EE", label: "IPA", pct: 25 }, { color: "#FBBF24", label: "Seni", pct: 20 }, { color: "#10B981", label: "Baca", pct: 30 }] } },
  g6_quad_angles: { type: "quad_angle_figure", params: { angles: ["", "", "53°", "?"], shape: "rhombus" } },
  g6_coord_grid: { type: "coord_grid", params: { maxX: 6, maxY: 6, points: [{ label: "P", x: 1, y: 1 }] } },
};

it.each(Object.entries(REQUIRED_PICTURES))("draws the picture of %s", async (_code, diagram) => {
  await render(<QuestionStem question={question({ stem: "Lihat gambarnya.", diagram })} />);
  expect(container.textContent).toContain("Lihat gambarnya.");
  const picture = container.querySelector('[role="group"][aria-label], [role="img"]');
  expect(picture).toBeTruthy();
  expect(picture!.children.length).toBeGreaterThan(0);
  expect(picture!.getAttribute("aria-label")).toBeTruthy();
});
