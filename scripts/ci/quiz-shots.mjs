/**
 * AstroQuiz papers for the visual preview: an answer that was just saved, the same paper opened again, the
 * question asked when an answer cannot be saved, and every way out of a paper. The last shot also checks in a real
 * browser what a picture cannot show: a reload, a header link, the Back button and a language switch lose nothing.
 */

import http from "node:http";

const PAPER = "G3-HOTS-01";
const TITLE = { en: "Grade 3 Heuristics HOTS Paper", id: "Kertas HOTS Heuristik Kelas 3" };
const COUNT = 16;
const ELAPSED_SEC = 754;

const LABELS = {
  en: { back: "Back to Papers", report: "/en/report" },
  id: { back: "Kembali ke Daftar Kertas", report: "/id/report" },
};
// Older builds call the same button "Submit Answer".
const SAVE_BUTTON = /^(Simpan & Lanjut|Kirim Jawaban|Save & Next|Submit Answer)$/;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

/** Some browser calls wait forever when a page is stuck, and a stuck shot would hold up the whole job. */
async function withDeadline(work) {
  let step = "the start";
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no progress for too long after: ${step}`)), 75_000);
  });
  try {
    await Promise.race([work((next) => (step = next)), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** A small stand-in for the API that remembers answers, so opening a paper again shows what was really saved. */
function quizApi() {
  const state = { opened: false, drafts: {}, failSaves: false };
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
  /** Returns null for a save that must fail. */
  function respond(url, body) {
    const locale = url.searchParams.get("locale") === "en" ? "en" : "id";
    if (url.pathname === "/api/v1/astro-quiz/papers") {
      const paper = {
        code: PAPER,
        grade: 3,
        category: "HOTS",
        title: TITLE[locale],
        questionCount: COUNT,
        status: state.opened ? "IN_PROGRESS" : "NOT_STARTED",
        bestScore: 0,
        weeklyDeadline: "2026-01-18",
      };
      return { papers: [paper], supplyPodClaimedThisWeek: false };
    }
    if (url.pathname.endsWith("/save")) {
      if (state.failSaves) return null;
      Object.assign(state.drafts, JSON.parse(body).drafts);
    }
    state.opened = true;
    return attempt(locale);
  }
  function handle(route) {
    const json = respond(new URL(route.request().url()), route.request().postData());
    return json ? route.fulfill({ json }) : route.abort("internetdisconnected");
  }
  return { state, respond, handle };
}

/**
 * A request sent while the page goes away cannot be intercepted, so this check runs against a real server: the
 * paper API above, the other fixtures, and the built site behind it.
 */
async function checkPageGone(page, shotInfo, otherFixtures, at) {
  const site = new URL(page.url()).origin;
  const api = quizApi();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, site);
      let body = "";
      for await (const chunk of req) body += chunk;
      if (url.pathname.startsWith("/api/v1/")) {
        const reply = url.pathname.startsWith("/api/v1/astro-quiz/")
          ? { status: 200, body: api.respond(url, body) }
          : otherFixtures(url.pathname, req.method, shotInfo);
        res.writeHead(reply.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(reply.body));
        return;
      }
      const file = await fetch(url);
      res.writeHead(file.status, { "Content-Type": file.headers.get("content-type") ?? "" });
      res.end(Buffer.from(await file.arrayBuffer()));
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const context = await page.context().browser().newContext({ serviceWorkers: "block", locale: "id-ID" });
  const saved = async (value, step) => {
    for (let i = 0; i < 50 && api.state.drafts[1]?.answer !== value; i += 1) {
      await new Promise((done) => setTimeout(done, 100));
    }
    const stored = api.state.drafts[1]?.answer;
    check(stored === value, `${step} did not save the typed answer (server has "${stored}")`);
  };
  try {
    const address = `http://127.0.0.1:${server.address().port}${shotInfo.route}`;
    const first = await context.newPage();
    await first.goto(address, { waitUntil: "networkidle" });
    // Only a tab opened by a page may close itself the way a person closes it.
    const [tab] = await Promise.all([
      context.waitForEvent("page"),
      first.evaluate((url) => void window.open(url), address),
    ]);
    await tab.waitForLoadState("networkidle");
    await openPaper(tab);
    at("the paper opened on the real server");
    await answerBox(tab).fill("11");
    await tab.reload({ waitUntil: "networkidle" });
    await saved("11", "a reload");
    at("the reload saved");
    await openPaper(tab);
    const shown = await answerBox(tab).inputValue();
    check(shown === "11", `after a reload question 1 shows "${shown}"`);
    await answerBox(tab).fill("10");
    tab.evaluate(() => window.close()).catch(() => {
      // The tab is gone before it can answer.
    });
    await saved("10", "a closed tab");
    at("the closed tab saved");
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
  }
}

const byText = (page, label) => page.locator("main").getByRole("button", { name: label, exact: true });
const saveButton = (page) => page.locator("main form button[type=submit]").filter({ hasText: SAVE_BUTTON });
const answerBox = (page) => page.locator("#ans-answer");

async function start(page, shotInfo) {
  const api = quizApi();
  await page.context().route("**/api/v1/astro-quiz/**", api.handle);
  await page.reload({ waitUntil: "networkidle" });
  await openPaper(page);
  return api.state;
}

/** Starts or resumes the paper. Also finds the button of an older build, which the shots are compared with. */
const openButton = (page) =>
  page.locator("main").getByRole("button", { name: /^(Start|Resume|Mulai|Lanjutkan) / }).first();

async function openPaper(page) {
  await openButton(page).click();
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

/** Children don't see question codes, so look for the text of the question. */
function secondQuestion(page) {
  return page.getByText(/^Raka (punya 9 bintang|has 9 stars)/);
}

async function answerFirst(page, value) {
  await answerBox(page).fill(value);
  await saveButton(page).click();
  await secondQuestion(page).waitFor({ state: "visible" });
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
  await openPaper(page);
  // The question numbers and the answer in one picture, also on a phone.
  await answerBox(page).evaluate((el) => el.scrollIntoView({ block: "end" }));
  await stillClock(page);
}

async function showList(page, shotInfo) {
  await start(page, shotInfo);
  await byText(page, LABELS[shotInfo.locale].back).click();
  await openButton(page).waitFor({ state: "visible" });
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

async function checkWaysOut(page, shotInfo, _viewport, otherFixtures) {
  await withDeadline(async (at) => {
    await checkPageGone(page, shotInfo, otherFixtures, at);
    await checkNavigation(page, shotInfo, at);
  });
}

async function checkNavigation(page, shotInfo, at) {
  const { locale } = shotInfo;
  const api = await start(page, shotInfo);
  at("the paper opened");
  const savedValue = () => api.drafts[1]?.answer;
  const reopened = async (value, step) => {
    await openPaper(page);
    const shown = await answerBox(page).inputValue();
    check(shown === value, `after ${step} question 1 shows "${shown}" instead of "${value}"`);
  };

  // A link in the header, then the browser's own Back and Forward buttons.
  await answerBox(page).fill("12");
  await page.locator(`header a[href="${LABELS[locale].report}"]`).first().click();
  await page.waitForURL(`**${LABELS[locale].report}`);
  check(savedValue() === "12", `the header link did not save the typed answer (server has "${savedValue()}")`);
  await page.goBack();
  await page.waitForURL(`**${shotInfo.route}`);
  await reopened("12", "a header link");
  at("the header link saved");
  await answerBox(page).fill("13");
  await page.goForward();
  // The address changes first; the page follows once the answer is saved.
  await answerBox(page).waitFor({ state: "hidden" });
  check(savedValue() === "13", `the browser button did not save the typed answer (server has "${savedValue()}")`);
  await page.goBack();
  await page.waitForURL(`**${shotInfo.route}`);
  await reopened("13", "the browser's Forward button");
  at("the Forward button saved");

  // Without a connection the link is held back, and the answer stays.
  api.failSaves = true;
  await answerBox(page).fill("14");
  await page.locator(`header a[href="${LABELS[locale].report}"]`).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible", timeout: 5_000 });
  check(new URL(page.url()).pathname === shotInfo.route, `left the paper for ${page.url()} without saving`);
  await dialog.getByRole("button").first().click();
  check((await answerBox(page).inputValue()) === "14", "the answer that could not be saved is gone");
  at("the page was held back without a connection");

  // The language switch keeps the paper open, with the answer in it, and saves it once the connection is back.
  await page.locator("header button", { hasText: /^ID$/ }).click();
  await page.waitForURL("**/en/astro-quiz");
  await page.getByText(TITLE.en).waitFor({ state: "visible" });
  check((await answerBox(page).inputValue()) === "14", "the language switch lost the answer");
  api.failSaves = false;
  await saveButton(page).click();
  await secondQuestion(page).waitFor({ state: "visible" });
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
