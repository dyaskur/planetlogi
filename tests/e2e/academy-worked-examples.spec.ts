import { expect, test, type Page } from "@playwright/test";
import { getWebBaseUrl } from "./e2eOrigins";

// The family profile defaults to the teacher portal. Academy needs the combined web app.
test.use({ baseURL: getWebBaseUrl() });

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

async function mockBaseApi(page: Page, locale: "en" | "id", allowMovie = false) {
  // Keep these worked examples reachable when a fixture gains a story movie.
  if (!allowMovie) await page.route(/\/LessonMoviePlayer(?:-[^/]+)?\.(?:tsx|js)(?:\?.*)?$/, (route) => route.abort());
  await page.route("**/api/v1/tts/status", (route) => route.fulfill({ json: { audioAvailable: false } }));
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

  await page.route("**/api/v1/academy/lessons/g6-ch-l6**", (route) =>
    route.fulfill({
      json: makeLesson("g6-ch-l6", 6, "geo-composite-circles", locale === "id" ? "Bangun Gabungan Lingkaran" : "Composite Circle Figures"),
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
  await page.route("**/api/v1/academy/lessons/g6-ch-l4**", (route) =>
    route.fulfill({
      json: makeLesson(
        "g6-ch-l4",
        6,
        "geo-semicircle-perimeter",
        locale === "id" ? "Keliling Setengah Lingkaran" : "Perimeter of a Semicircle",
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
    test(`discovered movie opens in both languages (${locale}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockBaseApi(page, locale, true);
      await page.route("**/api/v1/academy/lessons/g1-sh-l4**", (route) =>
        route.fulfill({ json: makeLesson("g1-sh-l4", 1, "patterns", locale === "en" ? "Patterns" : "Pola") })
      );
      await page.goto(`/${locale}/academy?grade=1&lesson=g1-sh-l4`);
      await page.getByRole("button", { name: locale === "en" ? /Interactive movie/ : /Film interaktif/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByTestId("worked-example-player")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test(`worked example renders cleanly with >=44px controls and zero mutations (${locale}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const tracker = await mockBaseApi(page, locale);

      // No-media lesson without a movie -> read-only worked example, no blank video frame
      await page.goto(`/${locale}/academy?grade=6&lesson=g6-ch-l6`);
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

      // G6 mathengine-backed lesson (previously supplemental) -> diagram renders with no video
      await page.goto(`/${locale}/academy?grade=6&lesson=g6-ch-l5`);
      const g6Player = page.getByTestId("worked-example-player");
      await expect(g6Player).toBeVisible();
      await expect(g6Player).toHaveAttribute("data-source", "mathengine");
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

  await page.goto("/en/academy?grade=6&lesson=g6-ch-l4");
  await expect(page.getByRole("alert").filter({ hasText: /couldn't play right now/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try Video Again" })).toBeVisible();
  await expect(page.getByTestId("worked-example-player")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
});
