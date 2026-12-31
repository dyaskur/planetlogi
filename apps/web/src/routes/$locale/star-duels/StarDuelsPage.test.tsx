// @vitest-environment jsdom

import { act } from "react";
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
import { ApiError, type DuelLobby, type DuelRecord, type OpponentProfile } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StarDuelsPage } from "./StarDuelsPage";
import { parseStarDuelsSearch } from "./duelTabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  account: "pilot-a",
  api: { getDuelLobby: vi.fn(), startDuel: vi.fn(), acceptDuel: vi.fn(), submitDuel: vi.fn(), getDuelReview: vi.fn() },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: mocks.api,
  useAccountScope: () => mocks.account,
}));

const { api } = mocks;
const text = resources.id.social.duels;

const pilot = (id: string, maskedName: string, extra: Partial<OpponentProfile> = {}): OpponentProfile => ({
  id,
  maskedName,
  grade: 1,
  relation: "RANDOM",
  buddyColor: "#22D3EE",
  buddyName: `Nova ${id}`,
  weeklySp: 0,
  ...extra,
});
const ANI = pilot("ani", "A. N.", { relation: "CLASSMATE" });
const BUDI = pilot("budi", "B. P.", { relation: "CLASSMATE", crewmate: true });
const CICI = pilot("cici", "C. R.");

const number = (id: string) => ({
  id,
  inputType: "single_numeric",
  stem: `Soal ${id}`,
  parts: [{ key: "answer" }],
});
const DUEL = {
  id: "duel-1",
  mode: "RANDOM",
  direction: "OUTGOING",
  status: "IN_PROGRESS",
  opponent: CICI,
  questions: [number("q1"), number("q2"), number("q3")],
} as unknown as DuelRecord;

const lobby = (extra: Partial<DuelLobby> = {}): DuelLobby => ({
  active: [],
  localDate: "2026-12-28",
  energyLeft: 2,
  energyMax: 3,
  opponents: [ANI, BUDI, CICI],
  incoming: [],
  history: [],
  rules: [],
  ...extra,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  mocks.account = "pilot-a";
  api.getDuelLobby.mockResolvedValue(lobby());
  api.startDuel.mockResolvedValue({ duel: DUEL, energyLeft: 1 });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function openPage(path = "/id/star-duels") {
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
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/$locale/star-duels",
        validateSearch: parseStarDuelsSearch,
        component: () => <StarDuelsPage locale="id" />,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  await vi.waitFor(() => expect(container.textContent).toContain(text.title));
}

/** The page is closed and opened again, as after a reload. */
async function reopenPage() {
  await act(async () => root.unmount());
  root = createRoot(container);
  await openPage();
}

const button = (label: string) =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes(label));

async function press(label: string) {
  await vi.waitFor(() => expect(button(label), `button "${label}"`).toBeTruthy());
  await act(async () => button(label)!.click());
}

async function type(question: number, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#duel-ans-${question}-answer`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const typed = () =>
  Array.from(container.querySelectorAll<HTMLInputElement>("fieldset input")).map((i) => i.value);
const dialog = () => container.querySelector('[role="dialog"]');

async function startRandomDuel() {
  await press(text.randomDuel);
  await press(text.confirmStartGo);
  await vi.waitFor(() => expect(container.querySelector("fieldset")).toBeTruthy());
}

describe("starting a duel", () => {
  it("never happens from a filter or a tab", async () => {
    await openPage();
    for (const label of [
      text.filters.CLASSMATE,
      text.filters.CREW,
      text.filters.ALL,
      text.tabs.history,
      text.tabs.rules,
      text.tabs.challenge,
    ]) {
      await press(label);
    }
    expect(api.startDuel).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("filters the pilots; a classmate in the crew is in both lists", async () => {
    await openPage();
    await press(text.filters.CLASSMATE);
    expect(container.textContent).toContain("A. N.");
    expect(container.textContent).toContain("B. P.");
    expect(container.textContent).not.toContain("C. R.");
    await press(text.filters.CREW);
    expect(container.textContent).toContain("B. P.");
    expect(container.textContent).not.toContain("A. N.");
  });

  it("asks first and can be called off", async () => {
    await openPage();
    await press(text.launchDuel);
    expect(dialog()?.textContent).toContain("Mulai duel melawan A. N.?");
    expect(dialog()?.textContent).toContain("Energimu sekarang: 2.");
    await press(text.confirmStartBack);
    expect(dialog()).toBeNull();
    expect(api.startDuel).not.toHaveBeenCalled();

    await press(text.launchDuel);
    await press(text.confirmStartGo);
    expect(api.startDuel).toHaveBeenCalledExactlyOnceWith("CLASSMATE", "ani", "id");
  });

  it("asks before a random pilot is challenged", async () => {
    await openPage();
    await press(text.randomDuel);
    expect(dialog()?.textContent).toContain(text.confirmRandomTitle);
    expect(api.startDuel).not.toHaveBeenCalled();
    await press(text.confirmStartGo);
    expect(api.startDuel).toHaveBeenCalledExactlyOnceWith("RANDOM", undefined, "id");
  });

  it("asks before a challenge is accepted, on the tab that the bell links to", async () => {
    const incoming = { ...DUEL, id: "reply-1", direction: "INCOMING", status: "PENDING" } as DuelRecord;
    api.getDuelLobby.mockResolvedValue(lobby({ incoming: [incoming] }));
    api.acceptDuel.mockResolvedValue({ ...incoming, status: "IN_PROGRESS" });
    await openPage("/id/star-duels?tab=incoming");
    await press(text.acceptDuel);
    expect(api.acceptDuel).not.toHaveBeenCalled();
    await press(text.confirmStartGo);
    expect(api.acceptDuel).toHaveBeenCalledExactlyOnceWith("reply-1", "id");
  });

  it("explains an empty list and does not offer a random pilot when there is none", async () => {
    api.getDuelLobby.mockResolvedValue(lobby({ opponents: [CICI] }));
    await openPage();
    await press(text.filters.CLASSMATE);
    expect(container.textContent).toContain(text.noOpponents.CLASSMATE);
    await press(text.filters.CREW);
    expect(container.textContent).toContain(text.noOpponents.CREW);

    api.getDuelLobby.mockResolvedValue(lobby({ opponents: [] }));
    await reopenPage();
    expect(container.textContent).toContain(text.noOpponents.ALL);
    const random = button(text.randomDuel)!;
    expect(random.disabled).toBe(true);
    expect(document.getElementById(random.getAttribute("aria-describedby")!)?.textContent).toBe(
      text.noOpponents.ALL
    );
    expect(random.className).not.toContain("#FBBF24");
  });

  it("clears the error of a failed start when the tab changes", async () => {
    api.startDuel.mockRejectedValue(new ApiError(429, "no energy"));
    await openPage();
    await press(text.randomDuel);
    await press(text.confirmStartGo);
    await vi.waitFor(() => expect(container.textContent).toContain(text.noEnergy));
    await press(text.tabs.history);
    await vi.waitFor(() => expect(container.textContent).not.toContain(text.noEnergy));
  });
});

describe("sending the answers", () => {
  const done = { ...DUEL, status: "COMPLETED", outcome: "WIN", playerScore: 3, opponentScore: 1, rewardSp: 12 };

  it("asks first while boxes are empty, and going back keeps everything", async () => {
    api.submitDuel.mockResolvedValue(done);
    await openPage();
    await startRandomDuel();
    await type(0, "4");
    await type(1, "  ");
    expect(container.textContent).toContain("1 dari 3 terisi");
    await press(text.submitDuel);
    expect(dialog()?.textContent).toContain("Soal yang masih kosong: 2 dari 3.");
    await press(text.confirmSubmitBack);
    expect(api.submitDuel).not.toHaveBeenCalled();
    expect(typed()[0]).toBe("4");

    await press(text.submitDuel);
    await act(async () =>
      Array.from(dialog()!.querySelectorAll("button"))
        .find((b) => b.textContent === text.confirmSubmitSend)!
        .click()
    );
    expect(api.submitDuel).toHaveBeenCalledExactlyOnceWith(
      "duel-1",
      { 0: { answer: "4" }, 1: { answer: "" } },
      "id"
    );
  });

  it("does not ask when every box is filled", async () => {
    api.submitDuel.mockResolvedValue(done);
    await openPage();
    await startRandomDuel();
    for (const i of [0, 1, 2]) await type(i, `${i}`);
    await press(text.submitDuel);
    expect(dialog()).toBeNull();
    expect(api.submitDuel).toHaveBeenCalledOnce();
  });
});

describe("typed answers", () => {
  const resume = `Lanjutkan duel melawan ${CICI.maskedName}`;

  beforeEach(async () => {
    await openPage();
    await startRandomDuel();
    await type(0, "4");
    await type(2, "7");
    api.getDuelLobby.mockResolvedValue(lobby({ active: [DUEL] }));
  });

  it("come back after the page is opened again", async () => {
    await reopenPage();
    await press(resume);
    expect(typed()).toEqual(["4", "", "7"]);
  });

  it("come back after a visit to the lobby", async () => {
    api.startDuel.mockClear();
    await press(text.backToLobby);
    await reopenPage();
    await press(resume);
    expect(typed()).toEqual(["4", "", "7"]);
    expect(api.startDuel).not.toHaveBeenCalled();
  });

  it("are never shown to another account", async () => {
    mocks.account = "pilot-b";
    await reopenPage();
    await press(resume);
    expect(typed()).toEqual(["", "", ""]);
  });

  it("are deleted once the duel is sent, and kept when sending fails", async () => {
    const stored = () => Object.keys(window.localStorage).filter((k) => k.startsWith("pl_duel_"));
    expect(stored()).toEqual(["pl_duel_pilot-a_duel-1"]);
    api.submitDuel.mockRejectedValueOnce(new ApiError(503, "down"));
    await type(1, "5");
    await press(text.submitDuel);
    await vi.waitFor(() => expect(container.textContent).toContain(text.submitError));
    expect(stored()).toHaveLength(1);
    expect(typed()).toEqual(["4", "5", "7"]);

    api.submitDuel.mockResolvedValue({ ...DUEL, status: "COMPLETED", outcome: "LOSS", playerScore: 0, opponentScore: 1, rewardSp: 2 });
    await press(text.submitDuel);
    await vi.waitFor(() => expect(container.textContent).toContain(text.yourScore));
    expect(stored()).toEqual([]);
  });

  it("are ignored when the stored copy is damaged", async () => {
    window.localStorage.setItem("pl_duel_pilot-a_duel-1", '{"savedAt":1,"answers":{"0":"x"}}');
    await reopenPage();
    await press(resume);
    expect(typed()).toEqual(["", "", ""]);
  });

  it("opens the solutions of a finished duel only when both pilots have played", async () => {
    const done = {
      ...DUEL, status: "COMPLETED", outcome: "LOSS", playerScore: 0, opponentScore: 2, rewardSp: 3,
      questions: undefined, reviewState: "WAITING",
    } as DuelRecord;
    const old = { ...done, id: "duel-old", reviewState: undefined } as DuelRecord;
    api.getDuelLobby.mockResolvedValue(lobby({ history: [done, old] }));
    api.getDuelReview.mockResolvedValueOnce({ state: "WAITING", questions: [] }).mockResolvedValueOnce({
      state: "READY",
      questions: [
        {
          index: 1, question: number("q1"), answered: true, isCorrect: false,
          submittedAnswer: { answer: "5" },
          workedSolution: {
            correctAnswers: { answer: "6" },
            steps: [{ text: "Hitung.", diagram: { type: "object_count", params: { count: 6, icon: "star" } } }],
          },
        },
      ],
    });
    await openPage("/id/star-duels?tab=history");
    const buttons = () =>
      Array.from(container.querySelectorAll("button")).filter((b) => b.textContent === text.reviewOpen);
    await vi.waitFor(() => expect(buttons()).toHaveLength(1));
    await act(async () => buttons()[0]!.click());
    await vi.waitFor(() =>
      expect(container.textContent).toContain(text.reviewWaiting.replace("{{name}}", "C. R."))
    );

    const back = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === text.backToLobby
    )!;
    await act(async () => back.click());
    await act(async () => buttons()[0]!.click());
    await vi.waitFor(() =>
      expect(container.textContent).toContain(`${resources.id.player.correctAnswer}: 6`)
    );
    expect(api.getDuelReview).toHaveBeenLastCalledWith("duel-1", "id");
    // The solution shows its own picture, not only the text.
    const show = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.startsWith(resources.id.player.reviewShow)
    )!;
    expect(container.querySelector('[role="img"]')).toBeNull();
    await act(async () => show.click());
    expect(container.querySelector('[role="img"]')).not.toBeNull();
  });

  it("doesn't cover a duel that was opened before the review arrived", async () => {
    const done = { ...DUEL, id: "duel-9", status: "COMPLETED", outcome: "WIN", reviewState: "READY" } as DuelRecord;
    api.getDuelLobby.mockResolvedValue(lobby({ active: [DUEL], history: [done] }));
    let reply: (review: object) => void = () => {};
    api.getDuelReview.mockReturnValueOnce(new Promise<object>((resolve) => (reply = resolve)));
    await openPage("/id/star-duels?tab=history");
    const button = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.startsWith(label));
    await vi.waitFor(() => expect(button(text.reviewOpen)).toBeTruthy());
    await act(async () => button(text.reviewOpen)!.click());
    await act(async () => button(text.resume.split("{{")[0]!)!.click());
    expect(button(text.submitDuel)).toBeTruthy();
    await act(async () => reply({ state: "READY", questions: [] }));
    expect(button(text.submitDuel)).toBeTruthy();
  });
});
