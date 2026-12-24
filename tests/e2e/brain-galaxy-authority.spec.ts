import { expect, test, type Page } from "@playwright/test";

const ruleZone = (locale: "en" | "id", bestScore = 0, unlockedToday = true) => ({
  gameId: "rule-switcher",
  zone: "FLEXIBILITY",
  title: locale === "id" ? "Pengubah Aturan" : "Rule Switcher",
  description: locale === "id" ? "Uji fleksibilitas aturan!" : "Test rule flexibility!",
  icon: "🔀",
  accentColor: "#22D3EE",
  entryCostAc: 1,
  unlockedToday,
  bestScore,
});

function labels(locale: "en" | "id") {
  const id = locale === "id";
  return {
    play: id ? "Mainkan Mini-Game" : "Launch Mini-Game",
    yes: id ? "YA (Cocok)" : "YES (Match)",
    no: id ? "TIDAK (Lewati)" : "NO (Skip)",
    back: id ? "Kembali ke Pulau Galaksi" : "Back to Galaxy Island",
    retry: id ? "Coba lagi" : "Retry",
    save: id ? "Simpan Skor Tertinggi" : "Save High Score",
    expired: id ? "Batas Sehat 25 Menit Tercapai!" : "25-Minute Healthy Play Complete!",
    syncPending: id ? "Menyinkronkan waktu bermain…" : "Syncing your play time…",
    syncError: id
      ? "Waktu bermain belum tersinkron. Periksa koneksimu dan coba lagi."
      : "We couldn't sync your play time. Check your connection and retry.",
    exitError: id
      ? "Waktu keluar belum selesai disimpan. Periksa koneksimu dan coba lagi."
      : "We couldn't finish saving your exit time. Check your connection and retry.",
    closed: id
      ? "Brain Galaxy sedang tutup. Kembali lagi pada jam buka, ya."
      : "Brain Galaxy is closed now. Please come back during opening hours.",
    pendingScore: (s: number) =>
      id
        ? `Skormu ${s} belum disimpan. Simpan atau buang sebelum memulai permainan lain.`
        : `Your score of ${s} has not been saved. Save or discard it before starting another game.`,
    bestScore: (s: number) => (id ? `Skor Terbaik: ${s}` : `Best Score: ${s}`),
    newRecord: (s: number) =>
      id ? `Rekor Galaksi Baru! Terbaik: ${s}` : `New Galaxy Record! Best: ${s}`,
  };
}

async function mockAuth(page: Page, locale: "en" | "id") {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "stu-i18",
          role: "STUDENT",
          displayName: "Nova",
          grade: 2,
          preferredLocale: locale,
          timezone: "Asia/Jakarta",
        },
      },
    })
  );
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/bonus-gift**", (route) => route.fulfill({ json: { claimed: true } }));
}

for (const locale of ["en", "id"] as const) {
  test(`failed final heartbeat retries cleanly across midnight rollover (${locale})`, async ({ page }) => {
    const L = labels(locale);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await mockAuth(page, locale);

    let localDate = "2026-12-23";
    let remainingSec = 2;
    let heartbeats = 0;

    await page.route("**/api/v1/brain-galaxy/hub**", (route) =>
      route.fulfill({
        json: {
          localDate,
          isOpen: true,
          windowNotice: locale === "id" ? "Buka 08:00–20:00 waktu lokal • Batas sehat: 25 menit/hari" : "Open 08:00–20:00 local time • Healthy cap: 25 min/day",
          accountType: "INDIVIDUAL",
          idleTimeoutSec: 120,
          dailyCapSec: 1500,
          usedSec: 1500 - remainingSec,
          remainingSec,
          isLockedByTimer: remainingSec <= 0,
          zones: [ruleZone(locale)],
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) =>
      route.fulfill({
        json: {
          zone: ruleZone(locale),
          sessionId: "sess-day1",
          sessionDate: "2026-12-23",
          seed: 731,
          idleTimeoutSec: 120,
          windowEndAt: "2026-12-23T13:00:00Z",
          heartbeat: {
            usedSec: 1498,
            remainingSec: 2,
            isLockedByTimer: false,
            sessionId: "sess-day1",
            sessionDate: "2026-12-23",
            currentLocalDate: "2026-12-23",
            currentIsOpen: true,
            currentUsedSec: 1498,
            currentRemainingSec: 2,
            currentLockedByTimer: false,
          },
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/heartbeat", async (route) => {
      heartbeats++;
      const payload = route.request().postDataJSON();
      expect(payload).toEqual({
        gameId: "rule-switcher",
        elapsedSec: 0,
        sessionId: "sess-day1",
        final: true,
      });
      if (heartbeats === 1) {
        return route.abort("failed");
      }
      localDate = "2026-12-24";
      remainingSec = 1500;
      return route.fulfill({
        json: {
          usedSec: 1500,
          remainingSec: 0,
          isLockedByTimer: true,
          sessionId: "sess-day1",
          sessionDate: "2026-12-23",
          sessionClosed: true,
          closeReason: "DAY_ROLLOVER",
          currentLocalDate: "2026-12-24",
          currentIsOpen: true,
          currentUsedSec: 0,
          currentRemainingSec: 1500,
          currentLockedByTimer: false,
        },
      });
    });

    await page.goto(`/${locale}/brain-galaxy`);
    await page.getByRole("button", { name: L.play }).click();
    await expect(page.getByText(L.expired)).toBeVisible({ timeout: 8000 });
    await page.getByRole("button", { name: L.back }).click();

    await expect(page.getByRole("alert").filter({ hasText: L.syncError })).toBeVisible();
    await expect(page.getByRole("button", { name: L.play })).toBeDisabled();

    const retryBtn = page.getByRole("button", { name: L.retry });
    const retryBox = await retryBtn.boundingBox();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await retryBtn.click();
    await expect.poll(() => heartbeats).toBe(2);
    await expect(page.getByText("25:00")).toBeVisible();
    await expect(page.getByRole("button", { name: L.play })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test(`hub rollover automatically unlocks today despite yesterday failed final sync (${locale})`, async ({ page }) => {
    const L = labels(locale);
    await mockAuth(page, locale);
    await page.addInitScript(() => {
      const original = window.setInterval;
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) =>
        original(handler, timeout === 60000 ? 400 : timeout, ...args)) as typeof window.setInterval;
    });

    let localDate = "2026-12-23";
    let remainingSec = 2;
    let heartbeats = 0;

    await page.route("**/api/v1/brain-galaxy/hub**", (route) =>
      route.fulfill({
        json: {
          localDate,
          isOpen: true,
          windowNotice: "",
          accountType: "INDIVIDUAL",
          idleTimeoutSec: 120,
          dailyCapSec: 1500,
          usedSec: 1500 - remainingSec,
          remainingSec,
          isLockedByTimer: remainingSec <= 0,
          zones: [ruleZone(locale)],
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) =>
      route.fulfill({
        json: {
          zone: ruleZone(locale),
          sessionId: "sess-rollover",
          sessionDate: "2026-12-23",
          seed: 42,
          idleTimeoutSec: 120,
          windowEndAt: "2026-12-23T13:00:00Z",
          heartbeat: { usedSec: 1498, remainingSec: 2, isLockedByTimer: false },
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/heartbeat", (route) => {
      heartbeats++;
      return route.abort("failed");
    });

    await page.goto(`/${locale}/brain-galaxy`);
    await page.getByRole("button", { name: L.play }).click();
    await expect(page.getByText(L.expired)).toBeVisible({ timeout: 8000 });
    await page.getByRole("button", { name: L.back }).click();
    await expect(page.getByRole("alert").filter({ hasText: L.syncError })).toBeVisible();
    await expect(page.getByRole("button", { name: L.play })).toBeDisabled();

    // Server rolls over local date to tomorrow and reconciles yesterday server-side
    localDate = "2026-12-24";
    remainingSec = 1500;
    await expect(page.getByText("25:00")).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("button", { name: L.play })).toBeEnabled();
    await expect(page.getByRole("alert").filter({ hasText: L.syncError })).toHaveCount(0);
    expect(heartbeats).toBe(1);
  });

  test(`closed-window mid-game preserves verifiable moves and recovers closed to open (${locale})`, async ({ page }) => {
    const L = labels(locale);
    await mockAuth(page, locale);
    await page.addInitScript(() => {
      const original = window.setInterval;
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) =>
        original(handler, timeout === 10000 ? 300 : timeout === 60000 ? 500 : timeout, ...args)) as typeof window.setInterval;
    });

    let isOpen = true;
    let bestScore = 0;
    let submittedBody: unknown;

    await page.route("**/api/v1/brain-galaxy/hub**", (route) =>
      route.fulfill({
        json: {
          localDate: "2026-12-23",
          isOpen,
          windowNotice: "",
          accountType: "INDIVIDUAL",
          idleTimeoutSec: 120,
          dailyCapSec: 1500,
          usedSec: 0,
          remainingSec: 1500,
          isLockedByTimer: false,
          zones: [ruleZone(locale, bestScore)],
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) =>
      route.fulfill({
        json: {
          zone: ruleZone(locale, bestScore),
          sessionId: "sess-close",
          sessionDate: "2026-12-23",
          seed: 42,
          idleTimeoutSec: 120,
          windowEndAt: "2026-12-23T13:00:00Z",
          heartbeat: { usedSec: 0, remainingSec: 1500, isLockedByTimer: false },
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/heartbeat", (route) => {
      isOpen = false;
      return route.fulfill({ status: 403, json: { detail: "brain galaxy is outside operating hours" } });
    });
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/score", (route) => {
      submittedBody = route.request().postDataJSON();
      bestScore = 15;
      return route.fulfill({
        json: { gameId: "rule-switcher", score: 15, bestScore: 15, isNewRecord: true, remainingSec: 1500 },
      });
    });

    await page.goto(`/${locale}/brain-galaxy`);
    await page.getByRole("button", { name: L.play }).click();
    // seed=42 round=0 is CYAN, color=amber -> NO is correct (+15)
    await page.getByRole("button", { name: L.no }).click();
    await expect(page.getByRole("alert").filter({ hasText: L.closed })).toBeVisible();
    await expect(page.getByText(L.pendingScore(15))).toBeVisible();
    await expect(page.getByRole("button", { name: L.play })).toBeDisabled();

    await page.getByRole("button", { name: L.save }).click();
    await expect.poll(() => submittedBody).toEqual({
      sessionId: "sess-close",
      moves: [{ kind: "flex_answer", round: 0, accept: false }],
    });
    await expect(page.getByText(L.newRecord(15))).toBeVisible();

    // Window reopens
    isOpen = true;
    await expect(page.getByRole("button", { name: L.play })).toBeEnabled({ timeout: 5000 });
  });

  test(`explicit exit failure offers retry and late heartbeat cannot corrupt new session (${locale})`, async ({ page }) => {
    const L = labels(locale);
    await mockAuth(page, locale);
    await page.addInitScript(() => {
      const original = window.setInterval;
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) =>
        original(handler, timeout === 10000 ? 250 : timeout, ...args)) as typeof window.setInterval;
    });

    let enterCount = 0;
    let exitCount = 0;
    let releaseStale!: () => void;
    let staleSeen = false;
    const staleGate = new Promise<void>((resolve) => {
      releaseStale = resolve;
    });

    await page.route("**/api/v1/brain-galaxy/hub**", (route) =>
      route.fulfill({
        json: {
          localDate: "2026-12-23",
          isOpen: true,
          windowNotice: "",
          accountType: "INDIVIDUAL",
          idleTimeoutSec: 120,
          dailyCapSec: 1500,
          usedSec: 0,
          remainingSec: 1500,
          isLockedByTimer: false,
          zones: [ruleZone(locale)],
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) => {
      enterCount++;
      const sid = `sess-${enterCount}`;
      return route.fulfill({
        json: {
          zone: ruleZone(locale),
          sessionId: sid,
          sessionDate: "2026-12-23",
          seed: 42,
          idleTimeoutSec: 120,
          windowEndAt: "2026-12-23T13:00:00Z",
          heartbeat: { usedSec: 0, remainingSec: 1500, isLockedByTimer: false },
        },
      });
    });
    await page.route("**/api/v1/brain-galaxy/heartbeat", async (route) => {
      const body = route.request().postDataJSON() as { sessionId?: string };
      if (body.sessionId === "sess-1" && !staleSeen) {
        staleSeen = true;
        await staleGate;
        return route.fulfill({
          json: {
            usedSec: 1500,
            remainingSec: 0,
            isLockedByTimer: true,
            sessionId: "sess-1",
            sessionDate: "2026-12-23",
            sessionClosed: true,
            closeReason: "DAY_ROLLOVER",
            currentLocalDate: "2026-12-24",
            currentIsOpen: true,
            currentUsedSec: 0,
            currentRemainingSec: 1500,
            currentLockedByTimer: false,
          },
        });
      }
      return route.fulfill({
        json: {
          usedSec: 5,
          remainingSec: 1495,
          isLockedByTimer: false,
          sessionId: body.sessionId,
          sessionDate: "2026-12-23",
          currentLocalDate: "2026-12-23",
          currentIsOpen: true,
          currentUsedSec: 5,
          currentRemainingSec: 1495,
          currentLockedByTimer: false,
        },
      });
    });
    await page.route("**/api/v1/brain-galaxy/sessions/*/exit", (route) => {
      exitCount++;
      if (exitCount === 1) return route.abort("failed");
      return route.fulfill({
        json: {
          usedSec: 5,
          remainingSec: 1495,
          isLockedByTimer: false,
          sessionId: "sess-1",
          sessionDate: "2026-12-23",
          sessionClosed: true,
          closeReason: "EXIT",
          currentLocalDate: "2026-12-23",
          currentIsOpen: true,
          currentUsedSec: 5,
          currentRemainingSec: 1495,
          currentLockedByTimer: false,
        },
      });
    });

    await page.goto(`/${locale}/brain-galaxy`);
    await page.getByRole("button", { name: L.play }).click();
    await expect.poll(() => staleSeen).toBe(true);
    await page.getByRole("button", { name: L.back }).click();

    await expect(page.getByRole("alert").filter({ hasText: L.exitError })).toBeVisible();
    await expect(page.getByRole("button", { name: L.play })).toBeDisabled();
    await page.getByRole("button", { name: L.retry }).click();
    await expect.poll(() => exitCount).toBe(2);
    await expect(page.getByRole("button", { name: L.play })).toBeEnabled();

    await page.getByRole("button", { name: L.play }).click();
    await expect(page.getByRole("button", { name: L.yes })).toBeVisible();
    releaseStale();
    await page.waitForTimeout(400);
    await expect(page.getByRole("button", { name: L.yes })).toBeVisible();
    await expect(page.getByText(L.expired)).toHaveCount(0);
  });

  test(`seeded authoritative score persists across reload without overflow (${locale})`, async ({ page }) => {
    const L = labels(locale);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await mockAuth(page, locale);

    let bestScore = 0;
    let submitted: unknown;

    await page.route("**/api/v1/brain-galaxy/hub**", (route) =>
      route.fulfill({
        json: {
          localDate: "2026-12-23",
          isOpen: true,
          windowNotice: "",
          accountType: "INDIVIDUAL",
          idleTimeoutSec: 120,
          dailyCapSec: 1500,
          usedSec: 0,
          remainingSec: 1500,
          isLockedByTimer: false,
          zones: [ruleZone(locale, bestScore)],
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) =>
      route.fulfill({
        json: {
          zone: ruleZone(locale, bestScore),
          sessionId: "sess-score",
          sessionDate: "2026-12-23",
          seed: 42,
          idleTimeoutSec: 120,
          windowEndAt: "2026-12-23T13:00:00Z",
          heartbeat: { usedSec: 0, remainingSec: 1500, isLockedByTimer: false },
        },
      })
    );
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/score", (route) => {
      submitted = route.request().postDataJSON();
      bestScore = 15;
      return route.fulfill({
        json: { gameId: "rule-switcher", score: 15, bestScore: 15, isNewRecord: true, remainingSec: 1500 },
      });
    });

    await page.goto(`/${locale}/brain-galaxy`);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    const playBtn = page.getByRole("button", { name: L.play });
    const box = await playBtn.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await playBtn.click();

    // seed=42 round=0 is CYAN, color=amber -> NO is correct
    await page.getByRole("button", { name: L.no }).click();
    await page.getByRole("button", { name: L.save }).click();
    await expect.poll(() => submitted).toEqual({
      sessionId: "sess-score",
      moves: [{ kind: "flex_answer", round: 0, accept: false }],
    });
    await expect(page.getByText(L.newRecord(15))).toBeVisible();

    await page.reload();
    await expect(page.getByText(L.bestScore(15))).toBeVisible();
    expect(errors).toEqual([]);
  });
}
