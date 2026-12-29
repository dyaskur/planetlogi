/**
 * Super Warp, Speed Drill, Star Duels and Sunday Meteor for the visual preview: a question with a picture, one with
 * two boxes and one with options on every width, plus the paused and the expired sprint.
 */

const QUESTIONS = {
  objects: {
    inputType: "single_numeric",
    en: ["Count the cosmic objects shown below. How many objects are there?", [{ key: "answer", suffix: "objects" }]],
    id: ["Hitung benda kosmik di bawah ini. Ada berapa benda semuanya?", [{ key: "answer", suffix: "benda" }]],
    diagram: { type: "object_count", params: { count: 7, icon: "planet" } },
  },
  parts: {
    inputType: "multi_numeric",
    en: ["Break down the number 41 into tens and ones.", [{ key: "tens", label: "Tens" }, { key: "ones", label: "Ones" }]],
    id: ["Uraikan bilangan 41 menjadi puluhan dan satuan.", [{ key: "tens", label: "Puluhan" }, { key: "ones", label: "Satuan" }]],
  },
  clock: {
    inputType: "mcq",
    en: ["What time is shown on the station clock?"],
    id: ["Pukul berapakah yang ditunjukkan jam stasiun berikut?"],
    options: ["6:30", "4:00", "5:30", "5:00"].map((label, i) => ({ key: "ABCD"[i], label })),
    diagram: { type: "clock", params: { hour: 5, minute: 30 } },
  },
  chart: {
    inputType: "single_numeric",
    en: ["The vertical bar graph shows shells collected by teams A, B and C. How many shells were collected altogether?", [{ key: "answer", suffix: "shells" }]],
    id: ["Diagram batang vertikal menunjukkan kerang yang dikumpulkan regu A, B, dan C. Berapa kerang yang terkumpul seluruhnya?", [{ key: "answer", suffix: "kerang" }]],
    diagram: {
      type: "bar_chart",
      params: {
        bars: [{ label: "A", value: 5 }, { label: "B", value: 10 }, { label: "C", value: 20 }],
        orientation: "vertical",
        tickCount: 4,
        tickStep: 5,
      },
    },
  },
};

function question(name, locale) {
  const { inputType, options, diagram, [locale]: [stem, parts] } = QUESTIONS[name];
  return {
    id: `visual-${name}`,
    templateCode: `visual_${name}`,
    seed: 1,
    grade: 1,
    skillCode: name,
    skillName: name,
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 1,
    inputType,
    locale,
    stem,
    ttsText: stem,
    hints: [],
    parts,
    options,
    diagram,
  };
}

const LABELS = {
  en: { warp: "Launch Super Warp", pause: "Pause After This Question", check: "Check", finish: "Finish Sprint", tab: "Speed Drill", drill: "Start Speed Drill", duel: "Challenge a Random Pilot", duelGo: "Start · 1", meteor: "☄️" },
  id: { warp: "Mulai Super Warp", pause: "Jeda Setelah Soal Ini", check: "Periksa", finish: "Selesaikan Sprint", tab: "Latihan Cepat", drill: "Mulai Latihan Cepat", duel: "Tantang Pilot Acak", duelGo: "Mulai · 1", meteor: "☄️" },
};

const press = (page, name) => page.locator("main").getByRole("button", { name }).first().click();

async function showQuestion(page, shotInfo) {
  const stem = page.getByText(question(shotInfo.questions[0], shotInfo.locale).stem);
  await stem.waitFor({ state: "visible" });
  // Leave the page where a child has it: the question on top, below the header.
  await stem.evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 260));
}

async function openWarp(page, shotInfo) {
  await press(page, LABELS[shotInfo.locale].warp);
  await showQuestion(page, shotInfo);
}

async function pauseWarp(page, shotInfo) {
  await openWarp(page, shotInfo);
  await press(page, LABELS[shotInfo.locale].pause);
  await press(page, LABELS[shotInfo.locale].check);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function finishWarp(page, shotInfo) {
  await openWarp(page, shotInfo);
  await press(page, LABELS[shotInfo.locale].finish);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function openDrill(page, shotInfo) {
  await press(page, LABELS[shotInfo.locale].tab);
  await press(page, LABELS[shotInfo.locale].drill);
  await showQuestion(page, shotInfo);
}

async function reviewDrill(page, shotInfo) {
  await openDrill(page, shotInfo);
  await press(page, LABELS[shotInfo.locale].finish);
  await page.waitForLoadState("networkidle");
  await showQuestion(page, shotInfo);
}

async function openDuel(page, shotInfo) {
  await press(page, LABELS[shotInfo.locale].duel);
  await press(page, LABELS[shotInfo.locale].duelGo);
  await showQuestion(page, shotInfo);
}

async function openMeteor(page, shotInfo) {
  await press(page, LABELS[shotInfo.locale].meteor);
  await showQuestion(page, shotInfo);
}

const shot = (game, name, locale, viewport, route, steps, questions) => ({
  id: `${locale}-${game}-${name}-${viewport}`,
  route: `/${locale}/${route}`,
  locale,
  viewport,
  authenticated: true,
  student: { grade: 1 },
  steps,
  questions,
});
const warp = (name, locale, viewport, questions, steps = openWarp) =>
  shot("warp", name, locale, viewport, "super-nova", steps, questions);

export const QUICK_GAME_SHOTS = [
  ...["phone-small", "mobile", "tablet", "desktop"].map((v) => warp("objects", "id", v, ["objects", "parts"])),
  warp("chart", "id", "phone-small", ["chart", "parts"]),
  warp("chart", "id", "mobile", ["chart", "parts"]),
  warp("parts", "id", "mobile", ["parts", "objects"]),
  warp("parts", "en", "mobile", ["parts", "objects"]),
  warp("clock", "id", "phone-small", ["clock", "objects"]),
  warp("clock", "id", "mobile", ["clock", "objects"]),
  warp("clock", "en", "tablet", ["clock", "objects"]),
  warp("clock", "id", "desktop", ["clock", "objects"]),
  warp("paused", "id", "mobile", ["objects", "parts"], pauseWarp),
  warp("expired", "id", "mobile", ["objects", "parts"], finishWarp),
  warp("expired", "en", "mobile", ["objects", "parts"], finishWarp),
  ...["mobile", "tablet", "desktop"].map((v) =>
    shot("drill", "objects", "id", v, "training", openDrill, ["objects", "parts"])
  ),
  shot("drill", "clock", "id", "mobile", "training", openDrill, ["clock", "parts"]),
  shot("drill", "review", "id", "mobile", "training", reviewDrill, ["objects", "clock"]),
  shot("duel", "all", "id", "mobile", "star-duels", openDuel, ["objects", "parts", "clock"]),
  shot("duel", "all", "id", "tablet", "star-duels", openDuel, ["objects", "parts", "clock"]),
  shot("meteor", "objects", "id", "mobile", "events", openMeteor, ["objects", "chart"]),
  shot("meteor", "objects", "id", "tablet", "events", openMeteor, ["objects", "chart"]),
];

export function quickGameFixture(pathname, shotInfo) {
  if (!shotInfo.questions) return null;
  const questions = shotInfo.questions.map((name) => question(name, shotInfo.locale));
  const hub = { isOpen: true, weeklyDiamondScore: 0, history: [], historyPage: 1, historyPages: 0, historyPageSize: 20 };
  const clock = { sessionId: "visual-warp", paused: true, remainingSec: 118, pausesLeft: 2 };
  const drill = {
    drillId: "visual-drill",
    grade: 1,
    curriculum: "SINGAPORE_MOE",
    difficultyFilter: "all",
    status: "ACTIVE",
    durationSec: 120,
    remainingSec: 120,
    elapsedSec: 0,
    serverNow: "2026-01-15T03:00:00Z",
    startedAt: "2026-01-15T03:00:00Z",
    deadlineAt: "2026-01-15T03:02:00Z",
    pauseCount: 0,
    maxPauses: 3,
    totalQuestions: questions.length,
    totalAnswered: 0,
    correctCount: 0,
    accuracyPct: 0,
    questionsPerMin: 0,
    answeredIndexes: [],
    correctIndexes: [],
    bookmarkedIndexes: [],
    questions,
  };
  switch (pathname) {
    case "/api/v1/super-nova/hub":
      return hub;
    case "/api/v1/super-nova/super-warp/start":
      return {
        sessionId: "visual-warp",
        isPractice: false,
        durationSec: 120,
        autoSkipSec: 10,
        pausesLeft: 3,
        questions: questions.map((q, i) => ({ index: i + 1, question: q })),
      };
    case "/api/v1/super-nova/super-warp/pause":
      return clock;
    case "/api/v1/super-nova/super-warp/finish":
      return { score: 0, expired: true, hub };
    case "/api/v1/training/curricula":
      return { curricula: [{ code: "SINGAPORE_MOE", name: "Singapore Math", description: "", skillCount: 0 }] };
    case "/api/v1/training/skills":
      return { skills: [] };
    case "/api/v1/training/speed-drills":
      return drill;
    case "/api/v1/training/speed-drills/visual-drill/finish":
      return {
        ...drill,
        status: "COMPLETED",
        reviewItems: questions.map((q, i) => ({
          questionIndex: i + 1,
          question: q,
          bookmarked: false,
          answered: false,
        })),
      };
    case "/api/v1/duels/lobby":
      return { active: [], localDate: "2026-01-15", energyLeft: 3, energyMax: 3, opponents: [{ id: "o1", maskedName: "Nova K.", grade: 1, relation: "RANDOM", buddyColor: "#22D3EE", buddyName: "Nova", weeklySp: 0 }], incoming: [], history: [], rules: [] };
    case "/api/v1/duels/start":
      return {
        duel: { id: "visual-duel", mode: "RANDOM", status: "IN_PROGRESS", opponent: { id: "o1", maskedName: "Nova K." }, questions },
        energyLeft: 2,
      };
    case "/api/v1/events/hub":
      return { sundayMeteorOpen: true, sundayWindowNotice: "", creatorQuarter: "2026-Q1", creatorTheme: "", creatorEntries: [] };
    case "/api/v1/events/sunday-meteor/start":
      return { sessionId: "visual-meteor", questions };
    default:
      return null;
  }
}
