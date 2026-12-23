import { expect, test } from "@playwright/test";

const MOCK_STUDENT = {
  id: "stu-session-1",
  role: "STUDENT",
  displayName: "Raka Pilot",
  grade: 3,
  preferredLocale: "id",
  timezone: "Asia/Jakarta",
  totalSp: 42,
  astroCoins: 10,
  currentStreak: 3,
};

function makeDailyOrbitSession(locale: "en" | "id", slot1Solved = false) {
  const question = {
    id: "Q-DO-1",
    templateCode: "g3_add_sub",
    seed: 101,
    grade: 3,
    skillCode: "g3_add_sub",
    skillName: locale === "id" ? "Penjumlahan" : "Addition",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: 2,
    inputType: "single_numeric",
    locale,
    stem: locale === "id" ? "Berapakah 20 + 22?" : "What is 20 + 22?",
    ttsText: "20 + 22",
    hints: [],
    parts: [{ key: "answer" }],
  };

  const slots = Array.from({ length: 10 }, (_, idx) => {
    const slotIndex = idx + 1;
    const solved = slotIndex === 1 && slot1Solved;
    return {
      index: slotIndex,
      stageName: "Stage 1",
      nodeShape: slotIndex <= 4 ? "circle" : slotIndex <= 8 ? "hexagon" : "star",
      rewardSp: 1,
      status: solved ? "CORRECT" : "PENDING",
      earnedSp: solved ? 1 : 0,
      question: { ...question, id: `Q-DO-${slotIndex}` },
      ...(solved
        ? {
            submittedAnswer: { answer: "42" },
            workedSolution: {
              correctAnswers: { answer: "42" },
              steps: [{ text: "20 + 22 = 42" }],
            },
          }
        : {}),
    };
  });

  return {
    localDate: "2026-12-23",
    isOpen: true,
    tier: "ELEMENTARY",
    unlockedTiers: ["ELEMENTARY"],
    activeCurricula: ["SINGAPORE_MOE"],
    changeQuestionUsed: 0,
    changeQuestionLimit: 3,
    correctCount: slot1Solved ? 1 : 0,
    completedCount: slot1Solved ? 1 : 0,
    totalSpEarned: slot1Solved ? 1 : 0,
    completionBonusAwarded: false,
    todaySpBreakdown: {
      dailyOrbit: slot1Solved ? 1 : 0,
      starDuels: 0,
      sundayMeteor: 0,
      totalToday: slot1Solved ? 1 : 0,
    },
    slots,
  };
}

for (const locale of ["en", "id"] as const) {
  test(`Daily Orbit auto-refreshes expired access token on 401 and completes submit (${locale})`, async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    let submitAttempts = 0;
    let refreshAttempts = 0;

    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: locale } } })
    );
    await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
    await page.route("**/api/v1/bonus-gift", (route) =>
      route.fulfill({ json: { claimed: true, rewardAc: 2 } })
    );
    await page.route("**/api/v1/daily-orbit/today**", (route) =>
      route.fulfill({ json: makeDailyOrbitSession(locale, false) })
    );
    await page.route("**/api/v1/auth/refresh", (route) => {
      refreshAttempts += 1;
      return route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: locale } } });
    });
    await page.route("**/api/v1/daily-orbit/submit**", (route) => {
      submitAttempts += 1;
      if (submitAttempts === 1) {
        return route.fulfill({ status: 401, json: { detail: "token expired" } });
      }
      return route.fulfill({ json: { session: makeDailyOrbitSession(locale, true) } });
    });

    await page.goto(`/${locale}/daily-orbit`);
    const answerInput = page.locator("#ans-answer");
    await expect(answerInput).toBeVisible();
    await answerInput.fill("42");

    await page
      .getByRole("button", { name: locale === "id" ? "Kirim Jawaban" : "Submit Answer" })
      .click();

    await expect(
      page.getByText(locale === "id" ? /HEBAT! JAWABANMU BENAR!/i : /Brilliant|Correct/i).first()
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(refreshAttempts).toBe(1);
    expect(submitAttempts).toBe(2);
    expect(pageErrors).toEqual([]);
  });

  test(`Daily Orbit shows bilingual re-login popup on full session expiry and preserves typed answer (${locale})`, async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    let reauthenticated = false;

    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: locale } } })
    );
    await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
    await page.route("**/api/v1/bonus-gift", (route) =>
      route.fulfill({ json: { claimed: true, rewardAc: 2 } })
    );
    await page.route("**/api/v1/daily-orbit/today**", (route) =>
      route.fulfill({ json: makeDailyOrbitSession(locale, false) })
    );
    await page.route("**/api/v1/auth/refresh", (route) =>
      route.fulfill({ status: 401, json: { detail: "refresh expired" } })
    );
    await page.route("**/api/v1/auth/login", (route) => {
      reauthenticated = true;
      return route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: locale } } });
    });
    await page.route("**/api/v1/daily-orbit/submit**", (route) => {
      if (!reauthenticated) {
        return route.fulfill({ status: 401, json: { detail: "session expired" } });
      }
      return route.fulfill({ json: { session: makeDailyOrbitSession(locale, true) } });
    });

    await page.goto(`/${locale}/daily-orbit`);
    const answerInput = page.locator("#ans-answer");
    await expect(answerInput).toBeVisible();
    await answerInput.fill("42");

    // Submit after full session expiry -> triggers re-login modal instead of silent reset
    await page
      .getByRole("button", { name: locale === "id" ? "Kirim Jawaban" : "Submit Answer" })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(locale === "id" ? "Sesi Berakhir" : "Session Expired");

    // Sign back in inside popup
    await page.locator("#relogin-identifier").fill("pilot1");
    await page.locator("#relogin-password").fill("planet123");
    await dialog
      .getByRole("button", { name: locale === "id" ? "Masuk & Lanjutkan" : "Sign In & Continue" })
      .click();

    await expect(dialog).toHaveCount(0);

    // Typed answer MUST still be preserved in the input!
    await expect(answerInput).toHaveValue("42");

    // Re-submitting now succeeds cleanly
    await page
      .getByRole("button", { name: locale === "id" ? "Kirim Jawaban" : "Submit Answer" })
      .click();
    await expect(
      page.getByText(locale === "id" ? /HEBAT! JAWABANMU BENAR!/i : /Brilliant|Correct/i).first()
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
}

test("Daily Orbit shows bilingual error alert on non-401 submit failure without opening login modal", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: "id" } } })
  );
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift", (route) =>
    route.fulfill({ json: { claimed: true, rewardAc: 2 } })
  );
  await page.route("**/api/v1/daily-orbit/today**", (route) =>
    route.fulfill({ json: makeDailyOrbitSession("id", false) })
  );
  await page.route("**/api/v1/daily-orbit/submit**", (route) =>
    route.fulfill({ status: 500, json: { detail: "internal error" } })
  );

  await page.goto("/id/daily-orbit");
  const answerInput = page.locator("#ans-answer");
  await answerInput.fill("42");
  await page.getByRole("button", { name: "Kirim Jawaban" }).click();

  await expect(page.getByRole("alert")).toContainText("Jawaban belum berhasil dikirim");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(answerInput).toHaveValue("42");
  expect(pageErrors).toEqual([]);
});
