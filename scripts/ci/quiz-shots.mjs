/**
 * AstroQuiz papers for the visual preview: an answer that was just saved, the same paper opened again, the
 * question asked when an answer cannot be saved, and every way out of a paper. The last shot also checks in a real
 * browser what a picture cannot show: a reload, a header link, the Back button and a language switch lose nothing.
 */

const PAPER = "G3-HOTS-01";
const TITLE = { en: "Grade 3 Heuristics HOTS Paper", id: "Kertas HOTS Heuristik Kelas 3" };
const COUNT = 16;
const ELAPSED_SEC = 754;

const LABELS = {
  en: { open: "Start / Resume", back: "Back to Papers", report: "/en/report" },
  id: { open: "Mulai / Lanjutkan", back: "Kembali ke Daftar Kertas", report: "/id/report" },
};
// Older builds call the same button "Submit Answer".
const SAVE_BUTTON = /^(Simpan & Lanjut|Kirim Jawaban|Save & Next|Submit Answer)$/;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

/** A small stand-in for the API that remembers answers, so opening a paper again shows what was really saved. */
function quizApi() {
  const state = { opened: false, drafts: {}, saves: [], failSaves: false };
  const question = (index, locale) => ({
    id: `visual-quiz-q${index}`,
    templateCode: "VISUAL_QUIZ",
    seed: index,
    grade: 3,
    skillCode: "VISUAL_QUIZ",
    skillName: locale === "id" ? "Pola Bilangan" : "Number Patterns",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 3,
    inputType: "single_numeric",
    locale,
    stem:
      locale === "id"
        ? `Raka punya ${index + 7} bintang dan mendapat ${index + 6} bintang lagi. Berapa bintangnya sekarang?`
        : `Raka has ${index + 7} stars and gets ${index + 6} more. How many stars now?`,
    ttsText: "",
    hints: [],
    parts: [{ key: "answer" }],
  });
  const attempt = (locale) => ({
    paperCode: PAPER,
    title: TITLE[locale],
    grade: 3,
    category: "HOTS",
    status: "IN_PROGRESS",
    elapsedSec: ELAPSED_SEC,
    score: 0,
    totalQuestions: COUNT,
    supplyPodAwarded: false,
    supplyPodClaimedThisWeek: false,
    supplyPodRetryable: false,
    questions: Array.from({ length: COUNT }, (_, i) => ({
      index: i + 1,
      question: question(i + 1, locale),
      ...(state.drafts[i + 1] ? { draftAnswer: state.drafts[i + 1] } : {}),
    })),
  });
  async function handle(route) {
    const request = route.request();
    const url = new URL(request.url());
    const locale = url.searchParams.get("locale") === "en" ? "en" : "id";
    if (url.pathname === "/api/v1/astro-quiz/papers") {
      return route.fulfill({
        json: {
          papers: [
            {
              code: PAPER,
              grade: 3,
              category: "HOTS",
              title: TITLE[locale],
              questionCount: COUNT,
              status: state.opened ? "IN_PROGRESS" : "NOT_STARTED",
              bestScore: 0,
              weeklyDeadline: "2026-01-18",
            },
          ],
          supplyPodClaimedThisWeek: false,
        },
      });
    }
    if (url.pathname.endsWith("/save")) {
      if (state.failSaves) return route.abort("internetdisconnected");
      const { drafts } = request.postDataJSON();
      state.saves.push(drafts);
      Object.assign(state.drafts, drafts);
      return route.fulfill({ json: attempt(locale) });
    }
    state.opened = true;
    return route.fulfill({ json: attempt(locale) });
  }
  return { state, handle };
}

const byText = (page, label) => page.locator("main").getByRole("button", { name: label, exact: true });
const saveButton = (page) => page.locator("main form button[type=submit]").filter({ hasText: SAVE_BUTTON });
const answerBox = (page) => page.locator("#ans-answer");

async function start(page, shotInfo) {
  const api = quizApi();
  await page.context().route("**/api/v1/astro-quiz/**", api.handle);
  await page.reload({ waitUntil: "networkidle" });
  await openPaper(page, shotInfo.locale);
  return api.state;
}

async function openPaper(page, locale) {
  await byText(page, LABELS[locale].open).click();
  await answerBox(page).waitFor({ state: "visible" });
}

/** The running clock would make every comparison differ. */
async function stillClock(page) {
  await page
    .locator("main span.font-mono", { hasText: /^\d\d:\d\d:\d\d$/ })
    .first()
    .evaluate((el) => {
      const text = [...el.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
      if (text) text.data = "00:12:40";
    });
}

async function answerFirst(page, value) {
  await answerBox(page).fill(value);
  await saveButton(page).click();
  await page.getByText("visual-quiz-q2").waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
}

async function showSaved(page, shotInfo) {
  await start(page, shotInfo);
  await answerFirst(page, "15");
  await stillClock(page);
}

async function showReopened(page, shotInfo) {
  await start(page, shotInfo);
  await answerFirst(page, "15");
  await byText(page, LABELS[shotInfo.locale].back).click();
  await openPaper(page, shotInfo.locale);
  await stillClock(page);
}

async function showList(page, shotInfo) {
  await start(page, shotInfo);
  await byText(page, LABELS[shotInfo.locale].back).click();
  await byText(page, LABELS[shotInfo.locale].open).waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
}

async function showLeaveQuestion(page, shotInfo) {
  const api = await start(page, shotInfo);
  api.failSaves = true;
  await answerBox(page).fill("15");
  await byText(page, LABELS[shotInfo.locale].back).click();
  await page.getByRole("dialog").waitFor({ state: "visible", timeout: 5_000 });
  await stillClock(page);
}

async function checkWaysOut(page, shotInfo) {
  const { locale } = shotInfo;
  const api = await start(page, shotInfo);
  const savedValue = () => api.drafts[1]?.answer;
  const reopened = async (value, step) => {
    await openPaper(page, locale);
    const shown = await answerBox(page).inputValue();
    check(shown === value, `after ${step} question 1 shows "${shown}" instead of "${value}"`);
  };

  // A reload with an answer that was typed but not sent.
  await answerBox(page).fill("11");
  await page.reload({ waitUntil: "networkidle" });
  check(savedValue() === "11", `the reload did not save the typed answer (server has "${savedValue()}")`);
  await reopened("11", "a reload");

  // A link in the header, then the browser's own Back and Forward buttons.
  await answerBox(page).fill("12");
  await page.locator(`header a[href="${LABELS[locale].report}"]`).first().click();
  await page.waitForURL(`**${LABELS[locale].report}`);
  check(savedValue() === "12", `the header link did not save the typed answer (server has "${savedValue()}")`);
  await page.goBack();
  await page.waitForURL(`**${shotInfo.route}`);
  await reopened("12", "a header link");
  await answerBox(page).fill("13");
  await page.goForward();
  // The address changes first; the page follows once the answer is saved.
  await answerBox(page).waitFor({ state: "hidden" });
  check(savedValue() === "13", `the browser button did not save the typed answer (server has "${savedValue()}")`);
  await page.goBack();
  await page.waitForURL(`**${shotInfo.route}`);
  await reopened("13", "the browser's Forward button");

  // Without a connection the link is held back, and the answer stays.
  api.failSaves = true;
  await answerBox(page).fill("14");
  await page.locator(`header a[href="${LABELS[locale].report}"]`).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible", timeout: 5_000 });
  check(new URL(page.url()).pathname === shotInfo.route, `left the paper for ${page.url()} without saving`);
  await dialog.getByRole("button").first().click();
  check((await answerBox(page).inputValue()) === "14", "the answer that could not be saved is gone");

  // The language switch keeps the paper open, with the answer in it, and saves it once the connection is back.
  await page.locator("header button", { hasText: /^ID$/ }).click();
  await page.waitForURL("**/en/astro-quiz");
  await page.getByText(TITLE.en).waitFor({ state: "visible" });
  check((await answerBox(page).inputValue()) === "14", "the language switch lost the answer");
  api.failSaves = false;
  await saveButton(page).click();
  await page.getByText("visual-quiz-q2").waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
  check(savedValue() === "14", `the answer was not saved after the connection came back (server has "${savedValue()}")`);
  await stillClock(page);
}

const shot = (id, locale, viewport, steps) => ({
  id: `${locale}-quiz-${id}-${viewport}`,
  route: `/${locale}/astro-quiz`,
  locale,
  viewport,
  authenticated: true,
  steps,
});

export const QUIZ_SHOTS = [
  shot("saved", "id", "mobile", showSaved),
  shot("saved", "id", "tablet", showSaved),
  shot("saved", "id", "desktop", showSaved),
  shot("saved", "en", "mobile", showSaved),
  shot("reopened", "id", "mobile", showReopened),
  shot("list", "id", "mobile", showList),
  shot("leave", "id", "mobile", showLeaveQuestion),
  shot("ways-out", "id", "desktop", checkWaysOut),
];

/** The page loads once before the steps take over the paper requests. */
export function quizFixture(pathname) {
  return pathname === "/api/v1/astro-quiz/papers" ? { papers: [], supplyPodClaimedThisWeek: false } : null;
}
