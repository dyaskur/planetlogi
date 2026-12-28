import { expect, test, type Page } from "@playwright/test";

const CURRICULA = [
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka", description: "National", skillCount: 1 },
  { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "MOE", skillCount: 1 },
  { code: "CAMBRIDGE_0096", name: "Cambridge Primary 0096", description: "Cambridge", skillCount: 1 },
  { code: "CHALLENGING_MATHS", name: "Challenging Maths", description: "Challenging", skillCount: 1 },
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
    nationalAvgPct: null,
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
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
  {
    code: "wp-sum-difference",
    name: "Sum & Difference Model",
    grade: 3,
    topicCode: "word-problems",
    topicName: "Word Problems",
    curricula: ["HOTS_WHEEL", "CHALLENGING_MATHS", "SINGAPORE_MOE"],
    category: "HOTS",
    difficulty: 4,
    templateCode: "g3_hots_sum_diff",
    nationalAvgPct: null,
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
  {
    code: "g4-hots",
    grade: 4,
    title: "HOTS Backwards",
    ageBand: "8-11",
    scrollsEarned: 0,
    totalScrolls: 1,
    lessons: [
      {
        code: "g4-hots-l1",
        title: "Working Backwards",
        ageBand: "8-11",
        completionPct: 0,
        scrollEarned: false,
        skillCode: "hots-work-backwards",
      },
    ],
  },
];

function makeLesson(code: string, skillCode: string, grade: number, title: string) {
  return {
    code,
    topicCode: code.startsWith("g4") ? "g4-hots" : "g3-mul-div",
    title,
    ageBand: grade >= 4 ? "8-11" : "8-10",
    skillCode,
    storyVideoTitle: "Story",
    conceptVideoTitle: "Concept",
    completionPct: 25,
    scrollEarned: false,
    doAndLearn: [
      {
        index: 1,
        question: {
          id: "q-1",
          templateCode: "g3_div_with_remainder",
          seed: 1,
          skillCode,
          skillName: title,
          curriculumCode: "SINGAPORE_MOE",
          grade,
          difficulty: 3,
          inputType: "single_numeric",
          locale: "en",
          stem: "7 ÷ 2 = ?",
          ttsText: "7 divided by 2",
          hints: [],
        },
        solved: false,
        lastWrong: false,
      },
    ],
    selfCheck: [{ key: "c1", label: "I can solve it", checked: false }],
  };
}

async function mockApi(page: Page, locale: "en" | "id") {
  let practiceStarts = 0;
  let studentId = "student-1";

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: studentId,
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
  await page.route("**/api/v1/training/hots**", (route) =>
    route.fulfill({
      json: {
        quadrants: [
          {
            code: "PROCESS",
            name: "Walking Through the Process",
            heuristics: [
              {
                code: "WORK_BACKWARDS",
                name: "Work Backwards",
                skillCount: 1,
                skills: [SKILLS[1]],
              },
            ],
          },
        ],
      },
    })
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
  // Include trailing ** because apiClient appends ?locale=...
  await page.route("**/api/v1/training/sessions**", (route) => {
    if (route.request().method() === "POST") practiceStarts += 1;
    return route.fulfill({ status: 404, json: { message: "unavailable" } });
  });
  await page.route("**/api/v1/profile/bundle**", (route) => route.fulfill({ status: 404 }));
  await page.route("**/api/v1/training/review-queue**", (route) => route.fulfill({ json: { dueCount: 0, skills: [] } }));
  await page.route("**/api/v1/training/weekly-goal**", (route) => route.fulfill({ status: 404 }));
  await page.route("**/api/v1/academy/topics**", (route) => {
    const grade = Number(new URL(route.request().url()).searchParams.get("grade") ?? "1");
    return route.fulfill({
      json: { topics: grade === 0 ? TOPICS : TOPICS.filter((t) => t.grade === grade) },
    });
  });
  await page.route("**/api/v1/academy/lessons/g3-md-l1**", (route) =>
    route.fulfill({ json: makeLesson("g3-md-l1", "num-div-remainder", 3, "Remainders") })
  );
  await page.route("**/api/v1/academy/lessons/g4-hots-l1**", (route) =>
    route.fulfill({ json: makeLesson("g4-hots-l1", "hots-work-backwards", 4, "Working Backwards") })
  );
  await page.route("**/api/v1/academy/lessons/g3-n10k-l6**", (route) =>
    route.fulfill({ json: makeLesson("g3-n10k-l6", "wp-sum-difference", 3, "Sum & Difference") })
  );

  return { getPracticeStarts: () => practiceStarts, setStudent: (id: string) => { studentId = id; } };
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

      // Browser Back returns to Academy lesson, Back again restores original Training view
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/${locale}/academy\\?.*lesson=g3-md-l1`));
      await page.goBack();
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/training\\?.*curriculum=KURIKULUM_MERDEKA.*grade=3`)
      );
      expect(tracker.getPracticeStarts()).toBe(0);

      await page.goForward();
      await page.goForward();
      await expect(focusedRow).toBeFocused();

      const practiceBtn = focusedRow.getByRole("button", {
        name: locale === "id" ? /Latihan/ : /Practice/,
      });
      const practiceBox = await practiceBtn.boundingBox();
      expect(practiceBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      ).toBe(true);

      // Deliberate double click must trigger at most one intercepted POST /training/sessions?locale=
      await practiceBtn.dblclick();
      await expect.poll(() => tracker.getPracticeStarts()).toBe(1);
    });
  }
}

test("direct lesson, HOTS round-trip, non-wheel fallback, locale switch, and JSON-parsed invalid params", async ({
  page,
}) => {
  const tracker = await mockApi(page, "en");

  // Direct HOTS lesson URL + reload -> Extra Practice focuses HOTS wheel row
  await page.goto("/en/academy?lesson=g4-hots-l1");
  await page.reload();
  const hotsExtra = page.getByRole("link", { name: /Practice More in Galaxy Training/ });
  await expect(hotsExtra).toBeVisible();
  await hotsExtra.click();
  await expect(page).toHaveURL(/\/en\/training\?.*curriculum=HOTS_WHEEL.*skill=hots-work-backwards/);
  await expect(page.locator('[data-focused-skill="true"]')).toHaveAttribute(
    "data-skill-row",
    "hots-work-backwards"
  );

  // Locale switch preserves query context with zero practice sessions
  const languageSwitch = page.getByRole("button", { name: /Bahasa Indonesia/ });
  if (!(await languageSwitch.isVisible())) {
    await page.getByRole("button", { name: "More Options" }).click();
  }
  await languageSwitch.click();
  await expect(page).toHaveURL(/\/id\/training\?.*curriculum=HOTS_WHEEL.*skill=hots-work-backwards/);
  await expect(page.locator('[data-focused-skill="true"]')).toHaveAttribute(
    "data-skill-row",
    "hots-work-backwards"
  );

  // Non-wheel skill claiming HOTS_WHEEL falls back cleanly on Academy & recovers on Training
  await page.goto("/en/academy?curriculum=HOTS_WHEEL&grade=3&lesson=g3-n10k-l6");
  const fallbackExtra = page.getByRole("link", { name: /Practice More in Galaxy Training/ });
  await expect(fallbackExtra).toHaveAttribute("href", /curriculum=CHALLENGING_MATHS/);

  await page.goto("/en/training?curriculum=HOTS_WHEEL&grade=3&skill=wp-sum-difference");
  await expect(page.locator('[role="alert"]')).toBeVisible();
  await page.getByRole("button", { name: /Open Sum & Difference Model/ }).click();
  await expect(page.locator('[data-focused-skill="true"]')).toHaveAttribute(
    "data-skill-row",
    "wp-sum-difference"
  );

  // JSON-parsed invalid query values surface localized recovery
  await page.goto("/en/training?curriculum=KURIKULUM_MERDEKA&grade=true&skill=num-div-remainder");
  await expect(page.locator('[role="alert"]')).toContainText("true");

  // Academy hub invalid grade shows localized recovery notice with fallback grade
  await page.goto("/en/academy?grade=99");
  await expect(page.locator('[role="alert"]')).toContainText("99");

  expect(tracker.getPracticeStarts()).toBe(0);
});

for (const locale of ["en", "id"] as const) {
  test(`training remembers each account on a shared device (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const tracker = await mockApi(page, locale);
    await page.goto(`/${locale}/training`);
    await page.getByRole("button", { name: /Cambridge Primary/ }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("pl_training_curriculum:student-1"))).toBe("CAMBRIDGE_0096");
    tracker.setStudent("student-2");
    await page.goto(`/${locale}/training`);
    await expect(page.getByRole("button", { name: /Cambridge Primary/ })).not.toHaveClass(/border-\[#22D3EE\]/);
    await page.getByRole("button", { name: /Kurikulum Merdeka/ }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("pl_training_curriculum:student-2"))).toBe("KURIKULUM_MERDEKA");
    tracker.setStudent("student-1");
    await page.goto(`/${locale}/training`);
    await expect(page.getByRole("button", { name: /Cambridge Primary/ })).toHaveClass(/border-\[#22D3EE\]/);
  });
}

for (const locale of ["en", "id"] as const) {
  test(`first skill is within one mobile viewport of scrolling (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, locale);
    await page.goto(`/${locale}/training?curriculum=KURIKULUM_MERDEKA&grade=3`);
    const skill = page.getByText("Division with Remainders", { exact: true }).first();
    await expect(skill).toBeVisible();
    const distance = await skill.evaluate((element) => Math.max(0, element.getBoundingClientRect().bottom - window.innerHeight));
    console.log(`first skill scroll distance (${locale}): ${distance}px`);
    expect(distance).toBeLessThanOrEqual(422);
  });
}
