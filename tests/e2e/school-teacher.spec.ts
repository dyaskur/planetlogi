import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"] as const) {
  test(`grade-specific bulk assignments, delivered progress, CSV slips, and heatmap (${locale})`, async ({ page }) => {
    const id = locale === "id";
    const classes = [
      {
        id: "cls-3a",
        schoolId: "school-a",
        schoolName: "SDN Bintang Galaksi 01",
        name: "3-Alpha",
        grade: 3,
        teacherId: "teacher-a1",
        academicYear: 2026,
        rolloverMonth: 7,
        rolloverDay: 1,
        timezone: "Asia/Jakarta",
        currentCalendarAcademicYear: 2027,
        nextRolloverDate: "2027-07-01",
        rolloverEligible: true,
        students: [
          {
            studentId: "stu-1",
            username: "raka1234",
            tempPassword: "",
            displayName: "Raka Pratama",
            maskedName: "Raka P.",
            grade: 3,
            alumni: false,
            starPoints: 45,
            masteryPct: 80,
            accountProvisioned: true,
          },
        ],
      },
      {
        id: "cls-6b",
        schoolId: "school-a",
        schoolName: "SDN Bintang Galaksi 01",
        name: "6-Beta",
        grade: 6,
        teacherId: "teacher-a1",
        academicYear: 2026,
        rolloverMonth: 7,
        rolloverDay: 1,
        timezone: "Asia/Jakarta",
        currentCalendarAcademicYear: 2027,
        nextRolloverDate: "2027-07-01",
        rolloverEligible: true,
        students: [],
      },
    ];

    const postedAssignments: Array<{ classId: string; body: { skillCodes: string[]; title: string } }> = [];

    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "teacher-a1",
            role: "TEACHER",
            displayName: "Ibu Sari",
            preferredLocale: locale,
            timezone: "Asia/Jakarta",
          },
        },
      })
    );
    await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
    await page.route("**/api/v1/teacher/classes", (route) => route.fulfill({ json: { classes } }));
    await page.route("**/api/v1/teacher/classes/cls-3a/heatmap**", (route) =>
      route.fulfill({
        json: {
          cells: [
            {
              skillCode: "num-mul-6-7-8-9",
              skillName: id ? "Perkalian 6–9" : "Multiplication Tables (6–9)",
              avgMasteryPct: 50,
              weakCount: 1,
              strongCount: 0,
              attemptedCount: 1,
              studentCount: 1,
            },
            {
              skillCode: "geo-area-perimeter-rect",
              skillName: id ? "Luas & Keliling Persegi Panjang" : "Area & Perimeter of Rectangles",
              avgMasteryPct: 0,
              weakCount: 0,
              strongCount: 0,
              attemptedCount: 0,
              studentCount: 1,
            },
          ],
          assignments: [
            {
              id: "bulk-existing",
              classId: "cls-3a",
              title: "Warmup Set",
              skillCodes: ["num-mul-6-7-8-9"],
              questionCount: 10,
              dueDate: "2027-07-15",
              assignedCount: 2,
              completedCount: 1,
              createdAt: "2027-07-01T08:00:00Z",
            },
          ],
        },
      })
    );
    await page.route("**/api/v1/teacher/classes/cls-6b/heatmap**", (route) =>
      route.fulfill({
        json: {
          cells: [
            {
              skillCode: "alg-linear-eq",
              skillName: id ? "Aljabar Linear Dasar" : "Simple Linear Algebra",
              avgMasteryPct: 0,
              weakCount: 0,
              strongCount: 0,
              attemptedCount: 0,
              studentCount: 0,
            },
            {
              skillCode: "rate-speed-dst",
              skillName: id ? "Kecepatan, Jarak & Waktu" : "Speed, Distance & Time",
              avgMasteryPct: 0,
              weakCount: 0,
              strongCount: 0,
              attemptedCount: 0,
              studentCount: 0,
            },
          ],
          assignments: [],
        },
      })
    );
    await page.route("**/api/v1/teacher/classes/cls-3a/students/stu-1/reissue-credentials", (route) => {
      return route.fulfill({
        json: {
          studentId: "stu-1",
          username: "raka1234",
          tempPassword: "star-fresh9",
          displayName: "Raka Pratama",
          maskedName: "Raka P.",
          grade: 3,
          alumni: false,
          accountProvisioned: true,
          credentialVersion: 2,
          credentialRotatedAt: "2027-07-01T08:00:00Z",
        },
      });
    });
    await page.route("**/api/v1/teacher/classes/cls-3a/import-csv", (route) => {
      const pilot = {
        studentId: "stu-new-1",
        username: "alya4821",
        tempPassword: "star-abc234",
        displayName: "Alya Putri",
        maskedName: "Alya P.",
        grade: 3,
        alumni: false,
        starPoints: 0,
        masteryPct: 0,
        accountProvisioned: true,
      };
      classes[0].students.push({ ...pilot, tempPassword: "" });
      return route.fulfill({
        json: {
          classId: "cls-3a",
          totalRows: 2,
          importedCount: 1,
          skippedCount: 1,
          createdPilots: [pilot],
          issues: [{ row: 3, reason: "preferred locale must be en or id" }],
        },
      });
    });
    await page.route("**/api/v1/teacher/classes/*/assignments", (route) => {
      const url = route.request().url();
      const classId = url.includes("cls-6b") ? "cls-6b" : "cls-3a";
      const body = route.request().postDataJSON() as { skillCodes: string[]; title: string };
      postedAssignments.push({ classId, body });
      return route.fulfill({
        json: {
          id: `bulk-${postedAssignments.length}`,
          classId,
          title: body.title,
          skillCodes: body.skillCodes,
          questionCount: 10,
          dueDate: "2027-07-20",
          assignedCount: classId === "cls-3a" ? 2 : 0,
          completedCount: 0,
          createdAt: "2027-07-02T08:00:00Z",
        },
      });
    });

    await page.goto(`/${locale}/teacher`);
    await expect(page.getByText("SDN Bintang Galaksi 01", { exact: false })).toBeVisible();
    await expect(page.getByText(id ? "Akun aktif" : "Login active")).toBeVisible();
    const rosterHeaders = (await page.locator("thead th").allTextContents()).map((h) => h.trim());
    expect(rosterHeaders).toEqual([
      id ? "Siswa" : "Student",
      "Username",
      "Star Points",
      id ? "Penguasaan" : "Mastery",
      id ? "Kredensial" : "Credentials",
    ]);
    for (const header of rosterHeaders) {
      expect(header).not.toContain("credentialsCol");
      expect(header).not.toContain("portals:");
      expect(header).not.toContain("teacher-admin:");
    }

    // Import CSV and verify localized locale validation issue + one-time slip password vs hidden existing password.
    await page.getByRole("button", { name: id ? "Impor Siswa" : "Import Students" }).click();
    await expect(page.getByText(id ? "Bahasa pilihan harus en atau id." : "Preferred locale must be en or id.")).toBeVisible();
    await page.getByRole("button", { name: id ? "Slip Login Cetak" : "Printable Login Slips" }).click();
    await expect(page.getByText("star-abc234")).toBeVisible();
    await expect(
      page.getByText(id ? "Tersimpan aman (disembunyikan setelah pembuatan)" : "Stored securely (hidden after creation)", { exact: false })
    ).toBeVisible();

    // Lost-slip recovery regenerates a one-time password for the existing student identity.
    await page.getByRole("button", { name: id ? "Daftar Siswa & Impor CSV" : "Roster & CSV Import" }).click();
    await page
      .getByRole("button", {
        name: id
          ? "Terbitkan ulang sandi sementara untuk Raka Pratama"
          : "Reissue temporary password for Raka Pratama",
      })
      .click();
    await expect(
      page.getByRole("status").filter({
        hasText: id ? "Sandi sementara baru diterbitkan" : "New temporary password issued",
      })
    ).toBeVisible();
    await expect(page.getByText("star-fresh9")).toBeVisible();

    // Heatmap renders honest zero-attempt badge and >40% focus highlight.
    await page.getByRole("button", { name: id ? "Peta Penguasaan Kelas" : "Proficiency Heatmap" }).click();
    await expect(page.getByText(id ? "Belum ada latihan siswa" : "No practice attempts yet")).toBeVisible();
    await expect(page.getByText(id ? "Topik fokus (>40% butuh bimbingan)" : "Focus topic (>40% need support)")).toBeVisible();

    // Grade 3 bulk assignment uses real Grade 3 skills and shows delivered completion progress.
    await page.getByRole("button", { name: id ? "Tugas Massal Kelas" : "Bulk Assignments" }).click();
    await expect(page.getByText("1 / 2 " + (id ? "selesai" : "completed"))).toBeVisible();
    await page.getByLabel(id ? "Judul Tugas" : "Assignment Title").fill("G3 Revision");
    await page.getByLabel(id ? "Batas Waktu" : "Due Date").fill("2027-07-20");
    await page.getByRole("button", { name: id ? "Kirim ke Kelas" : "Assign to Class" }).click();
    await expect.poll(() => postedAssignments.length).toBe(1);
    expect(postedAssignments[0].body.skillCodes).toEqual(["num-mul-6-7-8-9", "geo-area-perimeter-rect"]);
    expect(postedAssignments[0].body.skillCodes).not.toContain("g3_fractions");

    // Switch to Grade 6 classroom and verify exact Grade 6 skills are sent.
    await page.getByRole("combobox").first().selectOption("cls-6b");
    await page.getByLabel(id ? "Judul Tugas" : "Assignment Title").fill("G6 Algebra");
    await page.getByLabel(id ? "Batas Waktu" : "Due Date").fill("2027-07-20");
    await page.getByRole("button", { name: id ? "Kirim ke Kelas" : "Assign to Class" }).click();
    await expect.poll(() => postedAssignments.length).toBe(2);
    expect(postedAssignments[1].classId).toBe("cls-6b");
    expect(postedAssignments[1].body.skillCodes).toEqual(["alg-linear-eq", "rate-speed-dst"]);
  });

  test(`admin rollover sends schoolId and handles 409 not-due and idempotent retries (${locale})`, async ({ page }) => {
    const id = locale === "id";
    let rolloverCalls = 0;
    const payloads: unknown[] = [];

    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "admin-1",
            role: id ? "SCHOOL_ADMIN" : "ADMIN",
            displayName: "Admin",
            preferredLocale: locale,
            timezone: "Asia/Jakarta",
          },
        },
      })
    );
    await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
    await page.route("**/api/v1/teacher/classes", (route) =>
      route.fulfill({
        json: {
          classes: [
            {
              id: "cls-3a",
              schoolId: "school-alpha",
              schoolName: "School Alpha",
              name: "3-Alpha",
              grade: rolloverCalls >= 2 ? 4 : 3,
              teacherId: "teacher-a1",
              academicYear: 2026,
              rolloverMonth: 7,
              rolloverDay: 1,
              timezone: "Asia/Jakarta",
              currentCalendarAcademicYear: 2027,
              nextRolloverDate: "2027-07-01",
              rolloverEligible: true,
              students: [],
            },
          ],
        },
      })
    );
    await page.route("**/api/v1/teacher/classes/cls-3a/heatmap**", (route) =>
      route.fulfill({ json: { cells: [], assignments: [] } })
    );
    await page.route("**/api/v1/teacher/rollover", (route) => {
      rolloverCalls++;
      payloads.push(route.request().postDataJSON());
      if (rolloverCalls === 1) {
        return route.fulfill({ status: 409, json: { detail: "not due" } });
      }
      if (rolloverCalls === 2) {
        return route.fulfill({
          json: {
            schoolId: "school-alpha",
            schoolName: "School Alpha",
            targetYear: 2027,
            rolloverDate: "2027-07-01",
            alreadyRan: false,
            classesUpdated: 1,
            promotedCount: 3,
            alumniCount: 1,
          },
        });
      }
      return route.fulfill({
        json: {
          schoolId: "school-alpha",
          schoolName: "School Alpha",
          targetYear: 2027,
          rolloverDate: "2027-07-01",
          alreadyRan: true,
          classesUpdated: 1,
          promotedCount: 3,
          alumniCount: 1,
        },
      });
    });

    await page.goto(`/${locale}/teacher`);
    await expect(page.getByText(id ? "01/07 (Asia/Jakarta)" : "07/01 (Asia/Jakarta)")).toBeVisible();
    await page.getByRole("button", { name: id ? "Tugas Massal Kelas" : "Bulk Assignments" }).click();
    await page.getByRole("checkbox", { name: /num-mul-6-7-8-9/ }).uncheck();
    const rolloverBtn = page.getByRole("button", { name: /School Alpha/ });
    await rolloverBtn.click();
    await expect(
      page.getByRole("alert").filter({ hasText: id ? "belum jatuh tempo" : "not due yet" })
    ).toBeVisible();

    await rolloverBtn.click();
    await expect(page.getByRole("status").filter({ hasText: "2027" })).toBeVisible();

    await expect(page.getByRole("checkbox", { name: /num-factors-multiples/ })).toBeChecked();
    await rolloverBtn.click();
    await expect(
      page.getByRole("status").filter({ hasText: id ? "sudah dijalankan" : "already ran" })
    ).toBeVisible();
    expect(payloads[0]).toEqual({ schoolId: "school-alpha", academicYear: 2027 });
  });
}

test("cross-school 403 class load renders an alert safely", async ({ page }) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "teacher-a1",
          role: "TEACHER",
          displayName: "Teacher",
          preferredLocale: "en",
          timezone: "Asia/Jakarta",
        },
      },
    })
  );
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/teacher/classes", (route) =>
    route.fulfill({ status: 403, json: { detail: "not authorized for this school" } })
  );

  await page.goto("/en/teacher");
  await expect(page.getByRole("alert").filter({ hasText: "Could not load class data" })).toBeVisible();
});
