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

    // Focus containment: Shift+Tab from first field wraps to last button inside dialog
    const idInput = page.locator("#relogin-identifier");
    await expect(idInput).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    const lastBtn = dialog.getByRole("button", {
      name: locale === "id" ? "Masuk & Lanjutkan" : "Sign In & Continue",
    });
    await expect(lastBtn).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(idInput).toBeFocused();

    // Sign back in inside popup
    await idInput.fill("pilot1");
    await page.locator("#relogin-password").fill("planet123");
    await lastBtn.click();

    await expect(dialog).toHaveCount(0);

    // Typed answer MUST still be preserved and focus restored to the input!
    await expect(answerInput).toHaveValue("42");
    await expect(answerInput).toBeFocused();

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

test("Daily Orbit shows Retry on transient 503 refresh failure and displays tier error inside dialog", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: "en" } } })
  );
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift", (route) =>
    route.fulfill({ json: { claimed: true, rewardAc: 2 } })
  );
  let outageActive = true;
  await page.route("**/api/v1/daily-orbit/today**", (route) => {
    if (outageActive) {
      return route.fulfill({ status: 401, json: { detail: "expired" } });
    }
    return route.fulfill({
      json: {
        ...makeDailyOrbitSession("en", false),
        unlockedTiers: ["ELEMENTARY", "INTERMEDIATE"],
      },
    });
  });
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({ status: 503, json: { detail: "temporary outage" } })
  );
  await page.route("**/api/v1/daily-orbit/tier**", (route) =>
    route.fulfill({ status: 500, json: { detail: "tier error" } })
  );

  await page.goto("/en/daily-orbit");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  outageActive = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /Elementary/i })).toBeVisible();

  await page.getByRole("button", { name: /Elementary/i }).click();
  const tierDialog = page.getByRole("dialog");
  await expect(tierDialog).toBeVisible();
  await tierDialog.getByRole("button", { name: /Intermediate/i }).click();
  await expect(tierDialog.getByRole("alert")).toContainText("Could not complete this action");
});

test("delayed account A refresh is aborted on logout/login as B and real cookie jar stays B", async ({
  page,
  baseURL,
}) => {
  const accountA = { ...MOCK_STUDENT, preferredLocale: "en" as const };
  const accountB = {
    ...MOCK_STUDENT,
    id: "stu-session-b",
    displayName: "Maya Pilot",
    preferredLocale: "en" as const,
  };
  let delayedARefreshCount = 0;
  let releaseRefresh!: () => void;
  const refreshHeld = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  let markRefreshSettled!: () => void;
  const refreshSettled = new Promise<void>((resolve) => {
    markRefreshSettled = resolve;
  });

  // Seed real browser cookie for Account A using baseURL for localhost/127.0.0.1 portability.
  await page.context().addCookies([
    {
      name: "pl_access",
      value: "token-A",
      url: baseURL ?? "http://localhost:5173",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);

  // Endpoints inspect the ACTUAL browser Cookie header (no synthetic JS variable).
  await page.route("**/api/v1/auth/me", async (route) => {
    const cookieHeader = (await route.request().headerValue("cookie")) ?? "";
    if (cookieHeader.includes("pl_access=token-B")) {
      return route.fulfill({ json: { user: accountB } });
    }
    if (cookieHeader.includes("pl_access=token-A")) {
      return route.fulfill({ json: { user: accountA } });
    }
    return route.fulfill({ status: 401, json: { detail: "unauthenticated" } });
  });
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift", (route) =>
    route.fulfill({ json: { claimed: true, rewardAc: 2 } })
  );
  await page.route("**/api/v1/streak/status**", (route) =>
    route.fulfill({
      json: {
        currentStreak: 3,
        longestStreak: 3,
        cryoShields: 1,
        maxCryoShields: 2,
        novaPetStage: 1,
        todayCorrectCount: 0,
        dailyMilestoneTarget: 5,
        reminderEnabled: false,
      },
    })
  );
  await page.route("**/api/v1/daily-orbit/today**", async (route) => {
    const cookieHeader = (await route.request().headerValue("cookie")) ?? "";
    if (cookieHeader.includes("pl_access=token-B")) {
      return route.fulfill({ json: makeDailyOrbitSession("en", false) });
    }
    return route.fulfill({ status: 401, json: { detail: "expired" } });
  });
  await page.route("**/api/v1/auth/refresh", async (route) => {
    const cookieHeader = (await route.request().headerValue("cookie")) ?? "";
    if (cookieHeader.includes("pl_access=token-A")) {
      delayedARefreshCount += 1;
      await refreshHeld;
      try {
        await route.fulfill({
          json: { user: accountA },
          headers: { "Set-Cookie": "pl_access=token-A-stale; Path=/; HttpOnly; SameSite=Lax" },
        });
      } catch {
        // aborted
      } finally {
        markRefreshSettled();
      }
      return;
    }
    return route.fulfill({ status: 401, json: { detail: "invalid refresh" } });
  });
  await page.route("**/api/v1/auth/logout", (route) =>
    route.fulfill({
      json: { ok: true },
      headers: { "Set-Cookie": "pl_access=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" },
    })
  );
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({
      json: { user: accountB },
      headers: { "Set-Cookie": "pl_access=token-B; Path=/; HttpOnly; SameSite=Lax" },
    })
  );
  await page.route("**/api/v1/auth/live-feed", (route) => route.fulfill({ json: { items: [] } }));

  const refreshStarted = page.waitForRequest("**/api/v1/auth/refresh");
  await page.goto("/en/daily-orbit");
  await refreshStarted;
  const refreshFailed = page.waitForEvent(
    "requestfailed",
    (req) => req.url().includes("/api/v1/auth/refresh")
  );

  // Trigger real apiClient.logout() through the account menu while A's refresh is held
  await page.locator("header button").filter({ hasText: "R" }).click();
  await page.getByRole("button", { name: "Logout" }).click();
  const failedReq = await refreshFailed;
  expect(failedReq.failure()?.errorText).toMatch(/ABORTED/i);

  // Complete login as B (sets real pl_access=token-B cookie)
  await expect(page).toHaveURL(/\/en\/login$/);
  await page.locator("#loginId").fill("pilotB");
  await page.locator("#password").fill("planet123");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/en\/dashboard$/);

  releaseRefresh();
  await refreshSettled;

  expect(delayedARefreshCount).toBe(1);

  // Verify the REAL browser cookie jar still holds Account B's token.
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === "pl_access")?.value).toBe("token-B");

  const meAfter = await page.evaluate(async () => {
    const res = await fetch("/api/v1/auth/me", { credentials: "include" });
    return (await res.json()) as { user: { id: string } };
  });
  expect(meAfter.user.id).toBe("stu-session-b");
});

test("multi-part Daily Orbit restores focus to the second answer field after same-account re-login", async ({
  page,
}) => {
  const base = makeDailyOrbitSession("en", false);
  const multiPartSession = {
    ...base,
    slots: base.slots.map((slot, idx) =>
      idx === 0
        ? {
            ...slot,
            question: {
              ...slot.question,
              inputType: "multi_numeric",
              parts: [
                { key: "part1", label: "First" },
                { key: "part2", label: "Second" },
              ],
            },
          }
        : slot
    ),
  };

  let reauthenticated = false;
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: "en" } } })
  );
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift", (route) =>
    route.fulfill({ json: { claimed: true, rewardAc: 2 } })
  );
  await page.route("**/api/v1/daily-orbit/today**", (route) =>
    route.fulfill({ json: multiPartSession })
  );
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({ status: 401, json: { detail: "expired" } })
  );
  await page.route("**/api/v1/auth/login", (route) => {
    reauthenticated = true;
    return route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: "en" } } });
  });
  await page.route("**/api/v1/daily-orbit/submit**", (route) => {
    if (!reauthenticated) {
      return route.fulfill({ status: 401, json: { detail: "expired" } });
    }
    return route.fulfill({ json: { session: makeDailyOrbitSession("en", true) } });
  });

  await page.goto("/en/daily-orbit");
  const secondInput = page.locator("#ans-part2");
  await expect(secondInput).toBeVisible();
  await secondInput.click();
  await secondInput.fill("7");
  // Submit via Enter while the second answer field is focused
  await secondInput.press("Enter");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const idInput = page.locator("#relogin-identifier");
  await expect(idInput).toBeFocused();
  await idInput.fill("pilot1");
  await page.locator("#relogin-password").fill("planet123");
  await dialog.getByRole("button", { name: "Sign In & Continue" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(secondInput).toHaveValue("7");
  await expect(secondInput).toBeFocused();
});

test("logout 503 preserves session and real cookies until Redis recovers and retry succeeds", async ({
  page,
  baseURL,
}) => {
  const accountA = { ...MOCK_STUDENT, preferredLocale: "en" as const };
  let logoutAttempts = 0;

  await page.context().addCookies([
    {
      name: "pl_access",
      value: "token-A",
      url: baseURL ?? "http://localhost:5173",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);

  await page.route("**/api/v1/auth/me", async (route) => {
    const cookieHeader = (await route.request().headerValue("cookie")) ?? "";
    if (cookieHeader.includes("pl_access=token-A")) {
      return route.fulfill({ json: { user: accountA } });
    }
    return route.fulfill({ status: 401, json: { detail: "unauthenticated" } });
  });
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift", (route) =>
    route.fulfill({ json: { claimed: true, rewardAc: 2 } })
  );
  await page.route("**/api/v1/daily-orbit/today**", (route) =>
    route.fulfill({ json: makeDailyOrbitSession("en", false) })
  );
  await page.route("**/api/v1/auth/live-feed", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/auth/logout", (route) => {
    logoutAttempts += 1;
    if (logoutAttempts === 1) {
      return route.fulfill({
        status: 503,
        json: { detail: "unable to revoke session; please try again" },
      });
    }
    return route.fulfill({
      json: { ok: true },
      headers: { "Set-Cookie": "pl_access=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" },
    });
  });

  await page.goto("/en/daily-orbit");
  await page.locator("header button").filter({ hasText: "R" }).click();
  await page.getByRole("button", { name: "Logout" }).click();

  // First logout fails closed with 503: stays on page, shows retry alert, keeps cookie intact.
  await expect(page).toHaveURL(/\/en\/daily-orbit$/);
  await expect(page.getByRole("alert")).toContainText("Could not sign out safely");
  const retryBtn = page.getByRole("button", { name: "Retry Logout" });
  await expect(retryBtn).toBeVisible();

  const cookiesBeforeRetry = await page.context().cookies();
  expect(cookiesBeforeRetry.find((c) => c.name === "pl_access")?.value).toBe("token-A");

  // Redis recovers -> retry succeeds, clears cookie, and navigates to login.
  await retryBtn.click();
  await expect(page).toHaveURL(/\/en\/login$/);
  expect(logoutAttempts).toBe(2);

  const cookiesAfterRetry = await page.context().cookies();
  expect(cookiesAfterRetry.find((c) => c.name === "pl_access" && c.value)).toBeUndefined();
});

for (const locale of ["en", "id"] as const) {
  for (const width of [375, 768, 1440]) {
    test(`Daily Orbit replacement availability and reward ${locale} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const session = makeDailyOrbitSession(locale);
      const slots = session.slots.map((slot, i) => ({
        ...slot,
        replacementOptions: i === 0 ? { easier: 1 } : {},
        replacementTokens: i === 0 ? { easier: "preview-token-easier" } : {},
      }));
      await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: { ...MOCK_STUDENT, preferredLocale: locale } } }));
      await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
      await page.route("**/api/v1/bonus-gift", (route) => route.fulfill({ json: { claimed: true, rewardAc: 2 } }));
      let unavailable = false;
      await page.route("**/api/v1/daily-orbit/today**", (route) => route.fulfill({ json: { ...session, slots: unavailable ? slots.map((slot) => ({ ...slot, replacementOptions: {}, replacementTokens: {} })) : slots } }));
      await page.goto(`/${locale}/daily-orbit`);
      await page.getByRole("button", { name: locale === "en" ? /Change Question/ : /Ganti Soal/ }).click();
      await expect(page.getByRole("button", { name: locale === "en" ? /Make it easier.*1 SP if correct/ : /Buat lebih mudah.*1 SP jika benar/ })).toBeVisible();
      await expect(page.getByRole("button", { name: locale === "en" ? /Make it harder/ : /Buat lebih sulit/ })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
      unavailable = true;
      await page.reload();
      await page.getByRole("button", { name: locale === "en" ? /Change Question/ : /Ganti Soal/ }).click();
      await expect(page.getByText(locale === "en" ? /No matching question is available/ : /Tidak ada soal yang sesuai/)).toBeVisible();
    });
  }
}
