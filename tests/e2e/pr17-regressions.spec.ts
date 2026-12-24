import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"] as const) {
  test(`teacher form resets stale results (${locale})`, async ({ page }) => {
    const id = locale === "id";
    await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: {
      id: "teacher-1", role: "TEACHER", displayName: "Teacher", preferredLocale: locale, timezone: "Asia/Jakarta",
    } } }));
    await page.route("**/api/v1/teacher/classes", (route) => route.fulfill({ json: { classes: [
      { id: "cls-3a", name: "3A", grade: 3, students: [] },
    ] } }));
    let releaseImport!: () => void;
    const importPending = new Promise<void>((resolve) => { releaseImport = resolve; });
    await page.route("**/api/v1/teacher/classes/cls-3a/import-csv", async (route) => { await importPending; return route.fulfill({ json: {
      classId: "cls-3a", totalRows: 1, importedCount: 0, skippedCount: 1, createdPilots: [], issues: [{ row: 2, reason: "grade must be an integer between 1 and 6" }],
    } }); });
    let releaseAssignment!: () => void;
    const assignmentPending = new Promise<void>((resolve) => { releaseAssignment = resolve; });
    await page.route("**/api/v1/teacher/classes/cls-3a/assignments", async (route) => { await assignmentPending; return route.fulfill({ json: { assignedCount: 2 } }); });
    await page.goto(`/${locale}/teacher`);
    await page.getByRole("button", { name: id ? "Impor Siswa" : "Import Students" }).click();
    await expect(page.locator("textarea")).toBeDisabled();
    releaseImport();
    const issue = page.getByRole("list", { name: id ? "Masalah impor" : "Import issues" });
    await expect(issue).toBeVisible();
    await page.locator("textarea").fill("display_name,grade\nAlya,3");
    await expect(issue).toHaveCount(0);
    await expect(page.getByText(id ? "Berhasil mengimpor 0 pilot" : "Imported 0 pilots", { exact: false })).toHaveCount(0);
    await page.getByRole("button", { name: id ? "Tugas Massal Kelas" : "Bulk Assignments" }).click();
    const title = page.getByLabel(id ? "Judul Tugas" : "Assignment Title");
    const due = page.getByLabel(id ? "Batas Waktu" : "Due Date");
    const submit = page.getByRole("button", { name: id ? "Kirim ke Kelas" : "Assign to Class" });
    await expect(title).toHaveValue("");
    await expect(due).toHaveValue("");
    await expect(submit).toBeDisabled();
    await title.fill(id ? "Latihan" : "Practice");
    await due.fill("2027-02-01");
    await submit.click();
    await expect(title).toBeDisabled();
    await expect(due).toBeDisabled();
    releaseAssignment();
    const success = page.getByText(id ? "Berhasil ditugaskan ke 2 siswa" : "Assigned to 2 students", { exact: false });
    await expect(success).toBeVisible();
    await due.fill("2027-02-02");
    await expect(success).toHaveCount(0);
    await submit.click();
    await expect(success).toBeVisible();
    await title.fill(id ? "Latihan baru" : "New practice");
    await expect(success).toHaveCount(0);
  });
}

for (const locale of ["en", "id"] as const) test(`CMS feedback displays a triage failure (${locale})`, async ({ page }) => {
  const id = locale === "id";
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: {
    id: "editor", role: "CONTENT_EDITOR", displayName: "Editor", preferredLocale: locale, timezone: "UTC",
  } } }));
  await page.route("**/api/v1/admin/cms/overview", (route) => route.fulfill({ json: {
    questions: [], templates: [], auditLogs: [], feedback: [{ id: "fb-1", questionCode: "q1", locale: "en", status: "OPEN", message: "Example" }],
  } }));
  await page.route("**/api/v1/admin/cms/feedback/fb-1", (route) => route.fulfill({ status: 500, json: { detail: "error" } }));
  await page.goto(`/${locale}/admin`);
  await page.getByRole("button", { name: id ? "Antrean Masukan" : "Feedback Queue" }).click();
  await page.getByRole("button", { name: id ? "Tandai Selesai" : "Mark Resolved" }).click();
  await expect(page.getByRole("alert").filter({ hasText: id ? "Masukan tidak dapat diperbarui" : "Could not update feedback" })).toBeVisible();
});

test("session network failure offers a retry without bypassing the role gate", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/v1/auth/me", (route) => {
    attempts++;
    if (attempts <= 2) return route.abort();
    return route.fulfill({ json: { user: { id: "teacher-1", role: "TEACHER", displayName: "Teacher", preferredLocale: "en", timezone: "UTC" } } });
  });
  await page.goto("/en/teacher");
  await expect(page.getByRole("alert").filter({ hasText: "Could not check your session" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("combobox").first()).toBeVisible();
  await expect(page).toHaveURL(/\/en\/teacher$/);
});

test("role gates wait for the session and redirect unauthorized users", async ({ page }) => {
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: {
    id: "student", role: "STUDENT", displayName: "Pilot", preferredLocale: "en", timezone: "UTC",
  } } }));
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/dashboard$/);
  await page.goto("/en/teacher");
  await expect(page).toHaveURL(/\/en\/dashboard$/);
});

test("authorized teacher can open the teacher portal", async ({ page }) => {
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: {
    id: "teacher-1", role: "TEACHER", displayName: "Teacher", preferredLocale: "en", timezone: "UTC",
  } } }));
  await page.goto("/en/teacher");
  await expect(page).toHaveURL(/\/en\/teacher$/);
  await expect(page.getByRole("combobox").first()).toBeVisible();
});

test("timer expiry preserves the unsaved score for retry", async ({ page }) => {
  const sessionId = "sess-timer";
  const zone = { gameId: "rule-switcher", zone: "FLEXIBILITY", title: "Rule Switcher", description: "", icon: "", accentColor: "cyan", entryCostAc: 1, unlockedToday: true, bestScore: 0 };
  let hubUsedSec = 1497;
  let hubRemainingSec = 3;
  let hubLocked = false;
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: {
    id: "student", role: "STUDENT", displayName: "Pilot", preferredLocale: "en", timezone: "UTC",
  } } }));
  await page.route("**/api/v1/brain-galaxy/hub**", (route) => route.fulfill({ json: {
    localDate: "2026-11-29", isOpen: true, windowNotice: "", accountType: "INDIVIDUAL", idleTimeoutSec: 120,
    dailyCapSec: 1500, usedSec: hubUsedSec, remainingSec: hubRemainingSec, isLockedByTimer: hubLocked, zones: [zone],
  } }));
  await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) => route.fulfill({ json: {
    zone,
    sessionId,
    sessionDate: "2026-11-29",
    seed: 0,
    idleTimeoutSec: 120,
    windowEndAt: "2026-11-29T13:00:00Z",
    heartbeat: {
      usedSec: 1497, remainingSec: 3, isLockedByTimer: false,
      sessionId, sessionDate: "2026-11-29", currentLocalDate: "2026-11-29",
      currentIsOpen: true, currentUsedSec: 1497, currentRemainingSec: 3, currentLockedByTimer: false,
    },
  } }));
  let heartbeats = 0;
  let releaseFirst!: () => void;
  const firstPending = new Promise<void>((resolve) => { releaseFirst = resolve; });
  await page.route("**/api/v1/brain-galaxy/heartbeat", async (route) => {
    heartbeats++;
    expect(route.request().postDataJSON()).toEqual({ gameId: "rule-switcher", elapsedSec: 0, sessionId, final: true });
    if (heartbeats === 1) { await firstPending; return route.abort(); }
    hubUsedSec = 1500;
    hubRemainingSec = 0;
    hubLocked = true;
    return route.fulfill({ json: {
      usedSec: 1500, remainingSec: 0, isLockedByTimer: true, sessionId, sessionDate: "2026-11-29",
      sessionClosed: true, closeReason: "TIMER_EXPIRED",
      currentLocalDate: "2026-11-29", currentIsOpen: true, currentUsedSec: 1500, currentRemainingSec: 0, currentLockedByTimer: true,
    } });
  });
  let submitted: unknown;
  await page.route("**/api/v1/brain-galaxy/games/rule-switcher/score", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { gameId: "rule-switcher", score: 15, bestScore: 15, isNewRecord: true, remainingSec: 0 } });
  });
  await page.goto("/en/brain-galaxy");
  await page.getByRole("button", { name: "Launch Mini-Game" }).click();
  await page.getByRole("button", { name: "YES (Match)" }).click();
  await expect(page.getByText("25-Minute Healthy Play Complete!")).toBeVisible();
  await page.getByRole("button", { name: "Back to Galaxy Island" }).click();
  await expect(page.getByText("Syncing your play time…")).toBeVisible();
  releaseFirst();
  await expect(page.getByRole("alert").filter({ hasText: "couldn't sync your play time" })).toBeVisible();
  expect(heartbeats).toBe(1);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => heartbeats).toBe(2);
  await expect(page.getByRole("alert").filter({ hasText: "couldn't sync your play time" })).toHaveCount(0);
  await expect(page.getByText("25-Minute Healthy Play Complete!")).toBeVisible();
  await expect(page.getByText(/Your score of 15 has not been saved/)).toBeVisible();
  await page.getByRole("button", { name: "Save High Score" }).click();
  await expect.poll(() => submitted).toEqual({
    sessionId,
    moves: [{ kind: "flex_answer", round: 0, accept: true }],
  });
});

for (const staleStatus of [200, 403]) {
  test(`late periodic heartbeat ${staleStatus} cannot change a new game`, async ({ page }) => {
    const zone = { gameId: "rule-switcher", zone: "FLEXIBILITY", title: "Rule Switcher", description: "", icon: "", accentColor: "cyan", entryCostAc: 1, unlockedToday: true, bestScore: 0 };
    await page.addInitScript(() => {
      const original = window.setInterval;
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => original(handler, timeout === 10000 ? 300 : timeout, ...args)) as typeof window.setInterval;
    });
    await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: { user: {
      id: "student", role: "STUDENT", displayName: "Pilot", preferredLocale: "en", timezone: "UTC",
    } } }));
    await page.route("**/api/v1/brain-galaxy/hub**", (route) => route.fulfill({ json: {
      localDate: "2026-11-29", isOpen: true, windowNotice: "", accountType: "INDIVIDUAL", dailyCapSec: 1500, usedSec: 0, remainingSec: 1500, isLockedByTimer: false, zones: [zone],
    } }));
    await page.route("**/api/v1/brain-galaxy/games/rule-switcher/enter**", (route) => route.fulfill({ json: {
      zone, heartbeat: { usedSec: 0, remainingSec: 1500, isLockedByTimer: false },
    } }));
    let release!: () => void;
    let observed = false;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/v1/brain-galaxy/heartbeat", async (route) => {
      if (!observed) {
        observed = true;
        await held;
        return staleStatus === 200
          ? route.fulfill({ json: { usedSec: 1500, remainingSec: 0, isLockedByTimer: true } })
          : route.fulfill({ status: 403, json: { detail: "brain galaxy is outside operating hours" } });
      }
      return route.fulfill({ json: { usedSec: 0, remainingSec: 1500, isLockedByTimer: false } });
    });
    await page.goto("/en/brain-galaxy");
    await page.getByRole("button", { name: "Launch Mini-Game" }).click();
    await expect.poll(() => observed).toBe(true);
    await page.getByRole("button", { name: "Back to Galaxy Island" }).click();
    await page.getByRole("button", { name: "Launch Mini-Game" }).click();
    await expect(page.getByRole("button", { name: "YES (Match)" })).toBeVisible();
    release();
    await page.waitForTimeout(500);
    await expect(page.getByRole("button", { name: "YES (Match)" })).toBeVisible();
    await expect(page.getByText("25-Minute Healthy Play Complete!")).toHaveCount(0);
    await expect(page.getByText("Brain Galaxy is closed now.", { exact: false })).toHaveCount(0);
  });
}
