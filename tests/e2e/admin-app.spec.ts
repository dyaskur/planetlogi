import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${contextLabel}: horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

async function mockAdminApi(
  page: Page,
  initialUser: {
    id: string;
    role: "ADMIN" | "CONTENT_EDITOR" | "SCHOOL_ADMIN" | "STUDENT";
    displayName: string;
    preferredLocale: "en" | "id";
  } | null
) {
  let currentUser = initialUser;
  let force401 = false;
  let pendingSchoolsGate: {
    onArrived: () => void;
    releasePromise: Promise<void>;
    release: () => void;
  } | null = null;

  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === "/api/v1/auth/me") {
      if (!currentUser || force401) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "unauthenticated" }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: { ...currentUser, grade: 0, timezone: "Asia/Jakarta" },
        }),
      });
    }

    if (path === "/api/v1/auth/refresh") {
      if (!currentUser || force401) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "unauthenticated" }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: { ...currentUser, grade: 0, timezone: "Asia/Jakarta" },
        }),
      });
    }

    if (path === "/api/v1/auth/login") {
      const body = req.postDataJSON() as { identifier?: string };
      currentUser =
        body.identifier === "editor"
          ? { id: "edt-1", role: "CONTENT_EDITOR", displayName: "Editor Bilingual", preferredLocale: "id" }
          : body.identifier === "student"
            ? { id: "stu-1", role: "STUDENT", displayName: "Raka", preferredLocale: "en" }
            : { id: "adm-1", role: "ADMIN", displayName: "Admin Utama", preferredLocale: "en" };
      force401 = false;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: { ...currentUser, grade: 0, timezone: "Asia/Jakarta" },
        }),
      });
    }

    if (path === "/api/v1/auth/logout") {
      currentUser = null;
      return route.fulfill({ status: 204, body: "" });
    }

    if (path === "/api/v1/admin/cms/overview") {
      if (force401) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "unauthenticated" }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ questions: [], templates: [], feedback: [], auditLogs: [] }),
      });
    }

    if (path === "/api/v1/admin/schools" && req.method() === "GET") {
      if (pendingSchoolsGate) {
        const gate = pendingSchoolsGate;
        pendingSchoolsGate = null;
        gate.onArrived();
        await gate.releasePromise;
      }
      if (!currentUser || force401) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "unauthenticated" }),
        });
      }
      const syntheticStaff = Array.from({ length: 12 }, (_, idx) => {
        const num = String(idx + 1).padStart(2, "0");
        return {
          userId: `usr-staff-${num}`,
          email: `staff${num}@galaksi.sch.id`,
          displayName: `Staf ${num}`,
          role: idx === 0 ? "SCHOOL_ADMIN" : "TEACHER",
          createdAt: "2026-12-01T00:00:00Z",
        };
      });
      const longSchoolName = "SDNBintangGalaksiNusantaraPendidikanNasionalIndonesiaTerpadu".repeat(2);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          schools: [
            {
              id: "sch-1",
              name: "SDN Bintang Galaksi 01",
              countryCode: "ID",
              timezone: "Asia/Jakarta",
              rolloverMonth: 7,
              rolloverDay: 1,
              licenseSeats: 150,
              classroomCount: 3,
              studentCount: 72,
              staffCount: syntheticStaff.length,
              staff: syntheticStaff,
              createdAt: "2026-12-01T00:00:00Z",
            },
            {
              id: "sch-long",
              name: longSchoolName,
              countryCode: "ID",
              timezone: "Asia/Jakarta",
              rolloverMonth: 7,
              rolloverDay: 1,
              licenseSeats: 200,
              classroomCount: 0,
              studentCount: 0,
              staffCount: syntheticStaff.length,
              staff: syntheticStaff,
              createdAt: "2026-12-02T00:00:00Z",
            },
          ],
        }),
      });
    }

    const memberMatch = path.match(/^\/api\/v1\/admin\/schools\/([^/]+)\/members$/);
    if (memberMatch && req.method() === "POST") {
      const schoolId = memberMatch[1]!;
      const body = req.postDataJSON() as { email?: string; displayName?: string };
      if (!body.displayName || body.displayName.trim().length < 2) {
        return route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({
            detail: "displayName must be between 2 and 100 characters for a new account",
          }),
        });
      }
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          schoolId,
          userId: `usr-new-${schoolId}`,
          email: body.email ?? "kepsek@galaksi.sch.id",
          displayName: body.displayName.trim(),
          role: "SCHOOL_ADMIN",
          createdNew: true,
          tempPassword: "pl-E2ETempPassword99",
          createdAt: "2026-12-29T00:00:00Z",
        }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    });
  });

  return {
    expireSession: () => {
      force401 = true;
    },
    gateNextSchoolsGet: () => {
      let onArrived!: () => void;
      const waitForArrival = new Promise<void>((resolve) => {
        onArrived = resolve;
      });
      let release!: () => void;
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      pendingSchoolsGate = { onArrived, releasePromise, release };
      return { waitForArrival, release };
    },
  };
}

test.describe("apps/admin bilingual responsive & security flows", () => {
  test("login screen renders cleanly in EN and ID across mobile, tablet, and desktop", async ({ page }) => {
    await mockAdminApi(page, null);

    for (const locale of ["en", "id"] as const) {
      await page.goto(`/${locale}`);
      await expect(page).toHaveURL(new RegExp(`/${locale}/login$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        locale === "en" ? "Staff Sign In" : "Masuk Staf Admin"
      );

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await assertNoHorizontalOverflow(page, `login-${locale}-${vp.name}`);
      }
    }
  });

  test("non-staff account sees localized Access Denied in EN and ID across all viewports and can sign out", async ({ page }) => {
    const longDeniedName = "KepalaSekolahNusantaraBintangGalaksiPendidikanDasar".repeat(2).slice(0, 100);
    expect(longDeniedName.length).toBe(100);
    await mockAdminApi(page, {
      id: "sch-adm-1",
      role: "SCHOOL_ADMIN",
      displayName: longDeniedName,
      preferredLocale: "id",
    });

    for (const locale of ["en", "id"] as const) {
      await page.goto(`/${locale}`);
      await expect(
        page.getByRole("heading", { name: locale === "en" ? "Access Denied" : "Akses Ditolak" })
      ).toBeVisible();
      await expect(page.getByText(longDeniedName)).toBeVisible();
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await assertNoHorizontalOverflow(page, `denied-${locale}-${vp.name}`);
      }
    }

    await page.getByRole("button", { name: "Keluar & Ganti Akun" }).click();
    await expect(page).toHaveURL(/\/id\/login$/);
  });

  test("CONTENT_EDITOR sees CMS without schools tab; ADMIN verifies EN/ID viewports and clears open temp password on gated 401", async ({ page, browserName }) => {
    const api = await mockAdminApi(page, {
      id: "edt-1",
      role: "CONTENT_EDITOR",
      displayName: "Editor Bilingual",
      preferredLocale: "en",
    });

    await page.goto("/en");
    await expect(page.getByText("Editor Bilingual")).toBeVisible();
    await expect(page.getByRole("button", { name: "Schools Onboarding" })).toHaveCount(0);

    // Switch to ADMIN via sign out -> login
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page).toHaveURL(/\/en\/login$/);
    await page.fill("#admin-identifier", "admin");
    await page.fill("#admin-password", "pw");
    await page.getByRole("button", { name: "Sign In to Admin" }).click();

    await expect(page.getByRole("button", { name: "Schools Onboarding" })).toBeVisible();
    for (const locale of ["en", "id"] as const) {
      await page.goto(`/${locale}`);
      const schoolsTabLabel = locale === "en" ? "Schools Onboarding" : "Onboarding Sekolah";
      await expect(page.getByRole("button", { name: schoolsTabLabel })).toBeVisible();
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await assertNoHorizontalOverflow(page, `cms-${locale}-${vp.name}`);
      }

      await page.getByRole("button", { name: schoolsTabLabel }).click();
      await expect(page.getByText("SDN Bintang Galaksi 01").first()).toBeVisible();
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await assertNoHorizontalOverflow(page, `schools-${locale}-${vp.name}`);
      }
    }

    const longSchoolName = "SDNBintangGalaksiNusantaraPendidikanNasionalIndonesiaTerpadu".repeat(2);
    const longDisplayName = "KepalaSekolahNusantara".repeat(4) + "BintangGalaksi";
    const trimmedLongDisplayName = longDisplayName.slice(0, 100);
    const longEmail =
      "kepala.sekolah.sdn.bintang.galaksi.nusantara.b2b.admin.012345678@unit-pendidikan-dasar-galaksi-nusantara-wilayah-barat-0123456.cabang-administrasi-sekolah-bintang-planetlogi-pusat-01234567.sistem-manajemen-portal-guru-dan-kepala-sekolah-terpadu-012345.id";
    expect(longEmail.length).toBe(254);

    // Select the 120-character unbroken school name and verify zero horizontal overflow on mobile.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: new RegExp(longSchoolName) }).click();
    await expect(page.getByRole("heading", { level: 3, name: new RegExp(longSchoolName) })).toBeVisible();
    await assertNoHorizontalOverflow(page, "schools-long-name-mobile");

    // Provision a staff member with API-valid long school name, display name, and 254-char email.
    await page.locator("input[type='email']").fill(longEmail);
    await page.getByLabel("Nama Tampilan").fill(trimmedLongDisplayName);
    await page.getByRole("button", { name: "Tambah Staf" }).click();
    await expect(page.getByRole("dialog")).toContainText("pl-E2ETempPassword99");
    await expect(page.getByRole("dialog")).toContainText(longEmail);

    for (const vp of [
      { name: "mobile-812", width: 375, height: 812 },
      { name: "mobile-667", width: 375, height: 667 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await assertNoHorizontalOverflow(page, `credential-modal-${vp.name}`);
      const mobileContained = await page.evaluate((email) => {
        const root = document.querySelector('[data-credential-print-root="true"]');
        const card = root?.firstElementChild;
        const emailDd = [...(root?.querySelectorAll("dd") ?? [])].find((el) =>
          el.textContent?.includes(email)
        );
        if (!card || !emailDd) return false;
        return emailDd.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1;
      }, longEmail);
      expect(mobileContained, `email clipped on ${vp.name}`).toBe(true);

      const doneBtn = page.getByRole("button", { name: "Selesai" });
      const box = await doneBtn.boundingBox();
      expect(box, `Done button missing on ${vp.name}`).not.toBeNull();
      expect(
        box!.y + box!.height,
        `Done button below viewport on ${vp.name} (${box!.y + box!.height} > ${vp.height})`
      ).toBeLessThanOrEqual(vp.height + 1);
    }

    // Verify print output isolates only the credential slip without unrelated staff rows.
    await page.emulateMedia({ media: "print" });
    const printText = await page.evaluate(() => document.body.innerText);
    expect(printText.split(longSchoolName).length - 1).toBe(1);
    expect(printText.split(longEmail).length - 1).toBe(1);
    expect(printText.split("pl-E2ETempPassword99").length - 1).toBe(1);
    for (let i = 1; i <= 12; i++) {
      const num = String(i).padStart(2, "0");
      expect(printText).not.toContain(`staff${num}@galaksi.sch.id`);
    }
    const printRootPosition = await page
      .locator('[data-credential-print-root="true"]')
      .evaluate((el) => getComputedStyle(el).position);
    expect(printRootPosition).toBe("static");
    const actionBarDisplay = await page
      .locator('[data-credential-print-root="true"] .print\\:hidden')
      .evaluate((el) => getComputedStyle(el).display);
    expect(actionBarDisplay).toBe("none");
    for (const label of ["Cetak Slip", "Salin Sandi", "Selesai"]) {
      expect(printText).not.toContain(label);
    }
    const printContained = await page.evaluate((email) => {
      const root = document.querySelector('[data-credential-print-root="true"]');
      const card = root?.firstElementChild;
      const emailDd = [...(root?.querySelectorAll("dd") ?? [])].find((el) =>
        el.textContent?.includes(email)
      );
      if (!card || !emailDd) return false;
      return emailDd.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1;
    }, longEmail);
    expect(printContained).toBe(true);
    if (browserName === "chromium") {
      const pdfBytes = await page.pdf();
      expect(pdfBytes.byteLength).toBeGreaterThan(0);
    }
    await page.emulateMedia({ media: "screen" });

    // Confirm mobile touch users can directly tap Done on 375x667.
    await page.getByRole("button", { name: "Selesai" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Re-open credential dialog against sch-1 and expire session on gated 401.
    await page.getByRole("button", { name: /SDN Bintang Galaksi 01/ }).click();
    const gated = api.gateNextSchoolsGet();
    await page.locator("input[type='email']").fill("kepsek@galaksi.sch.id");
    await page.getByLabel("Nama Tampilan").fill("Pak Budi");
    await page.getByRole("button", { name: "Tambah Staf" }).click();
    await expect(page.getByRole("dialog")).toContainText("pl-E2ETempPassword99");

    // Explicitly wait for the post-POST schools GET to arrive before expiring and releasing it.
    await gated.waitForArrival;
    api.expireSession();
    gated.release();
    await expect(page.getByRole("heading", { name: "Sesi Admin Berakhir" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("pl-E2ETempPassword99")).toHaveCount(0);
    await page.reload();
    await expect(page).toHaveURL(/\/id\/login$/);
  });

  test("signing out or switching accounts reaches other tabs and pages restored by Back", async ({ page, context }) => {
    let account: string | null = "adm-1";
    await context.route("**/api/v1/**", (route) => {
      const url = route.request().url();
      if (url.endsWith("/auth/logout")) account = null;
      if (url.endsWith("/auth/login")) account = route.request().postDataJSON().identifier;
      if (url.endsWith("/auth/logout")) return route.fulfill({ json: { ok: true } });
      if (!account) return route.fulfill({ status: 401, json: {} });
      const user = { id: account, role: "ADMIN", displayName: `Staff ${account}`, preferredLocale: "en", grade: 0, timezone: "Asia/Jakarta" };
      return route.fulfill({
        json: url.includes("/auth/") ? { user } : { questions: [], templates: [], feedback: [], auditLogs: [] },
      });
    });
    const signIn = async (tab: Page, id: string) => {
      await tab.locator("#admin-identifier").fill(id);
      await tab.locator("#admin-password").fill("not-a-real-password");
      await tab.locator("#admin-password").press("Enter");
    };
    const signOut = (tab: Page) => tab.getByRole("button", { name: "Sign Out", exact: true });
    const other = await context.newPage();
    // Playwright turns off restoring pages from memory. This tab misses the storage event, as a
    // page kept in memory does, and only learns that it is shown again.
    const kept = await context.newPage();
    await kept.addInitScript(() =>
      window.addEventListener("storage", (event) => event.stopImmediatePropagation(), true)
    );
    const showAgain = () =>
      kept.evaluate(() => {
        document.documentElement.dataset.kept = "yes";
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
    for (const tab of [page, other, kept]) {
      await tab.goto("/en");
      await expect(signOut(tab)).toBeVisible();
      // A request that is answered after the sign-out would lock the tab by itself.
      await tab.waitForLoadState("networkidle");
    }

    // Nothing changed, so the page stays as it was.
    await showAgain();
    await kept.waitForTimeout(300);
    await expect(kept.locator("html")).toHaveAttribute("data-kept", "yes");
    await expect(signOut(kept)).toBeVisible();

    // This tab's first session check is answered only after the sign-out, and before the tab has
    // loaded again. The old answer must not undo the sign-out for the other tabs.
    const slow = await context.newPage();
    let answer = () => {};
    let reload = () => {};
    let late = true;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await slow.route("**/api/v1/auth/me", async (route) => {
      if (!late) return route.fallback();
      await answered;
      await route.fulfill({ json: { user: { id: "adm-1", role: "ADMIN", displayName: "Late", preferredLocale: "en", grade: 0, timezone: "Asia/Jakarta" } } }).catch(() => {});
    });
    const checking = slow.waitForRequest("**/api/v1/auth/me");
    await slow.goto("/en");
    await checking;
    const reloading = slow.waitForRequest((request) => request.isNavigationRequest());
    await slow.route("**/en", async (route) => {
      await new Promise<void>((resolve) => (reload = resolve));
      await route.continue();
    });

    await signOut(page).click();
    await expect(page).toHaveURL(/\/en\/login$/);
    await reloading;
    answer();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => localStorage.getItem("planetlogi-admin:account"))).toMatch(/^ \d+$/);
    late = false;
    reload();
    await expect(slow).toHaveURL(/\/en\/login$/);
    await expect(other).toHaveURL(/\/en\/login$/);
    await expect(signOut(kept)).toBeVisible();
    // The server decides, even if a sign-in that was answered late has changed the record.
    await page.evaluate(() => localStorage.setItem("planetlogi-admin:account", `adm-1 ${Date.now()}`));
    await showAgain();
    await expect(kept).toHaveURL(/\/en\/login$/);
    await expect(kept.locator("#admin-identifier")).toBeVisible();

    // A session ends, and someone else signs in where the first person was.
    await signIn(page, "adm-1");
    await expect(signOut(page)).toBeVisible();
    await other.goto("/en");
    await expect(other.getByText("Staff adm-1").first()).toBeVisible();
    account = null;
    await page.reload();
    await signIn(page, "adm-2");
    await expect(page.getByText("Staff adm-2").first()).toBeVisible();
    await expect(other.getByText("Staff adm-2").first()).toBeVisible();
  });
});
