/**
 * The bell and the Star Duels lobby for the visual preview. The steps also check in a real browser what the unit tests
 * can't: that a message leads to its page, and that typed answers survive a reload.
 */

const pilot = (id, maskedName, relation, extra) => ({
  id,
  maskedName,
  grade: 1,
  relation,
  buddyColor: { ani: "#22D3EE", budi: "#FBBF24", cici: "#A855F7" }[id],
  buddyName: { ani: "Cosmic A. N.", budi: "Turbo B. P.", cici: "Starry C. R." }[id],
  weeklySp: 40,
  ...extra,
});
const PILOTS = [
  pilot("budi", "B. P.", "CLASSMATE", { crewmate: true }),
  pilot("ani", "A. N.", "CLASSMATE"),
  pilot("cici", "C. R.", "RANDOM"),
];

const NOTIFICATIONS = [
  { id: "duel:reply-1", type: "DUEL_INCOMING", read: false, pilotName: "A. N." },
  { id: "assignment:1", type: "ASSIGNMENT_NEW", read: false, assignment: "Latihan Penjumlahan" },
  { id: "meteor:2026-01-18", type: "SUNDAY_METEOR", read: true },
  { id: "gift:2026-01-15", type: "BONUS_GIFT", read: true, rewardAc: 2 },
  { id: "weekly-goal:2026-01-12", type: "WEEKLY_GOAL_REACHED", read: true },
];

const LABELS = {
  en: {
    more: "More Options", bell: "Notifications", duelMessage: "challenged you", accept: "Accept Duel",
    random: "Challenge a Random Pilot", go: "Start · 1", crew: "My Star Crew", submit: "Finish & Compare Scores",
    lobby: "Back to Duel Lobby", resume: "Resume against", filled: "3 of 5 filled in",
  },
  id: {
    more: "Menu Lainnya", bell: "Notifikasi", duelMessage: "menantangmu", accept: "Terima Duel",
    random: "Tantang Pilot Acak", go: "Mulai · 1", crew: "Kru Bintangku", submit: "Selesai & Bandingkan Skor",
    lobby: "Kembali ke Lobi Duel", resume: "Lanjutkan duel melawan", filled: "3 dari 5 terisi",
  },
};

function duel(locale) {
  return {
    id: "visual-duel",
    mode: "RANDOM",
    direction: "OUTGOING",
    status: "IN_PROGRESS",
    opponent: PILOTS[2],
    playerScore: 0,
    opponentScore: 0,
    rewardSp: 0,
    createdAt: "2026-01-15T03:00:00Z",
    questions: [3, 5, 2, 6, 4].map((n, i) => ({
      id: `visual-sum-${i}`,
      templateCode: "visual_sum",
      seed: i,
      grade: 1,
      skillCode: "sum",
      skillName: "sum",
      curriculumCode: "SINGAPORE_MOE",
      difficulty: 1,
      inputType: "single_numeric",
      locale,
      stem: locale === "id" ? `Berapa ${n} + 7?` : `What is ${n} + 7?`,
      ttsText: "",
      hints: [],
      parts: [{ key: "answer" }],
    })),
  };
}

const press = (page, name) => page.getByRole("button", { name }).first().click();

async function openBell(page, { locale, viewport }) {
  const label = LABELS[locale];
  if (viewport === "mobile") await press(page, label.more);
  await page.getByRole("button", { name: label.bell }).locator("visible=true").first().click();
  await page.getByText(label.duelMessage).locator("visible=true").first().waitFor();
}

async function followDuelMessage(page, shot) {
  await openBell(page, shot);
  await page.getByText(LABELS[shot.locale].duelMessage).locator("visible=true").first().click();
  await page.waitForURL(`**/${shot.locale}/star-duels?tab=incoming`);
  await page.getByRole("button", { name: LABELS[shot.locale].accept }).waitFor();
}

async function askToStart(page, { locale }) {
  await press(page, LABELS[locale].random);
  await page.getByRole("dialog").waitFor();
}

async function filterCrew(page, { locale }) {
  await press(page, LABELS[locale].crew);
}

async function resumeAfterReload(page, shot) {
  const label = LABELS[shot.locale];
  await askToStart(page, shot);
  await press(page, label.go);
  for (const [i, value] of ["10", "12", "9"].entries()) await page.locator(`#duel-ans-${i}-answer`).fill(value);
  shot.lobby = { active: [duel(shot.locale)] };
  await page.reload({ waitUntil: "networkidle" });
  await press(page, label.resume);
  await page.getByText(label.filled).waitFor();
  const first = await page.locator("#duel-ans-0-answer").inputValue();
  if (first !== "10") throw new Error(`answer lost after a reload: "${first}"`);
}

async function sendWithEmptyBoxes(page, shot) {
  await resumeAfterReload(page, shot);
  await press(page, LABELS[shot.locale].submit);
  await page.getByRole("dialog").waitFor();
}

const shot = (name, locale, viewport, steps, extra) => ({
  id: `${locale}-${name}-${viewport}`,
  route: `/${locale}/star-duels`,
  locale,
  viewport,
  authenticated: true,
  student: { grade: 1 },
  steps,
  lobby: {},
  ...extra,
});
const bell = { notifications: NOTIFICATIONS, route: "/id/star-crew" };

export const BELL_DUEL_SHOTS = [
  ...["mobile", "tablet", "desktop"].map((v) => shot("bell", "id", v, openBell, bell)),
  shot("bell", "en", "mobile", openBell, { ...bell, route: "/en/star-crew" }),
  shot("bell-to-duel", "id", "mobile", followDuelMessage, bell),
  shot("bell-to-duel", "id", "desktop", followDuelMessage, bell),
  ...["mobile", "tablet", "desktop"].map((v) => shot("duel-lobby", "id", v)),
  shot("duel-lobby", "en", "mobile"),
  shot("duel-lobby-crew", "id", "mobile", filterCrew),
  shot("duel-lobby-no-crew", "id", "mobile", filterCrew, { lobby: { opponents: [PILOTS[1]] } }),
  shot("duel-lobby-empty", "id", "mobile", undefined, { lobby: { opponents: [] } }),
  shot("duel-lobby-no-energy", "id", "mobile", undefined, { lobby: { energyLeft: 0 } }),
  shot("duel-start", "id", "mobile", askToStart),
  shot("duel-start", "en", "tablet", askToStart),
  shot("duel-resume", "id", "mobile", resumeAfterReload),
  shot("duel-send-empty", "id", "mobile", sendWithEmptyBoxes),
  shot("duel-send-empty", "en", "desktop", sendWithEmptyBoxes),
];

export function bellDuelFixture(pathname, { lobby, locale }) {
  if (!lobby) return null;
  switch (pathname) {
    case "/api/v1/duels/lobby":
      return {
        active: [],
        localDate: "2026-01-15",
        energyLeft: 2,
        energyMax: 3,
        opponents: PILOTS,
        incoming: [{ ...duel(locale), id: "reply-1", direction: "INCOMING", status: "PENDING", opponent: PILOTS[1], questions: undefined }],
        history: [],
        rules: [],
        ...lobby,
      };
    case "/api/v1/duels/start":
      return { duel: duel(locale), energyLeft: 1 };
    case "/api/v1/crew":
      return { crewCode: "482910375", formattedCode: "482-910-375", name: "Nebula", weeklyTotalSp: 0, members: [] };
    default:
      return null;
  }
}
