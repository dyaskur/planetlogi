import { expect, test, type Page } from "@playwright/test";

const CURRICULA = [
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka", description: "National", skillCount: 1 },
  { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "MOE", skillCount: 1 },
  { code: "CAMBRIDGE_0096", name: "Cambridge Primary 0096", description: "Cambridge", skillCount: 1 },
  { code: "HOTS_WHEEL", name: "HOTS Constellation", description: "Heuristics", skillCount: 1 },
];

const SKILLS = [
  {
    code: "num-div-remainder",
    name: "Division with Remainders",
    grade: 3,
    topicCode: "mul-div",
    topicName: "Multiplication & Division",
    curricula: ["KURIKULUM_MERDEKA", "SINGAPORE_MOE"],
    category: "CORE",
    difficulty: 3,
    templateCode: "g3_div_with_remainder",
    nationalAvgPct: 64,
    attemptsCount: 10,
    correctCount: 8,
    proficiencyPct: 80,
    proficiencyTier: "MASTERY",
    bestSessionScore: 8,
    bestStars: 2,
  },
  {
    code: "hots-work-backwards",
    name: "Working Backwards Strategy",
    grade: 4,
    topicCode: "hots",
    topicName: "HOTS",
    curricula: ["HOTS_WHEEL"],
    category: "HOTS",
    difficulty: 4,
    heuristicCode: "WORK_BACKWARDS",
    ageBand: "8-11",
    templateCode: "g4_work_backwards_hots",
    nationalAvgPct: 58,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
];

const TOPICS = [
  {
    code: "g3-mul-div",
    grade: 3,
    title: "Multiplication & Division",
    ageBand: "8-10",
    scrollsEarned: 0,
    totalScrolls: 1,
    lessons: [
      {
        code: "g3-md-l1",
        title: "Remainders",
        ageBand: "8-10",
        completionPct: 25,
        scrollEarned: false,
        skillCode: "num-div-remainder",
      },
    ],
  },
];

async function mockApi(page: Page, locale: "en" | "id") {
  let practiceStarts = 0;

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
    route.fulfill({ json: { curricula: CURRICULA } })
  );
  await page.route("**/api/v1/training/skills**", (route) => {
    const url = new URL(route.request().url());
    const curriculum = url.searchParams.get("curriculum") ?? "SINGAPORE_MOE";
    const grade = Number(url.searchParams.get("grade") ?? "1");
    const filtered = SKILLS.filter(
      (sk) =>
        (curriculum === "ALL" || sk.curricula.includes(curriculum)) &&
        (grade === 0 || sk.grade === grade)
    );
    return route.fulfill({ json: { skills: filtered } });
  });
  await page.route("**/api/v1/training/sessions", (route) => {
    practiceStarts += 1;
    return route.fulfill({ status: 503, json: { message: "unavailable" } });
  });
  await page.route("**/api/v1/academy/topics**", (route) => {
    const grade = Number(new URL(route.request().url()).searchParams.get("grade") ?? "1");
    return route.fulfill({
      json: { topics: grade === 0 ? TOPICS : TOPICS.filter((t) => t.grade === grade) },
    });
  });
  await page.route("**/api/v1/academy/lessons/g3-md-l1**", (route) =>
    route.fulfill({
      json: {
        code: "g3-md-l1",
        topicCode: "g3-mul-div",
        title: "Remainders",
        ageBand: "8-10",
        skillCode: "num-div-remainder",
        storyVideoTitle: "Story",
        conceptVideoTitle: "Concept",
        completionPct: 25,
        scrollEarned: false,
        doAndLearn: [
          {
            index: 1,
            question: {
              id: "q-1",
              code: "q-1",
              templateCode: "g3_div_with_remainder",
              seed: 1,
              skillCode: "num-div-remainder",
              skillName: "Division with Remainders",
              grade: 3,
              difficulty: 3,
              type: "NUMERIC_SINGLE",
              stem: "7 ÷ 2 = ?",
              inputs: [{ key: "answer", label: "Answer", kind: "NUMBER" }],
            },
            solved: false,
            lastWrong: false,
          },
        ],
        selfCheck: [{ key: "c1", label: "I can divide with remainders", checked: false }],
      },
    })
  );

  return { getPracticeStarts: () => practiceStarts };
}

for (const locale of ["en", "id"] as const) {
  for (const width of [375, 768, 1440] as const) {
    test(`academy-training round-trip preserves context with >=44px controls (${locale}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const tracker = await mockApi(page, locale);

      await page.goto(`/${locale}/training`);
      await page.getByRole("button", { name: /Kurikulum Merdeka/ }).click();
      await page.getByRole("button", { name: locale === "id" ? "Kelas 3" : "Grade 3" }).click();

      const tutorialLink = page.getByRole("link", { name: /Tutorial/ });
      await expect(tutorialLink).toBeVisible();
      const tutorialBox = await tutorialLink.boundingBox();
      expect(tutorialBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      ).toBe(true);

      await tutorialLink.click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/academy\\?.*lesson=g3-md-l1`));
      await page.reload();

      const extraPractice = page.getByRole("link", {
        name: locale === "id" ? /Latihan Tambahan di Latihan Galaksi/ : /Practice More in Galaxy Training/,
      });
      await expect(extraPractice).toBeVisible();
      const extraBox = await extraPractice.boundingBox();
      expect(extraBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      ).toBe(true);

      await extraPractice.click();
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/training\\?.*curriculum=KURIKULUM_MERDEKA.*grade=3.*skill=num-div-remainder`)
      );
      const focusedRow = page.locator('[data-focused-skill="true"]');
      await expect(focusedRow).toBeVisible();
      await expect(focusedRow).toBeFocused();
      expect(tracker.getPracticeStarts()).toBe(0);

      const practiceBtn = focusedRow.getByRole("button", {
        name: locale === "id" ? /Latihan/ : /Practice/,
      });
      const practiceBox = await practiceBtn.boundingBox();
      expect(practiceBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      ).toBe(true);

      // Invalid params show localized recovery without starting a session
      await page.goto(`/${locale}/training?curriculum=BAD_TRACK&grade=9&skill=num-div-remainder`);
      await expect(page.locator('[role="alert"]')).toBeVisible();
      expect(tracker.getPracticeStarts()).toBe(0);
    });
  }
}
