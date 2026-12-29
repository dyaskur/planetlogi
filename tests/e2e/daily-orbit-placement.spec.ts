import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"]) {
  for (const width of [375, 768, 1440]) {
    test(`optional placement and hints in ${locale} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      const en = locale === "en";
      const questions = Array.from({ length: 10 }, (_, i) => ({
        id: `q${i}`, templateCode: "addition", seed: i, grade: 1, skillCode: "add",
        skillName: en ? "Addition" : "Penjumlahan", difficulty: 1, locale,
        inputType: "single_numeric", stem: `${i} + 1 = ?`, hints: [], parts: [{ key: "answer" }],
      }));
      const session = {
        localDate: "2026-12-29", isOpen: true, placementAvailable: true,
        tier: "ELEMENTARY", unlockedTiers: ["ELEMENTARY"], activeCurricula: ["SINGAPORE_MOE"],
        completedCount: 0, correctCount: 0, changeQuestionLimit: 3, changeQuestionUsed: 0,
        totalSpEarned: 0, todaySpBreakdown: { totalToday: 0 },
        slots: questions.map((question, i) => ({
          index: i + 1, stageName: "Launchpad Warmup", nodeShape: "circle",
          rewardSp: 1, status: "PENDING", earnedSp: 0,
          question: { ...question, stagedHints: ["A", "B"] },
        })),
      };
      await page.route("**/api/**", route => route.fulfill({ status: 500, json: {} }));
      await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: {
        id: "pilot", role: "STUDENT", displayName: "Nova", grade: 1,
        preferredLocale: locale, timezone: "Asia/Jakarta",
      } } }));
      await page.route("**/daily-orbit/today?*", route => route.fulfill({ json: session }));
      await page.route("**/daily-orbit/placement?*", route => {
        if (route.request().method() === "GET") return route.fulfill({ json: { questions: questions.slice(0, 5) } });
        expect(route.request().postDataJSON().answers).toEqual(questions.slice(0, 5).map((q, i) => ({
          questionId: q.id, answers: { answer: String(i + 1) },
        })));
        return route.fulfill({ json: { correct: 5, session: { ...session, tier: "MASTER", placementAvailable: false } } });
      });
      await page.goto(`/${locale}/daily-orbit`);
      const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
      const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const start = button(en ? "Find my level" : "Cari tingkatku");
      await expect(start).toBeVisible();
      await fits();
      await start.click();
      const hint = button(en ? "Hint" : "Petunjuk");
      for (let i = 0; i < 5; i++) {
        await expect(page.getByText(`${i} + 1 = ?`, { exact: true })).toBeVisible();
        await expect(hint).toBeHidden();
        await fits();
        await page.locator("#ans-answer").fill(String(i + 1));
        await button(en ? "Submit Answer" : "Kirim Jawaban").click();
      }
      await expect(start).toBeHidden();
      const reveal = button(en ? "Show Answer (0 SP)" : "Lihat Jawaban (0 SP)");
      await expect(reveal).toBeHidden();
      await hint.click();
      await expect(reveal).toBeHidden();
      await expect(async () => {
        await button(en ? "Next Hint" : "Petunjuk Berikutnya").click({ timeout: 500 });
        await expect(reveal).toBeVisible({ timeout: 300 });
      }).toPass({ timeout: 3000 });
      await fits();
    });
  }
}
