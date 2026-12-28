import { expect, test, type Page } from "@playwright/test";

type Locale = "en" | "id";

interface WarpQuestionFixture {
  index: number;
  question: {
    id: string;
    templateCode: string;
    seed: number;
    grade: number;
    skillCode: string;
    skillName: string;
    curriculumCode: string;
    difficulty: number;
    inputType: "single_numeric";
    locale: Locale;
    stem: string;
    ttsText: string;
    hints: string[];
    parts: { key: string }[];
  };
}

function makeQuestions(locale: Locale, count: number): WarpQuestionFixture[] {
  const stems = ["3 + 4 = ?", "5 + 6 = ?", "8 + 1 = ?"];
  return Array.from({ length: count }, (_, idx) => ({
    index: idx + 1,
    question: {
      id: `SW-Q${idx + 1}`,
      templateCode: "g3_add_fast",
      seed: 100 + idx,
      grade: 3,
      skillCode: "num-add-fast",
      skillName: "Fast Addition",
      curriculumCode: "SINGAPORE_MOE",
      difficulty: 1,
      inputType: "single_numeric",
      locale,
      stem: stems[idx] ?? `${idx + 1} + 1 = ?`,
      ttsText: stems[idx] ?? `${idx + 1} + 1`,
      hints: [],
      parts: [{ key: "answer" }],
    },
  }));
}

async function setupBaseMocks(page: Page, locale: Locale, getHubScore: () => number, sessionId: string) {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "stu-1",
          role: "STUDENT",
          displayName: "Pilot",
          grade: 3,
          preferredLocale: locale,
          timezone: "Asia/Jakarta",
        },
      },
    })
  );
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift**", (route) =>
    route.fulfill({ json: { claimable: false, rewardAc: 5 } })
  );
  await page.route("**/api/v1/super-nova/hub**", (route) => {
    const score = getHubScore();
    return route.fulfill({
      json: {
        isOpen: true,
        weeklyDiamondScore: score,
        history:
          score > 0
            ? [
                {
                  id: sessionId,
                  mode: "SUPER_WARP",
                  isPractice: false,
                  score,
                  recordedAt: "2026-12-01T04:00:00Z",
                },
              ]
            : [],
        historyPage: 1,
        historyPages: 1,
        historyPageSize: 20,
      },
    });
  });
}

function labels(locale: Locale) {
  const id = locale === "id";
  return {
    startWarp: id ? "Mulai Super Warp" : "Launch Super Warp",
    answerLabel: id ? "Jawabanmu" : "Your answer",
    check: id ? "Periksa" : "Check",
    pause: id ? "Jeda Setelah Soal Ini" : "Pause After This Question",
    finish: id ? "Selesaikan Sprint" : "Finish Sprint",
    finalizingBody: id
      ? "Jawabanmu sudah dikunci dan permainan dihentikan sementara kami menyimpan skormu."
      : "Your answers are locked and gameplay has stopped while we save your score.",
    lockedCount: (count: number, total: number) =>
      id ? `Jawaban terkunci: ${count} / ${total}` : `Locked answers: ${count} / ${total}`,
    serverErrorTitle: id ? "Skor Super Warp gagal disimpan" : "Could not save your Super Warp score",
    serverErrorBody: id
      ? "Terjadi kendala saat mencatat skormu. Jawabanmu tetap aman terkunci — ketuk Coba Kirim Lagi untuk mengirim jawaban yang sama persis."
      : "Something went wrong while recording your score. Your answers stay safely locked — tap Retry to submit the exact same answers again.",
    ambiguousErrorBody: id
      ? "Koneksi terputus atau waktu habis sebelum balasan diterima. Jawabanmu yang terkunci mungkin sudah dinilai — ketuk Coba Kirim Lagi untuk memeriksa atau mengirim ulang jawaban yang sama persis dengan aman."
      : "The connection dropped or timed out before we got a reply. Your locked answers may already have been graded — tap Retry to safely check or submit the exact same answers.",
    retry: id ? "Coba Kirim Lagi" : "Retry Submission",
    resultTitle: id ? "Super Warp Selesai!" : "Super Warp Finished!",
    resultScore: (score: number) =>
      id ? `Kamu berhasil menjawab ${score} soal!` : `You solved ${score} questions!`,
    backToHub: id ? "Kembali ke Hub Super Nova" : "Back to Super Nova Hub",
    timeLeftPrefix: id ? "Waktu Sprint" : "Sprint Time",
  };
}

for (const locale of ["en", "id"] as const) {
  test(`manual finish freezes answers & timers and retries identical snapshot after 503 (${locale})`, async ({
    page,
  }) => {
    const L = labels(locale);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    const sessionId = `warp-manual-${locale}`;
    let hubScore = 0;
    const payloads: unknown[] = [];
    let releaseFirst!: () => void;
    const firstPending = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    await setupBaseMocks(page, locale, () => hubScore, sessionId);
    await page.route("**/api/v1/super-nova/super-warp/start**", (route) =>
      route.fulfill({
        json: {
          sessionId,
          isPractice: false,
          durationSec: 120,
          autoSkipSec: 10,
          pausesLeft: 3,
          questions: makeQuestions(locale, 3),
        },
      })
    );
    await page.route("**/api/v1/super-nova/super-warp/finish**", async (route) => {
      payloads.push(route.request().postDataJSON());
      if (payloads.length === 1) {
        await firstPending;
        return route.fulfill({
          status: 503,
          json: { detail: "super nova score could not be recorded; try again" },
        });
      }
      hubScore = 2;
      return route.fulfill({
        json: {
          score: 2,
          hub: {
            isOpen: true,
            weeklyDiamondScore: 2,
            history: [
              {
                id: sessionId,
                mode: "SUPER_WARP",
                isPractice: false,
                score: 2,
                recordedAt: "2026-12-01T04:00:00Z",
              },
            ],
            historyPage: 1,
            historyPages: 1,
            historyPageSize: 20,
          },
        },
      });
    });

    await page.goto(`/${locale}/super-nova`);
    await page.getByRole("button", { name: L.startWarp }).click();

    await page.getByLabel(L.answerLabel).fill("7");
    await page.getByRole("button", { name: L.check }).click();
    await page.getByLabel(L.answerLabel).fill("11");

    await page.getByRole("button", { name: L.finish }).click();

    // Gameplay inputs and buttons disappear immediately on freeze.
    await expect(page.getByLabel(L.answerLabel)).toHaveCount(0);
    await expect(page.getByRole("button", { name: L.check })).toHaveCount(0);
    await expect(page.getByRole("button", { name: L.pause })).toHaveCount(0);
    await expect(page.getByRole("button", { name: L.finish })).toHaveCount(0);

    await expect(page.getByRole("status")).toContainText(L.finalizingBody);
    await expect(page.getByText(L.lockedCount(2, 3))).toBeVisible();

    const timerLocator = page.getByText(L.timeLeftPrefix);
    const frozenTimerText = await timerLocator.textContent();
    await page.waitForTimeout(1200);
    expect(await timerLocator.textContent()).toBe(frozenTimerText);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toEqual({
      sessionId,
      answers: {
        "1": { answer: "7" },
        "2": { answer: "11" },
      },
    });

    releaseFirst();

    await expect(page.getByLabel(L.answerLabel)).toHaveCount(0);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(L.serverErrorTitle);
    await expect(alert).toContainText(L.serverErrorBody);

    const retryBtn = page.getByRole("button", { name: L.retry });
    await expect(retryBtn).toBeVisible();
    const box = await retryBtn.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

    // No spurious automatic retry while waiting for user action.
    await page.waitForTimeout(1200);
    expect(payloads).toHaveLength(1);

    await retryBtn.click();
    await expect.poll(() => payloads.length).toBe(2);
    expect(payloads[1]).toEqual(payloads[0]);

    await expect(page.getByText(L.resultTitle)).toBeVisible();
    await expect(page.getByText(L.resultScore(2))).toBeVisible();

    await page.getByRole("button", { name: L.backToHub }).click();
    await expect(page.getByText("2 S").first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test(`timer expiry freezes snapshot and recovers from network disconnect (${locale})`, async ({
    page,
  }) => {
    const L = labels(locale);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    const sessionId = `warp-expiry-${locale}`;
    let hubScore = 0;
    const payloads: unknown[] = [];

    await setupBaseMocks(page, locale, () => hubScore, sessionId);
    await page.route("**/api/v1/super-nova/super-warp/start**", (route) =>
      route.fulfill({
        json: {
          sessionId,
          isPractice: false,
          durationSec: 3,
          autoSkipSec: 10,
          pausesLeft: 3,
          questions: makeQuestions(locale, 3),
        },
      })
    );
    await page.route("**/api/v1/super-nova/super-warp/finish**", async (route) => {
      payloads.push(route.request().postDataJSON());
      if (payloads.length === 1) {
        return route.abort("failed");
      }
      hubScore = 2;
      return route.fulfill({
        json: {
          score: 2,
          hub: {
            isOpen: true,
            weeklyDiamondScore: 2,
            history: [
              {
                id: sessionId,
                mode: "SUPER_WARP",
                isPractice: false,
                score: 2,
                recordedAt: "2026-12-01T04:00:00Z",
              },
            ],
            historyPage: 1,
            historyPages: 1,
            historyPageSize: 20,
          },
        },
      });
    });

    await page.goto(`/${locale}/super-nova`);
    await page.getByRole("button", { name: L.startWarp }).click();

    await page.getByLabel(L.answerLabel).fill("7");
    await page.getByRole("button", { name: L.check }).click();
    await page.getByLabel(L.answerLabel).fill("11");

    // Wait for the 3-second global timer to expire and abort the first request.
    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible({ timeout: 10_000 });
    await expect(alert).toContainText(L.ambiguousErrorBody);
    await expect(page.getByText(L.lockedCount(2, 3))).toBeVisible();
    await expect(page.getByLabel(L.answerLabel)).toHaveCount(0);

    // Timer must stay stopped with no repeated expiry finish calls.
    await page.waitForTimeout(1200);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toEqual({
      sessionId,
      answers: {
        "1": { answer: "7" },
        "2": { answer: "11" },
      },
    });

    await page.getByRole("button", { name: L.retry }).click();
    await expect.poll(() => payloads.length).toBe(2);
    expect(payloads[1]).toEqual(payloads[0]);

    await expect(page.getByText(L.resultTitle)).toBeVisible();
    await expect(page.getByText(L.resultScore(2))).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test(`final question submit freezes immediately and retries identical snapshot after 504 (${locale})`, async ({
    page,
  }) => {
    const L = labels(locale);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    const sessionId = `warp-final-${locale}`;
    let hubScore = 0;
    const payloads: unknown[] = [];

    await setupBaseMocks(page, locale, () => hubScore, sessionId);
    await page.route("**/api/v1/super-nova/super-warp/start**", (route) =>
      route.fulfill({
        json: {
          sessionId,
          isPractice: false,
          durationSec: 120,
          autoSkipSec: 10,
          pausesLeft: 3,
          questions: makeQuestions(locale, 2),
        },
      })
    );
    await page.route("**/api/v1/super-nova/super-warp/finish**", async (route) => {
      payloads.push(route.request().postDataJSON());
      if (payloads.length === 1) {
        return route.fulfill({
          status: 504,
          json: { detail: "gateway timeout" },
        });
      }
      hubScore = 2;
      return route.fulfill({
        json: {
          score: 2,
          hub: {
            isOpen: true,
            weeklyDiamondScore: 2,
            history: [
              {
                id: sessionId,
                mode: "SUPER_WARP",
                isPractice: false,
                score: 2,
                recordedAt: "2026-12-01T04:00:00Z",
              },
            ],
            historyPage: 1,
            historyPages: 1,
            historyPageSize: 20,
          },
        },
      });
    });

    await page.goto(`/${locale}/super-nova`);
    await page.getByRole("button", { name: L.startWarp }).click();

    await page.getByLabel(L.answerLabel).fill("7");
    await page.getByRole("button", { name: L.check }).click();
    await page.getByLabel(L.answerLabel).fill("11");
    await page.getByRole("button", { name: L.check }).click();

    await expect(page.getByLabel(L.answerLabel)).toHaveCount(0);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(L.ambiguousErrorBody);
    await expect(page.getByText(L.lockedCount(2, 2))).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: L.retry }).click();
    await expect.poll(() => payloads.length).toBe(2);
    expect(payloads[1]).toEqual(payloads[0]);
    expect(payloads[0]).toEqual({
      sessionId,
      answers: {
        "1": { answer: "7" },
        "2": { answer: "11" },
      },
    });

    await expect(page.getByText(L.resultTitle)).toBeVisible();
    await expect(page.getByText(L.resultScore(2))).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
}
