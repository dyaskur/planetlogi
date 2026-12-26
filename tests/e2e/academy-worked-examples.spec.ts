import { expect, test, type Page } from "@playwright/test";

function makeLesson(
  code: string,
  grade: number,
  skillCode: string,
  title: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    code,
    topicCode: `g${grade}-topic`,
    title,
    ageBand: grade <= 2 ? "6-8" : "10-12",
    skillCode,
    storyVideoTitle: title,
    conceptVideoTitle: title,
    completionPct: 0,
    scrollEarned: false,
    doAndLearn: [
      {
        index: 1,
        question: {
          id: `q-${code}-1`,
          templateCode: code === "g6-ch-l5" ? "g6_quarter_circle_area" : "g1_order_numbers_20",
          seed: 1,
          skillCode,
          skillName: title,
          curriculumCode: "SINGAPORE_MOE",
          grade,
          difficulty: 2,
          inputType: "single_numeric",
          locale: "en",
          stem: code === "g6-ch-l5" ? "Find the area of a quarter circle with radius 14 cm." : "Order the numbers: 12, 4, 19.",
          ttsText: title,
          hints: [],
        },
        solved: false,
        lastWrong: false,
      },
    ],
    selfCheck: [{ key: "c1", label: "I understand this concept", checked: false }],
    ...overrides,
  };
}

async function mockBaseApi(page: Page, locale: "en" | "id") {
  let mutations = 0;

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "student-1",
          role: "STUDENT",
          displayName: "Nova",
          grade: 1,
          preferredLocale: locale,
          timezone: "Asia/Jakarta",
        },
      },
    })
  );
  await page.route("**/api/v1/notifications**", (route) =>
    route.fulfill({ json: { items: [] } })
  );
  await page.route("**/api/v1/bonus-gift**", (route) =>
    route.fulfill({ json: { claimed: true, rewardAc: 2 } })
  );
  await page.route("**/api/v1/training/curricula**", (route) =>
    route.fulfill({ json: { curricula: [] } })
  );
  await page.route("**/api/v1/training/skills**", (route) =>
    route.fulfill({ json: { skills: [] } })
  );
  await page.route("**/api/v1/academy/topics**", (route) =>
    route.fulfill({ json: { topics: [] } })
  );
  await page.route("**/api/v1/academy/do-learn/**", (route) => {
    mutations += 1;
    return route.fulfill({ status: 500, json: { message: "unexpected mutation" } });
  });
  await page.route("**/api/v1/academy/self-check**", (route) => {
    mutations += 1;
    return route.fulfill({ status: 500, json: { message: "unexpected mutation" } });
  });
  await page.route("**/api/v1/academy/scroll/**", (route) => {
    mutations += 1;
    return route.fulfill({ status: 500, json: { message: "unexpected mutation" } });
  });

  await page.route("**/api/v1/academy/lessons/g1-wn-l4**", (route) =>
    route.fulfill({
      json: makeLesson("g1-wn-l4", 1, "num-order-within-20", locale === "id" ? "Terbesar & Terkecil sampai 20" : "Greatest & Smallest within 20"),
    })
  );
  await page.route("**/api/v1/academy/lessons/g6-ch-l5**", (route) =>
    route.fulfill({
      json: makeLesson("g6-ch-l5", 6, "geo-quarter-circle-area", locale === "id" ? "Luas Seperempat Lingkaran" : "Area of a Quarter Circle"),
    })
  );
  await page.route("**/api/v1/academy/lessons/g3-fr-l4**", (route) =>
    route.fulfill({
      json: makeLesson("g3-fr-l4", 3, "frac-compare-unlike", locale === "id" ? "Membandingkan Pecahan Berbeda" : "Compare Fractions"),
    })
  );
  await page.route("**/api/v1/academy/lessons/g1-wn-l3**", (route) =>
    route.fulfill({
      json: makeLesson(
        "g1-wn-l3",
        1,
        "num-before-after-20",
        locale === "id" ? "Bilangan Sebelum & Sesudah" : "Number Just Before & After",
        {
          conceptVideoUrl: "https://broken.invalid/concept.mp4",
        }
      ),
    })
  );

  return { getMutations: () => mutations };
}

for (const locale of ["en", "id"] as const) {
  for (const width of [375, 768, 1440] as const) {
    test(`worked example renders cleanly with >=44px controls and zero mutations (${locale}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const tracker = await mockBaseApi(page, locale);

      // G1 no-media lesson -> read-only worked example, no blank video frame
      await page.goto(`/${locale}/academy?grade=1&lesson=g1-wn-l4`);
      const examplePlayer = page.getByTestId("worked-example-player");
      await expect(examplePlayer).toBeVisible();
      await expect(examplePlayer).toHaveAttribute("data-source", "mathengine");
      await expect(page.locator("video")).toHaveCount(0);
      await expect(page.locator("iframe")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      ).toBe(true);

      const nextBtn = examplePlayer.getByRole("button", {
        name: locale === "id" ? "Berikutnya" : "Next",
      });
      const backBtn = examplePlayer.getByRole("button", {
        name: locale === "id" ? "Kembali" : "Back",
      });
      const practiceBtn = examplePlayer.getByRole("button", {
        name: locale === "id" ? "Lanjut ke Latihan Terbimbing" : "Go to Guided Practice",
      });

      expect((await nextBtn.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((await backBtn.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((await practiceBtn.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

      await nextBtn.click();
      await nextBtn.click();
      await expect(examplePlayer).toContainText(locale === "id" ? "Jawaban:" : "Answer:");
      await practiceBtn.click();
      expect(tracker.getMutations()).toBe(0);

      // G6 supplemental tiny-pool lesson -> neutral badge (no human-review claim) + diagram
      await page.goto(`/${locale}/academy?grade=6&lesson=g6-ch-l5`);
      const g6Player = page.getByTestId("worked-example-player");
      await expect(g6Player).toBeVisible();
      await expect(g6Player).toHaveAttribute("data-source", "supplemental");
      await expect(g6Player).not.toContainText(/Reviewed|Terkurasi/);
      await expect(g6Player.getByRole("img")).toBeVisible();
      await expect(page.locator("video")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      ).toBe(true);

      // G3 supplemental distinct lesson -> answer 5/6 (not live 3/4)
      await page.goto(`/${locale}/academy?grade=3&lesson=g3-fr-l4`);
      const g3Player = page.getByTestId("worked-example-player");
      await expect(g3Player).toBeVisible();
      await expect(g3Player).toHaveAttribute("data-source", "supplemental");
      await expect(g3Player).toContainText("5/6");
      await expect(g3Player).not.toContainText("3/4");
      expect(tracker.getMutations()).toBe(0);
    });
  }
}

test("broken concept video falls back to worked example with retry button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockBaseApi(page, "en");
  await page.route("https://broken.invalid/**", (route) => route.abort("failed"));

  await page.goto("/en/academy?grade=1&lesson=g1-wn-l3");
  await expect(page.getByRole("alert")).toContainText(/couldn't play right now/i);
  await expect(page.getByRole("button", { name: "Try Video Again" })).toBeVisible();
  await expect(page.getByTestId("worked-example-player")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
});
