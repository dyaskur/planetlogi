import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"]) {
  for (const width of [375, 768, 1440]) {
    for (const frozen of [false, true]) {
      test(`resume Star Duel (frozen=${frozen}) after failed submission (${locale}, ${width})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.route("**/api/v1/notifications**", route => route.fulfill({ json: { notifications: [] } }));
        await page.route("**/api/v1/bonus-gift", route => route.fulfill({ json: { claimed: true } }));
        await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: {
          id: "pilot", role: "STUDENT", displayName: "Nova", grade: 1, preferredLocale: locale, timezone: "Asia/Jakarta",
        } } }));
        const duel = {
          id: "retry-1", status: "IN_PROGRESS", opponent: { maskedName: "Nova K." },
          questions: [{ id: "q", inputType: "mcq", stem: "2 + 2", options: [{ key: "a", label: "4" }] }],
        };
        let attempts = 0;
        let starts = 0;
        let submitted: unknown;
        await page.route("**/api/v1/duels/start**", route => { starts++; return route.abort(); });
        await page.route("**/api/v1/duels/lobby**", route => route.fulfill({ json: {
          energyLeft: 0, energyMax: 3, active: attempts < 2 ? [{ ...duel, rewardPending: frozen && attempts === 1 }] : [], history: [], incoming: [], opponents: [],
        } }));
        await page.route("**/api/v1/duels/retry-1/submit**", route => {
          attempts++;
          submitted = route.request().postDataJSON();
          return attempts === 1 ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: {
            ...duel, status: "COMPLETED", playerScore: 1, opponentScore: 0, outcome: "WIN", rewardSp: 12,
          } });
        });
        await page.goto(`/${locale}/star-duels`);
        for (let i = 0; i < 2; i++) {
          await page.getByRole("button", { name: /Nova K\./ }).click();
          await expect(page.getByText("2 + 2")).toBeVisible();
          await page.getByRole("button", { name: /a\s*4/i }).click();
          await page.getByRole("button", { name: locale === "en" ? "Finish & Compare Scores" : "Selesai & Bandingkan Skor" }).click();
          if (!i) {
            await expect(page.getByRole("alert")).toBeVisible();
            if (frozen) {
              const finish = page.getByRole("button", { name: /Finish saving|Simpan hasil/ });
              await expect(finish).toBeEnabled();
              await expect(page.getByText("2 + 2")).toHaveCount(0);
              await finish.click();
              await expect.poll(() => submitted).toEqual({ answers: {} });
              break;
            }
            const choice = page.getByRole("button", { name: /a\s*4/i });
            await expect(choice).toBeEnabled();
            await expect(choice).toHaveAttribute("aria-pressed", "true");
            await page.reload();
          }
        }
        await expect(page.getByRole("button", { name: locale === "en" ? "Back to Duel Lobby" : "Kembali ke Lobi Duel" })).toBeVisible();
        expect(starts).toBe(0);
        expect(attempts).toBe(2);
      });
    }
  }
}

test("unavailable lobby offers retry without claiming full energy", async ({ page }) => {
  await page.route("**/api/v1/notifications**", route => route.fulfill({ json: { notifications: [] } }));
  await page.route("**/api/v1/bonus-gift", route => route.fulfill({ json: { claimed: true } }));
  await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: {
    id: "pilot", role: "STUDENT", displayName: "Nova", grade: 1, timezone: "Asia/Jakarta",
  } } }));
  let offline = true;
  await page.route("**/api/v1/duels/lobby**", route => offline
    ? route.fulfill({ status: 503, json: {} })
    : route.fulfill({ json: { energyLeft: 1, energyMax: 3, active: [], incoming: [], opponents: [], history: [] } }));
  await page.goto("/en/star-duels");
  await expect(page.getByText("We couldn’t load your duels.")).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("Daily Energy Cells")).toHaveCount(0);
  offline = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("1 / 3 Cells Remaining")).toBeVisible();
});
