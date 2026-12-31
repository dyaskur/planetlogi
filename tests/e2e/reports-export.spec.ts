import { expect, test, type Page } from "@playwright/test";

const parentUser = {
  id: "parent-a",
  role: "PARENT",
  displayName: "Parent A",
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
};

const teacherUser = {
  id: "teacher-a",
  role: "TEACHER",
  displayName: "Teacher A",
  preferredLocale: "en",
  timezone: "Asia/Jakarta",
};

const sampleStudentCard = (locale: "en" | "id") => ({
  generatedAt: "2026-12-26T12:00:00Z",
  locale,
  curriculum: "SINGAPORE_MOE",
  grade: 3,
  studentName: "Raka P.",
  schoolName: "SDN Bintang Galaksi 01",
  timezone: "Asia/Jakarta",
  localDate: "2026-12-26",
  masteryCount: 1,
  competentCount: 0,
  beginningCount: 1,
  incompleteCount: 1,
  totalSkills: 3,
  attemptedSkills: 2,
  overallProficiencyPct: 65,
  overallCorrectPct: 0,
  hasOverall: false,
  answeredQuestions: 20,
  correctAnswers: 13,
  skillsUntilOverall: 3,
  answersUntilOverall: 10,
  weeklyConsistency: {
    windowDays: 7,
    activeDays: 3,
    orbitCompletedDays: 1,
    frozenDays: 1,
    hasRecordedHistory: true,
    days: [
      { date: "2026-12-20", status: "UNRECORDED", orbitCompleted: false },
      { date: "2026-12-21", status: "COMPLETED", orbitCompleted: false },
      { date: "2026-12-22", status: "FROZEN", orbitCompleted: false },
      { date: "2026-12-23", status: "MISSED", orbitCompleted: false },
      { date: "2026-12-24", status: "COMPLETED", orbitCompleted: false },
      { date: "2026-12-25", status: "UNRECORDED", orbitCompleted: false },
      { date: "2026-12-26", status: "COMPLETED", orbitCompleted: true },
    ],
  },
  streak: {
    currentStreak: 4,
    longestStreak: 7,
    cryoShields: 1,
    maxCryoShields: 3,
    todayCorrectCount: 5,
    dailyMilestoneTarget: 5,
    hasRecord: true,
  },
  strengths: [
    {
      code: "num-mul-6-7-8-9",
      name: locale === "id" ? "Perkalian 6, 7, 8, 9" : "Multiplication by 6, 7, 8, 9",
      grade: 3,
      topicCode: "mul-div",
      topicName: locale === "id" ? "Perkalian & Pembagian" : "Multiplication & Division",
      curricula: ["SINGAPORE_MOE"],
      category: "CORE",
      difficulty: 3,
      templateCode: "g3_mul_6789",
      nationalAvgPct: 72,
      attemptsCount: 10,
      correctCount: 9,
      proficiencyPct: 90,
      proficiencyTier: "MASTERY",
      bestSessionScore: 9,
      bestStars: 3,
    },
  ],
  focusAreas: [
    {
      code: "num-div-within-100",
      name: locale === "id" ? "Pembagian sampai 100" : "Division within 100",
      grade: 3,
      topicCode: "mul-div",
      topicName: locale === "id" ? "Perkalian & Pembagian" : "Multiplication & Division",
      curricula: ["SINGAPORE_MOE"],
      category: "CORE",
      difficulty: 3,
      templateCode: "g3_div_100",
      nationalAvgPct: 68,
      attemptsCount: 10,
      correctCount: 4,
      proficiencyPct: 40,
      proficiencyTier: "BEGINNING",
      bestSessionScore: 4,
      bestStars: 1,
    },
  ],
  recommendedLessons: [
    {
      lessonCode: "g3-md-l1",
      title: locale === "id" ? "Pembagian Sama Rata" : "Equal Sharing Division",
      topicCode: "g3-md",
      topicTitle: locale === "id" ? "Perkalian & Pembagian" : "Multiplication & Division",
      grade: 3,
      skillCode: "num-div-within-100",
      skillName: locale === "id" ? "Pembagian sampai 100" : "Division within 100",
      proficiencyTier: "BEGINNING",
      proficiencyPct: 40,
      completionPct: 25,
      scrollEarned: false,
    },
  ],
  skills: [
    {
      code: "num-mul-6-7-8-9",
      name: locale === "id" ? "Perkalian 6, 7, 8, 9" : "Multiplication by 6, 7, 8, 9",
      grade: 3,
      topicCode: "mul-div",
      topicName: locale === "id" ? "Perkalian & Pembagian" : "Multiplication & Division",
      curricula: ["SINGAPORE_MOE"],
      category: "CORE",
      difficulty: 3,
      templateCode: "g3_mul_6789",
      nationalAvgPct: 72,
      attemptsCount: 10,
      correctCount: 9,
      proficiencyPct: 90,
      proficiencyTier: "MASTERY",
      bestSessionScore: 9,
      bestStars: 3,
    },
    {
      code: "num-div-within-100",
      name: locale === "id" ? "Pembagian sampai 100" : "Division within 100",
      grade: 3,
      topicCode: "mul-div",
      topicName: locale === "id" ? "Perkalian & Pembagian" : "Multiplication & Division",
      curricula: ["SINGAPORE_MOE"],
      category: "CORE",
      difficulty: 3,
      templateCode: "g3_div_100",
      nationalAvgPct: 68,
      attemptsCount: 10,
      correctCount: 4,
      proficiencyPct: 40,
      proficiencyTier: "BEGINNING",
      bestSessionScore: 4,
      bestStars: 1,
    },
  ],
});

const sampleClassCard = (locale: "en" | "id") => ({
  generatedAt: "2026-12-26T12:00:00Z",
  locale,
  schoolName: "SDN Bintang Galaksi 01",
  className: "3-Alpha",
  grade: 3,
  academicYear: 2026,
  timezone: "Asia/Jakarta",
  localDate: "2026-12-26",
  summary: {
    activeStudents: 2,
    alumniStudents: 0,
    attemptedStudents: 1,
    totalSkillCells: 2,
    attemptedSkillCells: 2,
    avgMasteryPct: 65,
    avgWeeklyActiveDays: 3.5,
    hasWeeklyHistory: true,
    totalFocusTopics: 1,
  },
  students: [
    {
      maskedName: "Raka P.",
      grade: 3,
      alumni: false,
      starPoints: 42,
      currentStreak: 4,
      weeklyActiveDays: 5,
      attemptedSkills: 2,
      masteryCount: 1,
      competentCount: 0,
      beginningCount: 1,
      avgMasteryPct: 65,
    },
    {
      maskedName: "Dina M.",
      grade: 3,
      alumni: false,
      starPoints: 18,
      currentStreak: 1,
      weeklyActiveDays: 2,
      attemptedSkills: 0,
      masteryCount: 0,
      competentCount: 0,
      beginningCount: 0,
      avgMasteryPct: 0,
    },
  ],
  heatmap: [],
  strengthTopics: [
    {
      skillCode: "num-mul-6-7-8-9",
      skillName: locale === "id" ? "Perkalian 6, 7, 8, 9" : "Multiplication by 6, 7, 8, 9",
      avgMasteryPct: 90,
      weakCount: 0,
      strongCount: 2,
      attemptedCount: 2,
      studentCount: 2,
    },
  ],
  focusTopics: [
    {
      skillCode: "num-div-within-100",
      skillName: locale === "id" ? "Pembagian sampai 100" : "Division within 100",
      avgMasteryPct: 40,
      weakCount: 1,
      strongCount: 0,
      attemptedCount: 2,
      studentCount: 2,
    },
  ],
  recommendedLessons: [
    {
      lessonCode: "g3-md-l1",
      title: locale === "id" ? "Pembagian Sama Rata" : "Equal Sharing Division",
      topicCode: "g3-md",
      topicTitle: locale === "id" ? "Perkalian & Pembagian" : "Multiplication & Division",
      grade: 3,
      skillCode: "num-div-within-100",
      skillName: locale === "id" ? "Pembagian sampai 100" : "Division within 100",
      proficiencyTier: "BEGINNING",
      proficiencyPct: 40,
      completionPct: 0,
      scrollEarned: false,
    },
  ],
});

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(overflow).toBe(false);
}

for (const vp of [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`parent report card print & CSV export responsive at ${vp.width}px (EN & ID)`, async ({ page }) => {
    await page.setViewportSize(vp);

    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const loc = url.searchParams.get("locale") === "id" ? "id" : "en";
      if (url.pathname === "/api/v1/auth/me") {
        return route.fulfill({ json: { user: parentUser } });
      }
      if (url.pathname === "/api/v1/profile/children") {
        return route.fulfill({
          json: { children: [{ studentId: "child-1", firstName: "Raka", grade: 3 }] },
        });
      }
      if (url.pathname === "/api/v1/profile/bundle") {
        return route.fulfill({ json: { settings: { otpEnabled: false } } });
      }
      if (url.pathname === "/api/v1/parent/overview") {
        return route.fulfill({
          json: {
            child: { studentId: "child-1", firstName: "Raka", grade: 3, schoolName: "", nextPromotionDate: "", birthday: "", gender: "", avatarItemId: "astro_fox" },
            streakDays: 4,
            cryoShields: 1,
            masteryCount: 1,
            competentCount: 0,
            beginningCount: 1,
            incompleteCount: 1,
            focusSkills: [],
            strengthSkills: [],
          },
        });
      }
      if (url.pathname === "/api/v1/reports/report-card") {
        if (url.searchParams.get("childId") === "other-family-child") {
          return route.fulfill({ status: 403, json: { detail: "not authorized to access this report" } });
        }
        return route.fulfill({ json: sampleStudentCard(loc) });
      }
      if (url.pathname === "/api/v1/reports/export/csv") {
        return route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="planetlogi-student-progress-g3-${loc}-2026-12-26.csv"`,
          },
          body: "\uFEFFDate,Student\r\n2026-12-26,Raka P.\r\n",
        });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto("/en/parent");
    await expect(page.getByRole("button", { name: "Download CSV" })).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download CSV" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("planetlogi-student-progress-g3-en-2026-12-26.csv");

    await page.getByRole("link", { name: /Print \/ Save PDF Report Card/ }).click();
    await expect(page.getByRole("heading", { name: "Orbit Learning Progress" })).toBeVisible();
    await expect(page.getByText("Equal Sharing Division")).toBeVisible();
    await expect(page.getByText("3 of 7 active days")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Emulate print media: toolbar hides cleanly while report card remains visible.
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("button", { name: "Print / Save as PDF" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "Orbit Learning Progress" })).toBeVisible();
    await page.emulateMedia({ media: "screen" });

    // Indonesian print view
    await page.goto("/id/report/print?curriculum=SINGAPORE_MOE&grade=3&childId=child-1&from=parent");
    await expect(page.getByRole("heading", { name: "Perkembangan Belajar Orbit" })).toBeVisible();
    await expect(page.getByText("Pembagian Sama Rata")).toBeVisible();
    await expect(page.getByText("3 dari 7 hari aktif")).toBeVisible();
    await expect(page.getByText("Singapore Math MOE")).toBeVisible();
    await expect(page.getByText("SINGAPORE_MOE")).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Cross-family unauthorized view shows localized error
    await page.goto("/en/report/print?childId=other-family-child");
    await expect(page.getByRole("alert")).toContainText("not authorized");
  });
}

test("teacher class report card CSV & print work cleanly in EN/ID with masked names", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const loc = url.searchParams.get("locale") === "id" ? "id" : "en";
    if (url.pathname === "/api/v1/auth/me") {
      return route.fulfill({ json: { user: teacherUser } });
    }
    if (url.pathname === "/api/v1/teacher/classes") {
      return route.fulfill({
        json: {
          classes: [
            {
              id: "cls-3a",
              schoolId: "sch-1",
              schoolName: "SDN Bintang Galaksi 01",
              name: "3-Alpha",
              grade: 3,
              teacherId: "teacher-a",
              academicYear: 2026,
              students: [
                { studentId: "s1", username: "raka3a", tempPassword: "", displayName: "Raka Pratama", maskedName: "Raka P.", grade: 3, alumni: false, starPoints: 42, masteryPct: 65, accountProvisioned: true },
              ],
            },
          ],
        },
      });
    }
    if (url.pathname === "/api/v1/teacher/classes/cls-3a/heatmap") {
      return route.fulfill({ json: { cells: [], assignments: [] } });
    }
    if (url.pathname === "/api/v1/reports/classes/cls-3a/report-card") {
      return route.fulfill({ json: sampleClassCard(loc) });
    }
    if (url.pathname === "/api/v1/reports/classes/cls-3a/export/csv") {
      return route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="planetlogi-class-progress-g3-${loc}-2026-12-26.csv"`,
        },
        body: "\uFEFFDate,Student (Masked)\r\n2026-12-26,Raka P.\r\n",
      });
    }
    if (url.pathname === "/api/v1/reports/classes/cls-other/report-card") {
      return route.fulfill({ status: 403, json: { detail: "not authorized to access this report" } });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto("/en/teacher");
  const dlPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Class CSV" }).click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toBe("planetlogi-class-progress-g3-en-2026-12-26.csv");

  await page.getByRole("link", { name: /Print \/ Save Class PDF/ }).click();
  await expect(page.getByRole("heading", { name: "Class Mastery & Consistency Summary" })).toBeVisible();
  await expect(page.getByText("Raka P.")).toBeVisible();
  await expect(page.getByText("raka3a")).toHaveCount(0);
  await expect(page.getByText("Raka Pratama")).toHaveCount(0);
  await assertNoHorizontalOverflow(page);

  await page.goto("/id/teacher/classes/cls-3a/report/print");
  await expect(page.getByRole("heading", { name: "Ringkasan Penguasaan & Konsistensi Kelas" })).toBeVisible();
  await expect(page.getByText("Pembagian Sama Rata")).toBeVisible();
  await expect(page.getByText("3,5 / 7 hari")).toBeVisible();
  await expect(page.getByRole("row", { name: /Dina M\./ })).toContainText("—");
  await assertNoHorizontalOverflow(page);

  await page.goto("/en/teacher/classes/cls-3a/report/print");
  await expect(page.getByRole("heading", { name: "Class Mastery & Consistency Summary" })).toBeVisible();
  await expect(page.getByText("3.5 / 7 days")).toBeVisible();
  await expect(page.getByText("Academic Year")).toBeVisible();
  await expect(page.getByText("Timezone")).toBeVisible();

  await page.goto("/en/teacher/classes/cls-other/report/print");
  await expect(page.getByRole("alert")).toContainText("not authorized");
});
