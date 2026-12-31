import { expect, test, type Page } from "@playwright/test";

const TOPICS = {
  topics: [
    {
      code: "g3-mul-div",
      grade: 3,
      title: "Multiplication & Division",
      ageBand: "8-10",
      scrollsEarned: 0,
      totalScrolls: 2,
      lessons: [
        {
          code: "g3-md-l1",
          title: "Remainders",
          ageBand: "8-10",
          completionPct: 25,
          scrollEarned: false,
          skillCode: "num-div-remainder",
          started: true,
          completed: false,
          nextStep: "DO_LEARN",
          nextQuestionIndex: 2,
        },
        {
          code: "g3-md-l2",
          title: "Division Facts",
          ageBand: "8-10",
          completionPct: 0,
          scrollEarned: false,
          skillCode: "num-div-facts",
          started: false,
          completed: false,
        },
      ],
    },
  ],
  resume: {
    lessonCode: "g3-md-l1",
    topicCode: "g3-mul-div",
    title: "Remainders",
    grade: 3,
    ageBand: "8-10",
    skillCode: "num-div-remainder",
    nextStep: "DO_LEARN",
    nextQuestionIndex: 2,
    completionPct: 25,
    scrollEarned: false,
    updatedAt: "2026-12-28T06:00:00Z",
  },
  progress: {
    lessonsTotal: 2,
    lessonsStarted: 1,
    lessonsCompleted: 0,
    scrollsEarned: 0,
    scrollsTotal: 2,
    completionPct: 13,
    hasEvidence: true,
  },
  skillProgress: [
    {
      skillCode: "num-div-remainder",
      skillName: "Division with Remainders",
      grade: 3,
      lessonsTotal: 1,
      lessonsStarted: 1,
      lessonsCompleted: 0,
      scrollsEarned: 0,
      scrollsTotal: 1,
      completionPct: 25,
      hasEvidence: true,
    },
    {
      skillCode: "num-div-facts",
      skillName: "Division Facts",
      grade: 3,
      lessonsTotal: 1,
      lessonsStarted: 0,
      lessonsCompleted: 0,
      scrollsEarned: 0,
      scrollsTotal: 1,
      completionPct: null,
      hasEvidence: false,
    },
  ],
};

const LESSON = {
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
        templateCode: "g3_div_with_remainder",
        seed: 1,
        skillCode: "num-div-remainder",
        skillName: "Remainders",
        curriculumCode: "SINGAPORE_MOE",
        grade: 3,
        difficulty: 3,
        inputType: "single_numeric",
        locale: "en",
        stem: "7 ÷ 2 = ?",
        ttsText: "7 divided by 2",
        hints: [],
      },
      solved: true,
      lastWrong: false,
    },
    {
      index: 2,
      question: {
        id: "q-2",
        templateCode: "g3_div_with_remainder",
        seed: 2,
        skillCode: "num-div-remainder",
        skillName: "Remainders",
        curriculumCode: "SINGAPORE_MOE",
        grade: 3,
        difficulty: 3,
        inputType: "multi_numeric",
        parts: [{ key: "quotient" }, { key: "remainder" }],
        locale: "en",
        stem: "9 = 4 × ___ + ___",
        ttsText: "9 divided by 4",
        hints: [],
      },
      solved: false,
      lastWrong: false,
    },
  ],
  selfCheck: [{ key: "c1", label: "I can solve it", checked: false }],
};

async function mockApi(page: Page, locale: "en" | "id") {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "student-1",
          role: "STUDENT",
          displayName: "Nova",
          grade: 3,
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
  await page.route("**/api/v1/training/hots**", (route) =>
    route.fulfill({ json: { quadrants: [] } })
  );
  await page.route("**/api/v1/academy/topics**", (route) =>
    route.fulfill({ json: TOPICS })
  );
  await page.route("**/api/v1/academy/lessons/g3-md-l1**", (route) =>
    route.fulfill({ json: LESSON })
  );
}

const LABELS = {
  en: {
    continue: "Continue Lesson",
    unassessed: "Not assessed yet",
  },
  id: {
    continue: "Lanjutkan Pelajaran",
    unassessed: "Belum dinilai",
  },
} as const;

for (const locale of ["en", "id"] as const) {
  for (const width of [375, 768, 1440] as const) {
    test(`academy resume CTA is keyboard accessible with 44px target (${locale}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockApi(page, locale);
      await page.goto(`/${locale}/academy?grade=3`);

      const cta = page.getByRole("link", { name: LABELS[locale].continue });
      await expect(cta).toBeVisible();
      const box = await cta.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      await expect(cta).toHaveAttribute("href", /lesson=g3-md-l1/);
      await expect(cta).toHaveAttribute("href", /question=2/);

      const unstarted = page.locator('[data-skill-progress="num-div-facts"]');
      await expect(unstarted).toContainText(LABELS[locale].unassessed);
      await expect(unstarted).not.toContainText("0%");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
        )
      ).toBe(true);

      await cta.focus();
      await expect(cta).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(
        new RegExp(`/${locale}/academy\\?.*lesson=g3-md-l1.*question=2`)
      );
      const blanks = page.locator("form p input");
      await expect(blanks).toHaveCount(2);
      for (const [i, value] of ["2", "1"].entries()) {
        const input = blanks.nth(i);
        await input.fill(value);
        await expect(input).toHaveValue(value);
        const bounds = await input.boundingBox();
        expect(bounds?.height).toBeGreaterThanOrEqual(44);
        expect(bounds?.width).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.getByRole("button", { name: locale === "id" ? "Soal 2" : "Question 2", exact: true })).toHaveClass(/bg-\[#6366F1\]/);
    });
  }
}
