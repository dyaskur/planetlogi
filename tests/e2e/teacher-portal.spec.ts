import { expect, test, type Page } from "@playwright/test";

const CLASS = {
  id: "cls-3a", schoolId: "s1", schoolName: "SDN Bintang 01", name: "3-Alpha", grade: 3, teacherId: "u1",
  academicYear: 2026, rolloverMonth: 7, rolloverDay: 1, timezone: "Asia/Jakarta",
  currentCalendarAcademicYear: 2026, nextRolloverDate: "2027-07-01", rolloverEligible: false,
  students: [{
    studentId: "st1", username: "raka1234", tempPassword: "", displayName: "Raka Pratama", maskedName: "Raka P.",
    grade: 3, alumni: false, starPoints: 45, masteryPct: 80, accountProvisioned: true,
  }],
};

const REPORT = {
  generatedAt: "2026-12-30T00:00:00Z", locale: "en", schoolName: CLASS.schoolName, className: CLASS.name, grade: 3,
  academicYear: 2026, timezone: "Asia/Jakarta", localDate: "2026-12-30",
  summary: {
    activeStudents: 1, alumniStudents: 0, attemptedStudents: 0, avgMasteryPct: 0, hasWeeklyHistory: false,
    avgWeeklyActiveDays: 0, totalFocusTopics: 0,
  },
  students: [], heatmap: [], strengthTopics: [], focusTopics: [], recommendedLessons: [],
};

async function mockTeacher(page: Page, role: string | null, locale: "en" | "id") {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (/\/auth\/(me|refresh)$/.test(path)) {
      return role
        ? route.fulfill({ json: { user: { id: "u1", role, displayName: "Ibu Sari", preferredLocale: locale, timezone: "Asia/Jakarta" } } })
        : route.fulfill({ status: 401, json: {} });
    }
    if (path.endsWith("/teacher/classes")) return route.fulfill({ json: { classes: [CLASS] } });
    if (path.endsWith("/heatmap")) return route.fulfill({ json: { cells: [], assignments: [] } });
    if (path.endsWith("/report-card")) return route.fulfill({ json: REPORT });
    return route.fulfill({ status: 404, json: {} });
  });
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const locale of ["en", "id"] as const) {
  for (const role of ["TEACHER", "SCHOOL_ADMIN", "ADMIN"]) {
    test(`${role} opens a class and its printable report (${locale})`, async ({ page }) => {
      await mockTeacher(page, role, locale);
      await page.goto(`/${locale}/teacher`);
      await expect(page.getByText("SDN Bintang 01", { exact: false }).first()).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(1);
      // School onboarding stays in the admin portal.
      await expect(page.getByText(/onboard/i)).toHaveCount(0);

      await page.locator(`a[href="/${locale}/teacher/classes/cls-3a/report/print"]`).first().click();
      await expect(page.getByText(/^3-Alpha/)).toBeVisible();
      // The printed sheet carries neither the portal menu nor the screen-only toolbar.
      await page.emulateMedia({ media: "print" });
      await expect(page.locator("header nav")).toHaveCount(0);
      await expect(page.locator(`a[href="/${locale}/teacher"]`).first()).toBeHidden();
      await page.emulateMedia({ media: "screen" });
      expect(await overflow(page)).toBeLessThanOrEqual(1);
      await page.locator(`a[href="/${locale}/teacher"]`).first().click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/teacher$`));
    });
  }

  for (const role of ["STUDENT", "PARENT", "CONTENT_EDITOR"]) {
    test(`${role} is kept out of classes and class reports (${locale})`, async ({ page }) => {
      const classCalls: string[] = [];
      page.on("request", (r) => r.url().includes("/api/v1/teacher/") && classCalls.push(r.url()));
      await mockTeacher(page, role, locale);
      for (const path of ["teacher", "teacher/classes/cls-3a/report/print"]) {
        await page.goto(`/${locale}/${path}`);
        await expect(
          page.getByRole("heading", { name: locale === "id" ? /portal yang berbeda/i : /different portal/i })
        ).toBeVisible();
      }
      expect(classCalls).toEqual([]);
    });
  }

  test(`signed-out class report asks for sign-in (${locale})`, async ({ page }) => {
    await mockTeacher(page, null, locale);
    await page.goto(`/${locale}/teacher/classes/cls-3a/report/print`);
    await expect(page).toHaveURL(new RegExp(`/${locale}/login\\?next=.*report%2Fprint$`));
    await expect(page.locator("#loginId")).toBeVisible();
  });
}
