import { discoverMovies } from "../academy-movies.mjs";

/**
 * Academy story movies for the visual preview. Each shot opens a lesson, plays the movie to its first challenge
 * and checks what a picture cannot show: every control is in view, drags work, and the page scrolls again outside
 * the movie. A failed check fails the shot.
 */

/** Phone heights are what is left between the browser bars. */
export const MOVIE_VIEWPORTS = {
  "phone-small": { name: "phone-small", width: 360, height: 512, touch: true },
  phone: { name: "phone", width: 360, height: 664, touch: true },
  "phone-landscape": { name: "phone-landscape", width: 640, height: 300, touch: true },
};

// Existing fixtures stay here until their movies move into lesson folders.
const legacy = {
  "g1-mm-l1": { grade: 1, title: "Membaca Jam (Tepat & Setengah)", drag: tapHandStillOnThree },
  "g1-mm-l2": { grade: 1, title: "Mengukur Panjang dengan Satuan", drag: tapFewerBlocks },
  "g1-mm-l3": { grade: 1, title: "Menghitung Total Koin", drag: tapPileWithMoreCoins },
  "g1-n10-l1": { grade: 1, title: "Menghitung Benda sampai 10", drag: tapBirdWithOneSeed },
  "g1-n10-l2": { grade: 1, title: "Mengenal Bilangan Nol", drag: tapRackWithOnePod },
  "g1-n10-l3": { grade: 1, title: "1 Lebihnya dan 1 Kurangnya", drag: tapWrongStepChoice },
  "g1-n10-l4": { grade: 1, title: "Urutan Posisi (ke-1 sampai ke-10)", drag: tapWrongFerryChoice },
  "g1-n10-l5": { grade: 1, title: "Bilangan sampai 10 dalam Huruf", drag: tapWrongLockerKey },
  "g1-n10-l6": { grade: 1, title: "Pasangan Bilangan 10", drag: tapWrongTrayTen },
  "g1-n10-l7": { grade: 1, title: "Bagian yang Hilang sampai 10", drag: tapWrongShownPart },
  "g1-sh-l1": { grade: 1, title: "Mengenal Sisi Bangun Datar", drag: tapTrianglePatch },
  "g1-sh-l2": { grade: 1, title: "Mengenal Bangun Datar", drag: tapDiamondName },
  "g1-sh-l3": { grade: 1, title: "Posisi Antrean (Gambar Diagram)", drag: tryPrediction(6) },
  "g1-sh-l4": { grade: 1, title: "Pola Bilangan", drag: tryPrediction(13) },
  "g1-sp-l1": { grade: 1, title: "Pengurangan sampai 20", drag: peelSticker },
  "g1-sp-l2": { grade: 1, title: "Pengurangan sampai 100", drag: tapWrongBiscuitPredict },
  "g1-sp-l3": { grade: 1, title: "Bilangan yang Hilang (Penjumlahan)", drag: tapWrongFogPredict },
  "g1-sp-l4": { grade: 1, title: "Mengurangi sampai 10", drag: tapWrongCampPredict },
  "g1-sp-l5": { grade: 1, title: "Keluarga Fakta: Penjumlahan dan Pengurangan", drag: tapWrongStationTicket },
  "g1-tg-l1": { grade: 1, title: "Membaca Grafik Gambar Bintang", drag: tryPrediction(1) },
  "g1-tg-l2": { grade: 1, title: "Menukar Token (Peragakan Langkah)", drag: tryPrediction(13) },
  "g1-tg-l3": { grade: 1, title: "Kelompok Sama & Penjumlahan Berulang", drag: tryPrediction(7) },
  "g1-tg-l4": { grade: 1, title: "Membandingkan Baris Grafik Gambar", drag: tryPrediction(15) },
  "g1-tg-l5": { grade: 1, title: "Terbanyak dan Terkecil pada Grafik Gambar", drag: tryPrediction(2) },
  "g1-tg-l6": { grade: 1, title: "Soal Cerita Grafik Gambar", drag: tryPrediction(4) },
  "g1-tg-l7": { grade: 1, title: "Tally dan Baris Grafik Gambar", drag: tryPrediction(6) },
  "g1-wn-l1": { grade: 1, title: "Hitung Maju & Penjumlahan sampai 20", drag: rideLift, then: chooseStart },
  "g1-wn-l2": { grade: 1, title: "Puluhan dan Satuan sampai 100", drag: dragRocks },
  "g1-wn-l3": { grade: 1, title: "Bilangan Tepat Sebelum & Sesudah", drag: tapWrongBeforeChoice },
  "g1-wn-l4": { grade: 1, title: "Terbesar & Terkecil sampai 20", drag: tapWrongCrystalChoice },
  "g1-wn-l5": { grade: 1, title: "Menjumlahkan Tiga Bilangan", drag: tapWrongGemPair },
  "g1-wn-l6": { grade: 1, title: "Penjumlahan sampai 100", drag: tapWrongSolarChoice },
  "g1-wn-l7": { grade: 1, title: "Strategi Membuat 10", drag: tapWrongShownPart },
  "g2-bm-l1": { grade: 2, title: "Menyelesaikan Soal 'Lebih Banyak' dengan Model Batang", drag: tapWrongBarChoice },
  "g2-tm-l1": { grade: 2, title: "Membaca Jam per 5 Menit", drag: dragClockHand },
  "g3-ap-l1": { grade: 3, title: "Luas dan Keliling", drag: dragPanelCorner },
  "g3-md-l1": { grade: 3, title: "Mengemas Kristal Bintang dengan Sisa", drag: packCrystalBox },
  "g4-dec-l1": { grade: 4, title: "Menjumlahkan Persepuluhan & Perseratusan", drag: tapWrongDistance },
  "g4-fm-l1": { grade: 4, title: "Menyelaraskan Mercusuar Antariksa dengan KPK", drag: tapWrongFlashTime },
  "g5-rv-l1": { grade: 5, title: "Menyelesaikan Soal Rasio dengan Unit", drag: tapHalfOfGems, then: shareGems },
};

const LESSONS = await discoverMovies(legacy, { tryPrediction, swipe, check });

const shot = (lesson, viewport) => ({
  id: `id-movie-${lesson}-${viewport}`,
  route: "/id/academy",
  locale: "id",
  viewport,
  authenticated: true,
  lesson,
  init: speedUpMovie,
  steps: playToFirstChallenge,
});

export const MOVIE_SHOTS = [
  ...Object.keys(LESSONS).flatMap((lesson) => [shot(lesson, "phone-small"), shot(lesson, "phone-landscape")]),
  shot("g1-wn-l1", "phone"),
  shot("g1-wn-l1", "tablet"),
  shot("g1-wn-l1", "desktop"),
  // This movie has the most buttons.
  shot("g3-ap-l1", "phone"),
  shot("g3-ap-l1", "tablet"),
  shot("g3-ap-l1", "desktop"),
];

export function academyFixture(pathname, shotInfo, makeQuestion) {
  const lesson = LESSONS[shotInfo.lesson];
  if (!lesson) return null;
  const summary = {
    code: shotInfo.lesson,
    title: lesson.title,
    ageBand: "6-8",
    completionPct: 0,
    scrollEarned: false,
    skillCode: "visual-skill",
  };
  if (pathname === "/api/v1/academy/topics") {
    const topic = { code: "visual-topic", grade: lesson.grade, title: "Topik", ageBand: "6-8", scrollsEarned: 0, totalScrolls: 1 };
    return { topics: [{ ...topic, lessons: [summary] }] };
  }
  if (pathname === `/api/v1/academy/lessons/${shotInfo.lesson}`) {
    return {
      ...summary,
      topicCode: "visual-topic",
      storyVideoTitle: lesson.title,
      conceptVideoTitle: lesson.title,
      doAndLearn: [{ index: 1, question: makeQuestion(1, shotInfo.locale), solved: false, lastWrong: false }],
      selfCheck: [{ key: "visual", label: "Aku bisa", checked: false }],
    };
  }
  return null;
}

/** Runs in the page before it loads. The movie follows the frame time, so faster frames play it faster. */
function speedUpMovie() {
  const nextFrame = window.requestAnimationFrame.bind(window);
  // Give every callback in a refresh the same time, even on a busy CI worker.
  let previous;
  let elapsed = 0;
  let remaining = Infinity;
  // Hold the first turn during drags, closing and reopening.
  window.requestAnimationFrame = (callback) => nextFrame((time) => {
    if (time !== previous) {
      previous = time;
      if (remaining === Infinity && document.querySelector("dialog:modal")?.textContent.includes("Giliranmu!")) {
        remaining = 0;
      }
      if (remaining > 0) {
        elapsed += 100;
        remaining -= 1;
      }
    }
    callback(elapsed);
  });

  // Finish the spoken line and interaction effects, then hold the timestamp
  // while still letting browser layout and Playwright callbacks run.
  window.advanceMovie = (frames) => new Promise((resolve) => {
    remaining = frames;
    const check = () => remaining ? window.requestAnimationFrame(check) : resolve();
    window.requestAnimationFrame(check);
  });
  delete window.speechSynthesis;
}

function advanceMovie(page, frames) {
  return page.evaluate((count) => window.advanceMovie(count), frames);
}

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const isOpen = (page) => page.evaluate(() => Boolean(document.querySelector("dialog:modal")));
const waitOpen = (page, open, step) =>
  page
    .waitForFunction((want) => Boolean(document.querySelector("dialog:modal")) === want, open, { timeout: 4_000 })
    .catch(() => check(false, `the movie did not ${open ? "open" : "close"} after ${step}`));
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));

async function playToFirstChallenge(page, shotInfo, viewport) {
  // Recorded speech otherwise holds cues for real-time audio playback.
  await page.route("**/audio/movies/**", (route) => route.abort());
  await page.locator("main button", { hasText: /Buka|Mulai/ }).first().click({ timeout: 15_000 });
  const start = page.getByRole("button", { name: /Film interaktif/ });
  await start.waitFor({ state: "visible", timeout: 15_000 });
  await start.scrollIntoViewIfNeeded();
  const press = (target) => (viewport.touch ? target.tap() : target.click());

  // Older builds keep the lesson in memory. Newer builds include it in the URL.
  const lessonUrl = page.url();
  const { pathname, searchParams } = new URL(lessonUrl);
  check(pathname === shotInfo.route, `unexpected Academy path: ${pathname}`);
  if (searchParams.has("lesson")) {
    check(searchParams.get("lesson") === shotInfo.lesson, `wrong lesson: ${lessonUrl}`);
  }

  await press(start);
  await waitOpen(page, true, "Play");
  await page.getByText("Giliranmu!").first().waitFor({ state: "visible", timeout: 60_000 });
  await advanceMovie(page, 60);
  await checkControls(page, shotInfo);
  const touch = await page.context().newCDPSession(page);
  if (viewport.touch) await LESSONS[shotInfo.lesson].drag(page, touch);

  // Leaving keeps the lesson open and gives the page back.
  const before = await scrollY(page);
  if (viewport.touch) await page.evaluate(() => window.history.back());
  else await page.keyboard.press("Escape");
  await waitOpen(page, false, viewport.touch ? "the back button" : "Escape");
  const next = page.getByRole("button", { name: /Lanjutkan/ });
  await next.waitFor({ state: "visible", timeout: 4_000 });
  check(await next.evaluate((el) => el === document.activeElement), "the keyboard focus did not return to the movie");
  check(page.url() === lessonUrl, `left the lesson page for ${page.url()}`);
  check((await scrollY(page)) === before, `the page jumped from ${before} to ${await scrollY(page)}`);

  if (viewport.touch) {
    // A swipe that starts on the movie scrolls the page and does not open it again.
    const box = await next.boundingBox();
    const y = Math.max(box.y, 0) + (Math.min(box.y + box.height, viewport.height) - Math.max(box.y, 0)) / 2;
    const x = box.x + box.width / 2;
    const release = await swipe(touch, [[x, y], [x, y + (before > 60 ? 120 : -120)]]);
    await release();
    await page
      .waitForFunction((from) => Math.abs(window.scrollY - from) > 30, before, { timeout: 2_000 })
      .catch(async () => check(false, `a swipe on the movie moved the page from ${before} to ${await scrollY(page)}`));
    // The page glides on after a swipe, and a tap during that time only stops it.
    await page.waitForFunction(
      () => {
        const last = window.lastScroll ?? { y: -1, still: 0 };
        window.lastScroll = { y: window.scrollY, still: last.y === window.scrollY ? last.still + 1 : 0 };
        return window.lastScroll.still >= 5;
      },
      null,
      { polling: 50, timeout: 5_000 }
    );
    check(!(await isOpen(page)), "a swipe on the movie opened it");
  }

  await next.scrollIntoViewIfNeeded();
  await press(next);
  await waitOpen(page, true, "Continue");
  await page.getByText("Giliranmu!").first().waitFor({ state: "visible", timeout: 4_000 });
  await LESSONS[shotInfo.lesson].then?.(page, shotInfo, press);
  await advanceMovie(page, 10);
}

/** Everything the learner needs is inside the screen, on top, and big enough for a finger. */
async function checkControls(page, shotInfo) {
  const report = await page.evaluate(() => {
    const dialog = document.querySelector("dialog:modal");
    const controls = [...dialog.querySelectorAll('button, input, [role="button"], [role="slider"]')];
    // Fullscreen is an extra that phones held sideways have no room for.
    const targets = controls.filter((el) => el.getClientRects().length > 0).map((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        name: el.getAttribute("aria-label") || el.textContent.trim(),
        html: el instanceof HTMLElement,
        rect: [r.x, r.y, r.width, r.height].map(Math.round),
        inside: r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1,
        reachable: Boolean(top && el.contains(top)),
      };
    });
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round);
    };
    const line = [...dialog.querySelectorAll("p[aria-hidden]")].pop();
    return {
      screen: [window.innerWidth, window.innerHeight],
      dialog: box(dialog),
      stage: box(dialog.querySelector("svg[viewBox]")),
      line: box(line),
      lineFits: line.scrollHeight <= line.clientHeight + 1,
      scrolls: [...dialog.querySelectorAll("div")].some((el) => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === "auto"),
      targets,
    };
  });
  console.log(`${shotInfo.id} ${JSON.stringify(report)}`);
  const [width, height] = report.screen;
  check(report.dialog.join() === [0, 0, width, height].join(), `the movie covers ${report.dialog} of ${width}x${height}`);
  check(report.stage[3] >= height * 0.4, `the stage is only ${report.stage[3]} px tall`);
  check(report.lineFits && !report.scrolls, "the subtitle or the buttons do not fit");
  for (const name of ["Jeda", "Pindah ke bagian lain", "Matikan suara", "Tutup film"]) {
    check(report.targets.some((target) => target.name === name), `"${name}" is hidden`);
  }
  for (const { name, html, rect, inside, reachable } of report.targets) {
    // A drawing may reach past the edge of the stage, but buttons may not.
    check(reachable && (inside || !html), `"${name}" is not in view at ${rect}`);
    check(!html || (rect[2] >= 48 && rect[3] >= 48), `"${name}" is only ${rect[2]}x${rect[3]} px`);
  }
}

/** One finger that moves over the points. The browser may still turn it into a scroll, like on a phone. */
async function swipe(touch, points) {
  const at = ([x, y]) => [{ x: Math.round(x), y: Math.round(y) }];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(points[0]) });
  for (let i = 1; i < points.length; i += 1) {
    for (let step = 1; step <= 8; step += 1) {
      const k = step / 8;
      const between = points[i].map((value, axis) => points[i - 1][axis] + (value - points[i - 1][axis]) * k);
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(between) });
    }
  }
  return () => touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function peelSticker(page) {
  const status = page.locator('dialog [role="status"]').first();
  const before = await status.textContent({ timeout: 3_000 });
  check(before === "Diberikan: 0 • Sisa: 14", `expected starting sticker status, got ${before}`);
  await page.getByRole("button", { name: "Berikan 1" }).tap();
  await page.waitForFunction((el) => el.textContent === "Diberikan: 1 • Sisa: 13", await status.elementHandle(), { timeout: 3_000 });
}

async function rideLift(page) {
  const floor = page.locator('dialog [role="status"]').first();
  await page.getByRole("button", { name: "Naik" }).tap();
  await page.waitForFunction((el) => el.textContent === "Lantai 5", await floor.elementHandle(), { timeout: 3_000 });
}

/** Goes on to 5 + 13, where the learner chooses a start before the lift can move. The picture shows that choice. */
async function chooseStart(page, shotInfo, press) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const appears = (name, step) => button(name).waitFor({ state: "visible", timeout: 60_000 }).catch(() => check(false, `no "${name}" after ${step}`));
  const live = (name) =>
    page.locator('dialog button[aria-disabled="false"]', { hasText: name }).waitFor({ state: "visible", timeout: 60_000 }).catch(() => check(false, `"${name}" stays at rest`));
  const floor = (value) =>
    page
      .waitForFunction((want) => document.querySelector('dialog [role="status"]')?.textContent === want, `Lantai ${value}`, { timeout: 6_000 })
      .catch(() => check(false, `the lift did not reach floor ${value}`));
  // The first ride may be under way already.
  const shown = () => page.locator('dialog [role="status"]').first().textContent({ timeout: 4_000 });
  for (let tries = 0; !(await shown()).endsWith(" 7"); tries += 1) {
    check(tries < 20, `the first ride stopped at ${await shown()}`);
    await press(button("Naik"));
    await advanceMovie(page, 9);
  }
  await live("Buka!");
  await checkControls(page, shotInfo);
  await press(button("Buka!"));
  await advanceMovie(page, 180);
  await live("Naik");
  for (let up = 0; up < 5; up += 1) await press(button("Naik"));
  await floor(12);
  await press(button("Buka!"));
  await advanceMovie(page, 180);

  const [five, thirteen] = ["Mulai dari lantai 5", "Mulai dari lantai 13"];
  await appears(five, "the second battery");
  check((await button("Naik").count()) === 0, "the lift can move before a start is chosen");
  await advanceMovie(page, 24);
  await checkControls(page, shotInfo);
  await press(button(thirteen));
  await advanceMovie(page, 15);
  await live("Naik");
  await floor(13);
  await checkControls(page, shotInfo);
  await press(button("Ganti lantai mulai"));
  await appears(five, "Ganti");
  await advanceMovie(page, 24);
  await checkControls(page, shotInfo);
}

async function dragRocks(page, touch) {
  const area = await page.getByTestId("sweep-area").boundingBox();
  // One row of rocks, so the bag does not fill up and end the challenge.
  const y = area.y + area.height * 0.2;
  const release = await swipe(touch, [[area.x + 12, y], [area.x + area.width - 12, y]]);
  await release();
  const count = await page.locator('dialog [role="status"]').first().textContent({ timeout: 2_000 });
  check(count !== "0/10", "a swipe over the rocks picked none");
}

async function tapBirdWithOneSeed(page) {
  await page.getByRole("button", { name: "Burung dengan satu biji", exact: true }).first().tap();
  await page
    .locator("dialog p[aria-live]", { hasText: "Cari burung yang punya dua biji" })
    .waitFor({ state: "attached", timeout: 2_000 })
    .catch(() => check(false, "tapping a bird with one seed gave no hint"));
}

async function tapHandStillOnThree(page) {
  await page.getByRole("button", { name: "Tepat di angka 3", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="Tepat di angka 3"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping the hand still on 3 did not mark it tried"));
}

async function tapFewerBlocks(page) {
  await page.getByRole("button", { name: "Lebih sedikit", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: "Lebih sedikit" })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping Lebih sedikit did not mark it tried"));
}

async function tapPileWithMoreCoins(page) {
  await page.getByRole("button", { name: "5 × koin 1", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="5 × koin 1"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping the pile with more coins did not mark it tried"));
}

async function tapRackWithOnePod(page) {
  await page.getByRole("button", { name: "Rak dengan 1 tabung", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="Rak dengan 1 tabung"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping the rack with one pod did not mark it tried"));
}

async function tapWrongStepChoice(page) {
  await page.getByRole("button", { name: "8", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^8$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 8 did not mark it tried"));
}

async function tapWrongFerryChoice(page) {
  await page.getByRole("button", { name: "ke-3", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: "ke-3" })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping ke-3 did not mark it tried"));
}

async function tapWrongLockerKey(page) {
  await page.getByRole("button", { name: "7", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^7$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 7 did not mark it tried"));
}

async function tapWrongTrayTen(page) {
  await page.getByRole("button", { name: "10", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^10$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 10 did not mark it tried"));
}

async function tapWrongShownPart(page) {
  await page.getByRole("button", { name: "5", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^5$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 5 did not mark it tried"));
}

async function tapWrongBeforeChoice(page) {
  await page.getByRole("button", { name: "15", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^15$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 15 did not mark it tried"));
}

async function tapWrongGemPair(page) {
  await page.getByRole("button", { name: "Peti 6 + Peti 7", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="Peti 6 + Peti 7"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping Peti 6 + Peti 7 did not mark it tried"));
}

async function tapWrongSolarChoice(page) {
  await page.getByRole("button", { name: "86", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^86$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 86 did not mark it tried"));
}

async function tapWrongCrystalChoice(page) {
  await page.getByRole("button", { name: "9", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^9$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 9 did not mark it tried"));
}

async function tapTrianglePatch(page) {
  await page.getByRole("button", { name: "Penutup Segitiga", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="Penutup Segitiga"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping the triangle patch did not mark it tried"));
}

async function tapDiamondName(page) {
  await page.getByRole("button", { name: "Wajik", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: "Wajik" })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping Wajik did not mark it tried"));
}

async function tapWrongBarChoice(page) {
  const shorter = page.locator("dialog button", { hasText: "Lebih pendek" });
  await shorter.tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: "Lebih pendek" })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping Lebih pendek did not mark it tried"));
}

function tryPrediction(value) {
  return async (page) => {
    const button = page.getByRole("button", { name: String(value), exact: true });
    await button.tap();
    check((await button.getAttribute("aria-disabled")) === "true", "prediction did not give feedback");
  };
}

async function tapWrongFlashTime(page) {
  await page.getByRole("button", { name: "15 detik", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="15 detik"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 15 detik did not mark it tried"));
}

async function tapHalfOfGems(page) {
  await page.getByRole("button", { name: "24 permata di satu unit" }).tap();
  await page
    .locator('dialog button[aria-disabled="true"][aria-label="24 permata di satu unit"]')
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 24 did not mark it tried"));
}

/** Goes on to the second challenge, where every tap puts one gem in each unit. */
async function shareGems(page, shotInfo, press) {
  await press(page.getByRole("button", { name: "6 permata di satu unit", exact: true }));
  const share = page.getByRole("button", { name: "Satu ke setiap unit", exact: true });
  await advanceMovie(page, 180);
  await share.waitFor({ state: "visible", timeout: 10_000 }).catch(() => check(false, "the tray did not open after 6"));
  for (let round = 0; round < 2; round += 1) await press(share);
  await advanceMovie(page, 10);
  const status = await page.locator('dialog [role="status"]').first().textContent({ timeout: 2_000 });
  check(status === "Isi tiap unit: 2 • Sisa: 32", `sharing twice shows ${status}`);
  await checkControls(page, shotInfo);
}

async function dragClockHand(page, touch) {
  const dial = page.getByTestId("dial");
  const box = await dial.boundingBox();
  const [cx, cy, r] = [box.x + box.width / 2, box.y + box.height / 2, box.width * 0.35];
  const around = [0, 30, 60, 90].map((deg) => [cx + r * Math.sin((deg * Math.PI) / 180), cy - r * Math.cos((deg * Math.PI) / 180)]);
  const release = await swipe(touch, around);
  const minute = await dial.getAttribute("aria-valuenow");
  await release();
  check(minute === "15", `the clock hand was dragged to minute 15 and shows ${minute}`);
}

async function packCrystalBox(page) {
  const status = page.locator('dialog [role="status"]').first();
  const before = await status.textContent({ timeout: 3_000 });
  check(before === "Kotak: 0 • Sisa: 17", `expected starting crystal status, got ${before}`);
  await page.locator("dialog button", { hasText: "Kemas 1 kotak (+5)" }).tap();
  await page.waitForFunction((el) => el.textContent === "Kotak: 1 • Sisa: 12", await status.elementHandle(), { timeout: 3_000 });
}

async function dragPanelCorner(page, touch) {
  const corner = page.getByTestId("panel-corner");
  const before = await corner.getAttribute("aria-valuetext");
  const box = await corner.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const release = await swipe(touch, [[x, y], [x + box.width * 0.4, y + box.height * 0.8]]);
  const after = await corner.getAttribute("aria-valuetext");
  await release();
  check(after !== before, `the panel corner was dragged and the panel is still ${before}`);
}

async function tapWrongBiscuitPredict(page) {
  await page.getByRole("button", { name: "16", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^16$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 16 did not mark it tried"));
}

async function tapWrongFogPredict(page) {
  await page.getByRole("button", { name: "24", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^24$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 24 did not mark it tried"));
}

async function tapWrongCampPredict(page) {
  await page.getByRole("button", { name: "4", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: /^4$/ })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 4 did not mark it tried"));
}

async function tapWrongStationTicket(page) {
  await page.getByRole("button", { name: "3 − 8 = 5", exact: true }).tap();
  await page
    .locator('dialog button[aria-disabled="true"]', { hasText: "3 − 8 = 5" })
    .waitFor({ state: "visible", timeout: 2_000 })
    .catch(() => check(false, "tapping 3 − 8 = 5 did not mark it tried"));
}

async function tapWrongDistance(page) {
  await page.getByRole("button", { name: "1,59 km", exact: true }).tap();
  await page.locator("dialog p[aria-live]").filter({ hasText: "angka terakhir" }).waitFor({ timeout: 2000 });
}
