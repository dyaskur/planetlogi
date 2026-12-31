import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"] as const) {
  for (const width of [375, 768, 1440]) {
    test(`Mistake Bank ${locale} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const en = locale === "en";
      const title = en ? "Mistake Bank" : "Bank Kesalahan";
      const toggle = en ? "Show worked solution" : "Lihat pembahasan";
      const item = {
        id: "test-id", source: "training", status: "open", wrongCount: 1, streak: 1,
        revision: 1, lesson: "g3-md-l1",
        question: {
          id: "q1", templateCode: "g3_div_with_remainder", skillCode: "num-div-remainder",
          skillName: en ? "Remainders" : "Sisa pembagian", curriculumCode: "SINGAPORE_MOE",
          grade: 3, difficulty: 1, inputType: "single_numeric", locale, stem: "9 ÷ 4 = ?",
          parts: [{ key: "answer" }], hints: [], ttsText: "9 ÷ 4",
        },
      };
      let mastered = false;
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/auth/me")) {
          return route.fulfill({ json: { user: { id: "pilot", role: "STUDENT", grade: 3,
            displayName: "Nova", preferredLocale: locale, timezone: "Asia/Jakarta" } } });
        }
        if (url.pathname.endsWith("/practice/mistakes")) {
          expect(url.searchParams.get("locale")).toBe(locale);
          return route.fulfill({ json: mastered ? { items: [], total: 0 } : { items: [item], total: 1 } });
        }
        if (url.pathname.endsWith("/test-id/retry")) {
          expect(route.request().postDataJSON()).toEqual({ revision: 1, answers: { answer: "2" } });
          mastered = true;
          return route.fulfill({ json: { status: "mastered", streak: 2, revision: 2, wrongCount: 1,
            result: { isCorrect: true, workedSolution: { correctAnswers: { answer: "2" },
              steps: [{ text: "4 × 2 + 1 = 9" }] } } } });
        }
        if (url.pathname.endsWith("/sessions/active")) {
          return route.fulfill({ status: 404, json: { detail: "no active session" } });
        }
        return route.fulfill({ json: { curricula: [], topics: [], skills: [], settings: { dailyOrbitCurricula: [] } } });
      });
      await page.goto(`/${locale}/training`);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      await button(title).click();
      const lesson = page.getByRole("link", { name: en ? "Space Academy lesson" : "Pelajaran Akademi Antariksa" });
      const href = new URL((await lesson.getAttribute("href"))!, page.url());
      expect(href.pathname).toBe(`/${locale}/academy`);
      expect(Object.fromEntries(href.searchParams)).toMatchObject({
        grade: "3", skill: "num-div-remainder", lesson: "g3-md-l1", curriculum: "SINGAPORE_MOE",
      });
      const start = button(en ? "Retry all open mistakes" : "Coba lagi semua soal yang belum dikuasai");
      expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await start.click();
      await expect(button(toggle)).toHaveCount(0);
      await page.locator("#ans-answer").fill("2");
      await button(en ? "Submit Answer" : "Kirim Jawaban").click();
      await expect(button(toggle)).toBeVisible();
      await expect(page.getByText("4 × 2 + 1 = 9")).toHaveCount(0);
      await button(toggle).click();
      await expect(page.getByText("4 × 2 + 1 = 9")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await button(en ? "Back to the bank" : "Kembali ke bank soal").click();
      await expect(button(en ? "Open (0)" : "Belum dikuasai (0)")).toBeVisible();
    });
  }
}

test("Mistake Bank clears stale answers and error state after 409 conflict", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  const makeItem = (id: string, stem: string) => ({
    id, source: "training", status: "open", wrongCount: 1, streak: 0, revision: 0, lesson: "g3-md-l1",
    question: {
      id: `q-${id}`, templateCode: "g3_div_with_remainder", skillCode: "num-div-remainder",
      skillName: "Remainders", curriculumCode: "SINGAPORE_MOE", grade: 3, difficulty: 1,
      inputType: "single_numeric", locale: "en", stem, parts: [{ key: "answer" }], hints: [], ttsText: stem,
    },
  });
  const first = makeItem("m-1", "9 ÷ 4 = ?");
  const second = makeItem("m-2", "11 ÷ 4 = ?");
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { user: { id: "pilot", role: "STUDENT", grade: 3,
        displayName: "Nova", preferredLocale: "en", timezone: "Asia/Jakarta" } } });
    }
    if (url.pathname.endsWith("/practice/mistakes")) {
      return route.fulfill({ json: { items: [first, second], total: 2 } });
    }
    if (url.pathname.endsWith("/m-1/retry")) {
      return route.fulfill({ status: 409, json: { title: "Conflict", detail: "mistake already updated" } });
    }
    if (url.pathname.endsWith("/sessions/active")) {
      return route.fulfill({ status: 404, json: { detail: "no active session" } });
    }
    return route.fulfill({ json: { curricula: [], topics: [], skills: [], settings: { dailyOrbitCurricula: [] } } });
  });
  await page.goto("/en/training");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Mistake Bank").click();
  await button("Retry all open mistakes").click();
  await page.locator("#ans-answer").fill("7");
  await button("Submit Answer").click();
  // Conflicted item disappears with notice, next item starts clean without previous answer or error banner.
  await expect(page.getByText("11 ÷ 4 = ?")).toBeVisible();
  await expect(page.getByText("This question was already updated in another tab, so we moved on.")).toBeVisible();
  await expect(page.locator("#ans-answer")).toHaveValue("");
  await expect(page.getByText("We couldn’t update your bank. Please try again.")).toHaveCount(0);
});
