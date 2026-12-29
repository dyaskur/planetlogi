import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const LIVE_API = process.env.E2E_LIVE_API === "1";
const TTS_CONFIGURED = process.env.E2E_TTS_CONFIGURED === "1";
const TTS_SAMPLE_HASH = "a".repeat(64);
const TTS_SAMPLE_MP3 = readFileSync(resolve(__dirname, "fixtures/tts-sample.mp3"));

async function expectPlayableAudio(audioLocator: ReturnType<import("@playwright/test").Page["locator"]>) {
  await expect(audioLocator).toBeVisible();
  const result = await audioLocator.evaluate(async (node) => {
    const audio = node as HTMLAudioElement;
    audio.muted = true;
    audio.preload = "auto";
    if (audio.readyState < 2) {
      await new Promise<void>((resolveReady, rejectReady) => {
        const timer = window.setTimeout(
          () => rejectReady(new Error(`Timed out waiting for audio load (readyState=${audio.readyState})`)),
          10_000
        );
        const onReady = () => {
          window.clearTimeout(timer);
          resolveReady();
        };
        const onErr = () => {
          window.clearTimeout(timer);
          rejectReady(new Error(`Audio error code=${audio.error?.code ?? "unknown"}`));
        };
        audio.addEventListener("loadeddata", onReady, { once: true });
        audio.addEventListener("canplay", onReady, { once: true });
        audio.addEventListener("error", onErr, { once: true });
        audio.load();
      });
    }
    await audio.play();
    return {
      src: audio.currentSrc || audio.getAttribute("src") || "",
      readyState: audio.readyState,
      duration: audio.duration,
      errorCode: audio.error?.code ?? null,
    };
  });
  expect(result.errorCode).toBeNull();
  expect(result.readyState).toBeGreaterThanOrEqual(2);
  expect(Number.isFinite(result.duration) && result.duration > 0).toBe(true);
  expect(result.src).toMatch(/\/api\/v1\/tts\/audio\/[0-9a-f]{64}\.mp3$/);
}

interface MockCheck {
  code: string;
  severity: "ERROR" | "WARNING";
  passed: boolean;
  message: string;
}

interface MockQuestion {
  id: string;
  code: string;
  grade: number;
  skillCode: string;
  difficulty: number;
  status: "DRAFT" | "REVIEW" | "PUBLISHED";
  stemEn: string;
  stemId: string;
  hintEn: string;
  hintId: string;
  correctAnswer: string;
  solutionStepEn: string;
  solutionStepId: string;
  authorId: string;
  authorRole: string;
  contentHash: string;
  publishedBy?: string;
  review?: {
    decision: "PENDING" | "APPROVED" | "CHANGES_REQUESTED";
    checklist: {
      mathCorrectnessVerified: boolean;
      bilingualAccuracyVerified: boolean;
      gradeAppropriatenessVerified: boolean;
      solutionPedagogyVerified: boolean;
    };
    reviewerId?: string;
    reviewedContentHash?: string;
    notes?: string;
    selfApproved?: boolean;
    invalidatedByEdit?: boolean;
  };
  validation: {
    scopeDisclaimer: string;
    structuralValid: boolean;
    contentHash: string;
    checks: MockCheck[];
    errorCount: number;
    warningCount: number;
    evaluatedAt: string;
  };
}

function buildValidation(q: {
  stemEn: string;
  stemId: string;
  hintEn: string;
  hintId: string;
  correctAnswer: string;
  solutionStepEn: string;
  solutionStepId: string;
}) {
  const checks: MockCheck[] = [
    {
      code: "bilingual_stems_present",
      severity: "ERROR",
      passed: Boolean(q.stemEn.trim() && q.stemId.trim()),
      message: "Stems checked",
    },
    {
      code: "bilingual_hints_present",
      severity: "ERROR",
      passed: Boolean(q.hintEn.trim() && q.hintId.trim()),
      message: "Hints checked",
    },
    {
      code: "bilingual_solutions_present",
      severity: "ERROR",
      passed: Boolean(q.solutionStepEn.trim() && q.solutionStepId.trim()),
      message: "Solutions checked",
    },
    {
      code: "answer_syntax",
      severity: "ERROR",
      passed: /^-?\d+(?:[.,/]\d+)?$/.test(q.correctAnswer.trim()),
      message: "Syntax check only; does not verify mathematical correctness.",
    },
  ];
  const errorCount = checks.filter((c) => !c.passed && c.severity === "ERROR").length;
  const hash = `hash-${q.stemEn.trim()}-${q.stemId.trim()}-${q.correctAnswer.trim()}`;
  return {
    scopeDisclaimer:
      "Automated checks validate structural completeness, answer syntax, and bilingual parity signals only. They do not verify mathematical correctness or translation accuracy; human editorial sign-off is required before publishing.",
    structuralValid: errorCount === 0,
    contentHash: hash,
    checks,
    errorCount,
    warningCount: 0,
    evaluatedAt: new Date().toISOString(),
  };
}

for (const locale of ["en", "id"] as const) {
  const id = locale === "id";

  test(`CMS RBAC rejects unauthorized roles (${locale})`, async ({ page }) => {
    for (const role of ["STUDENT", "TEACHER"] as const) {
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({
          json: {
            user: {
              id: `user-${role.toLowerCase()}`,
              role,
              displayName: role,
              preferredLocale: locale,
              timezone: "Asia/Jakarta",
            },
          },
        })
      );
      await page.goto(`/${locale}`);
      await expect(
        page.getByRole("heading", { name: id ? "Akses Ditolak" : "Access Denied" })
      ).toBeVisible();
      await page.unroute("**/api/v1/auth/me");
    }
  });

  test(`CMS feedback displays a triage failure (${locale})`, async ({ page }) => {
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "editor",
            role: "CONTENT_EDITOR",
            displayName: "Editor",
            preferredLocale: locale,
            timezone: "UTC",
          },
        },
      })
    );
    await page.route("**/api/v1/admin/cms/overview", (route) =>
      route.fulfill({
        json: {
          questions: [],
          templates: [],
          auditLogs: [],
          feedback: [{ id: "fb-1", questionCode: "q1", locale: "en", status: "OPEN", message: "Example" }],
        },
      })
    );
    await page.route("**/api/v1/admin/help/tickets*", (route) =>
      route.fulfill({
        json: {
          tickets: [
            {
              id: "fb-1",
              questionCode: "q1",
              locale: "en",
              status: "OPEN",
              message: "Example",
              messages: [],
            },
          ],
        },
      })
    );
    await page.route("**/api/v1/admin/cms/feedback/fb-1", (route) =>
      route.fulfill({ status: 500, json: { detail: "error" } })
    );
    await page.goto(`/${locale}`);
    await page.getByRole("button", { name: id ? "Antrean Masukan" : "Feedback Queue" }).click();
    await page.getByRole("button", { name: id ? "Tandai Selesai" : "Mark Resolved" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: id ? "Masukan tidak dapat diperbarui" : "Could not update feedback" })
    ).toBeVisible();
  });

  test(`CMS editorial workflow, separation of duties, feedback, audit persistence across reload (${locale})`, async ({
    page,
  }) => {
    page.on("dialog", (d) => void d.accept());

    let currentUser = {
      id: "editor-1",
      role: "CONTENT_EDITOR",
      displayName: "Author Editor",
      preferredLocale: locale,
      timezone: "Asia/Jakarta",
    };

    const questions: MockQuestion[] = [];
    const feedback: Array<{
      id: string;
      questionCode: string;
      locale: string;
      message: string;
      status: "OPEN" | "IN_REVIEW" | "RESOLVED";
      resolutionNote?: string;
    }> = [];
    const auditLogs: Array<{
      id: string;
      actorId: string;
      actorRole: string;
      action: string;
      targetType: string;
      targetId: string;
      summary: string;
      recordedAt: string;
    }> = [];

    let seq = 1;
    const log = (action: string, targetType: string, targetId: string, summary: string) => {
      auditLogs.unshift({
        id: `aud-${seq++}`,
        actorId: currentUser.id,
        actorRole: currentUser.role,
        action,
        targetType,
        targetId,
        summary,
        recordedAt: new Date().toISOString(),
      });
    };

    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({ json: { user: currentUser } })
    );
    await page.route("**/api/v1/admin/cms/overview", (route) =>
      route.fulfill({ json: { questions, templates: [], feedback, auditLogs } })
    );
    await page.route("**/api/v1/admin/help/tickets*", (route) =>
      route.fulfill({
        json: {
          tickets: feedback.map((item) => ({ ...item, messages: [] })),
        },
      })
    );
    await page.route("**/api/v1/admin/cms/questions", (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const val = buildValidation({
        stemEn: String(body.stemEn ?? ""),
        stemId: String(body.stemId ?? ""),
        hintEn: String(body.hintEn ?? ""),
        hintId: String(body.hintId ?? ""),
        correctAnswer: String(body.correctAnswer ?? ""),
        solutionStepEn: String(body.solutionStepEn ?? ""),
        solutionStepId: String(body.solutionStepId ?? ""),
      });
      const existingIdx = questions.findIndex((q) => q.id === body.id);
      const saved: MockQuestion = {
        id: existingIdx >= 0 ? questions[existingIdx]!.id : `cms-q-${questions.length + 10}`,
        code: String(body.code || `g3_auto_${questions.length + 1}`),
        grade: Number(body.grade ?? 3),
        skillCode: String(body.skillCode ?? "g3_fractions_add"),
        difficulty: Number(body.difficulty ?? 2),
        status: "DRAFT",
        stemEn: String(body.stemEn ?? ""),
        stemId: String(body.stemId ?? ""),
        hintEn: String(body.hintEn ?? ""),
        hintId: String(body.hintId ?? ""),
        correctAnswer: String(body.correctAnswer ?? ""),
        solutionStepEn: String(body.solutionStepEn ?? ""),
        solutionStepId: String(body.solutionStepId ?? ""),
        authorId: currentUser.id,
        authorRole: currentUser.role,
        contentHash: val.contentHash,
        validation: val,
      };
      if (existingIdx >= 0) {
        questions[existingIdx] = saved;
      } else {
        questions.unshift(saved);
      }
      log("SAVE_QUESTION", "QUESTION", saved.id, `Saved ${saved.code}`);
      return route.fulfill({ json: saved });
    });
    await page.route("**/api/v1/admin/cms/questions/*/submit-review", (route) => {
      const qid = route.request().url().split("/questions/")[1]!.split("/")[0]!;
      const q = questions.find((item) => item.id === qid)!;
      if (!q.validation.structuralValid) {
        return route.fulfill({ status: 400, json: { detail: "structural validation failed" } });
      }
      q.status = "REVIEW";
      q.review = {
        decision: "PENDING",
        checklist: {
          mathCorrectnessVerified: false,
          bilingualAccuracyVerified: false,
          gradeAppropriatenessVerified: false,
          solutionPedagogyVerified: false,
        },
      };
      log("SUBMIT_FOR_REVIEW", "QUESTION", q.id, `Submitted ${q.code}`);
      return route.fulfill({ json: q });
    });
    let staleReview = true;
    await page.route("**/api/v1/admin/cms/questions/*/review", (route) => {
      const qid = route.request().url().split("/questions/")[1]!.split("/")[0]!;
      const q = questions.find((item) => item.id === qid)!;
      const body = route.request().postDataJSON() as {
        expectedContentHash: string;
        decision: "APPROVED" | "CHANGES_REQUESTED";
        checklist: NonNullable<MockQuestion["review"]>["checklist"];
        notes?: string;
      };
      expect(body.expectedContentHash).toBe(q.contentHash);
      if (staleReview) {
        staleReview = false;
        q.stemEn += " Check your units.";
        q.contentHash += "-updated";
        return route.fulfill({ status: 409, json: { detail: "question content changed since it was opened for review" } });
      }
      if (body.decision === "APPROVED" && q.authorId === currentUser.id && currentUser.role !== "ADMIN") {
        return route.fulfill({ status: 403, json: { detail: "self approval forbidden" } });
      }
      q.review = {
        decision: body.decision,
        checklist: body.checklist,
        reviewerId: currentUser.id,
        reviewedContentHash: q.contentHash,
        notes: body.notes,
      };
      if (body.decision === "CHANGES_REQUESTED") {
        q.status = "DRAFT";
      }
      log(
        body.decision === "APPROVED" ? "REVIEW_APPROVED" : "REVIEW_CHANGES_REQUESTED",
        "QUESTION",
        q.id,
        `Reviewed ${q.code}: ${body.decision}`
      );
      return route.fulfill({ json: q });
    });
    await page.route("**/api/v1/admin/cms/questions/*/publish", (route) => {
      const qid = route.request().url().split("/questions/")[1]!.split("/")[0]!;
      const q = questions.find((item) => item.id === qid)!;
      q.status = "PUBLISHED";
      q.publishedBy = currentUser.id;
      log("PUBLISH_QUESTION", "QUESTION", q.id, `Published ${q.code}`);
      return route.fulfill({ json: q });
    });
    await page.route("**/api/v1/admin/cms/feedback", (route) => {
      const body = route.request().postDataJSON() as {
        questionCode: string;
        locale: string;
        message: string;
      };
      const ticket = {
        id: `fb-${feedback.length + 1}`,
        questionCode: body.questionCode,
        locale: body.locale,
        message: body.message,
        status: "OPEN" as const,
      };
      feedback.unshift(ticket);
      log("CREATE_FEEDBACK", "FEEDBACK", ticket.id, `Created feedback for ${ticket.questionCode}`);
      return route.fulfill({ json: ticket });
    });
    await page.route("**/api/v1/admin/cms/feedback/*", (route) => {
      const fid = route.request().url().split("/feedback/")[1]!;
      const body = route.request().postDataJSON() as {
        status: "OPEN" | "IN_REVIEW" | "RESOLVED";
        resolutionNote?: string;
      };
      const ticket = feedback.find((f) => f.id === fid)!;
      ticket.status = body.status;
      if (body.resolutionNote) ticket.resolutionNote = body.resolutionNote;
      log("TRIAGE_FEEDBACK", "FEEDBACK", ticket.id, `Marked ${ticket.id} as ${ticket.status}`);
      return route.fulfill({ json: ticket });
    });

    await page.goto(`/${locale}`);
    // Honest structural-only disclaimer is clearly shown.
    await expect(
      page.getByText(
        id ? /Tidak memverifikasi kebenaran matematika/i : /Does not verify mathematical correctness/i
      )
    ).toBeVisible();

    const code = `g4_e2e_cms_${locale}`;
    const codeInput = page.getByLabel(id ? "Kode Soal (opsional)" : "Question Code (optional)");
    const stemIdInput = page.getByLabel("Teks Soal (Bahasa Indonesia)");
    const saveBtn = page.getByRole("button", { name: id ? "Simpan Draf" : "Save Draft" });
    const submitBtn = page.getByRole("button", {
      name: id ? "Ajukan Tinjauan" : "Submit for Review",
    });

    // Save incomplete draft -> blocked from submit-review.
    await codeInput.fill(code);
    await stemIdInput.fill("");
    await saveBtn.click();
    await expect(
      page.getByText(id ? /Perbaiki semua galat struktural/i : /Fix all structural errors/i)
    ).toBeVisible();
    await expect(submitBtn).toBeDisabled();
    await expect(page.getByText(id ? "Masukkan soal dalam bahasa Inggris dan Indonesia." : "Enter the question in English and Indonesian.")).toBeVisible();

    // Complete Indonesian stem -> passes structural checks -> submit for review.
    await stemIdInput.fill("Kapten Raka mengumpulkan 2/5 kg kristal bulan lalu tambah 1/5 kg lagi.");
    await saveBtn.click();
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();
    await expect(
      page.getByText(id ? "TINJAUAN — Menunggu" : "REVIEW — Pending")
    ).toBeVisible();

    // Same-author CONTENT_EDITOR is blocked from self-approving.
    await expect(
      page.getByText(id ? /Pemisahan tugas:/i : /Separation of duties:/i)
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: id ? "Setujui Tinjauan" : "Approve Review" })
    ).toBeDisabled();

    // Switch to independent ADMIN reviewer, reload, open persisted question, approve, publish.
    currentUser = {
      id: "admin-2",
      role: "ADMIN",
      displayName: "Independent Admin",
      preferredLocale: locale,
      timezone: "Asia/Jakarta",
    };
    await page.reload();
    await expect(page.getByText(`${code} (G3)`)).toBeVisible();
    await page.getByRole("button", { name: id ? "Buka" : "Open" }).first().click();

    const checkboxes = page.locator('input[type="checkbox"]');
    for (let i = 0; i < 4; i++) {
      await checkboxes.nth(i).check();
    }
    await page
      .getByLabel(id ? "Catatan Tinjauan" : "Review Notes")
      .fill(id ? "Matematika dan terjemahan diverifikasi." : "Math and translation verified.");
    await page.getByRole("button", { name: id ? "Setujui Tinjauan" : "Approve Review" }).click();
    await expect(page.getByText(id ? /Soal telah berubah/ : /The question changed/)).toBeVisible();
    await expect(checkboxes.first()).not.toBeChecked();
    await page.getByRole("button", { name: id ? "Buka" : "Open" }).first().click();
    await expect(page.getByText(/Check your units/).first()).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await checkboxes.nth(i).check();
    }
    await page.getByRole("button", { name: id ? "Setujui Tinjauan" : "Approve Review" }).click();
    await expect(
      page.getByText(id ? "TINJAUAN — Disetujui" : "REVIEW — Approved")
    ).toBeVisible();

    await page
      .getByRole("button", { name: id ? "Terbitkan Soal Tertinjau" : "Publish Reviewed Question" })
      .click();
    await expect(page.getByText(id ? "TERBIT" : "PUBLISHED").first()).toBeVisible();

    // Feedback create + resolve.
    await page.getByRole("button", { name: id ? "Antrean Masukan" : "Feedback Queue" }).click();
    await page.getByLabel(id ? "Kode Soal" : "Question Code").fill(code);
    await page.getByLabel(id ? "Pesan" : "Message").fill(id ? "Cek satuan kg." : "Check kg unit.");
    await page.getByRole("button", { name: id ? "Tambah Tiket" : "Add Ticket" }).click();
    await expect(page.getByText(id ? "Cek satuan kg." : "Check kg unit.")).toBeVisible();
    await page.getByRole("button", { name: id ? "Tandai Selesai" : "Mark Resolved" }).click();
    await expect(
      page.getByText(new RegExp(`${code}.*${id ? "Selesai" : "Resolved"}`))
    ).toBeVisible();

    // Reload and confirm published question + audit logs survive.
    await page.reload();
    await expect(page.getByText(`${code} (G3)`)).toBeVisible();
    await page.getByRole("button", { name: id ? "Log Audit" : "Audit Logs" }).click();
    for (const action of [
      "SAVE_QUESTION",
      "SUBMIT_FOR_REVIEW",
      "REVIEW_APPROVED",
      "PUBLISH_QUESTION",
      "CREATE_FEEDBACK",
      "TRIAGE_FEEDBACK",
    ]) {
      await expect(page.getByRole("cell", { name: action }).first()).toBeVisible();
    }
  });

  test(`TTS status tab honestly discloses unconfigured provider, CDN, and memory cache (${locale})`, async ({
    page,
  }) => {
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "admin-1",
            role: "ADMIN",
            displayName: "Admin",
            preferredLocale: locale,
            timezone: "Asia/Jakarta",
          },
        },
      })
    );
    await page.route("**/api/v1/admin/cms/overview", (route) =>
      route.fulfill({ json: { questions: [], templates: [], feedback: [], auditLogs: [] } })
    );
    await page.route("**/api/v1/tts/metrics", (route) =>
      route.fulfill({
        json: {
          totalRequests: 1,
          cacheHits: 0,
          hitRatePct: 0,
          cachedObjects: 1,
          maxCachedObjects: 1024,
          cacheScope: "PROCESS_MEMORY_VERBALIZATION_ONLY",
          durableStorage: false,
          status: "FALLBACK_ONLY",
          providerConfigured: false,
          cdnUploadConfigured: false,
          audioAvailable: false,
          fallbackMode: "WEB_SPEECH_API",
          notice: "Not configured",
        },
      })
    );
    await page.route("**/api/v1/tts/synthesize", (route) =>
      route.fulfill({
        json: {
          hash: "abc123def456",
          locale,
          voiceId: `planetlogi-child-${locale}-v1`,
          verbalized:
            locale === "id" ? "3 per 4 ditambah 1 per 4 sama dengan 1" : "three quarters plus one quarter equals 1",
          audioUrl: "",
          audioAvailable: false,
          status: "FALLBACK_ONLY",
          providerConfigured: false,
          cdnUploadConfigured: false,
          storageScope: "PROCESS_MEMORY_VERBALIZATION_ONLY",
          cacheHit: false,
          cacheControl: "no-store",
          fallbackMode: "WEB_SPEECH_API",
        },
      })
    );

    await page.goto(`/${locale}`);
    await page
      .getByRole("button", { name: id ? "Status & Pratinjau TTS" : "TTS Status & Preview" })
      .click();
    await expect(
      page.getByText(id ? "Belum dikonfigurasi" : "Not configured").first()
    ).toBeVisible();
    await expect(
      page.getByText(id ? "Fallback Web Speech API Browser" : "Browser Web Speech API Fallback")
    ).toBeVisible();
    await expect(
      page.getByText(
        id ? /Hanya cache verbalisasi di memori proses/i : /Process-memory verbalization cache only/i
      )
    ).toBeVisible();

    await page
      .getByRole("button", { name: id ? "Jalankan Pratinjau Verbalisasi" : "Run Verbalization Preview" })
      .click();
    await expect(
      page.getByText(id ? /3 per 4 ditambah 1 per 4/i : /three quarters plus one quarter/i)
    ).toBeVisible();
    await expect(
      page.getByText(
        id
          ? /Tidak ada \(belum disintesis \/ CDN belum dikonfigurasi\)/i
          : /None \(not synthesized \/ CDN not configured\)/i
      )
    ).toBeVisible();
  });

  test(`TTS status tab synthesizes and plays audio when neural provider is configured (${locale})`, async ({
    page,
  }) => {
    const audioPath = `/api/v1/tts/audio/${TTS_SAMPLE_HASH}.mp3`;
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "admin-1",
            role: "ADMIN",
            displayName: "Admin",
            preferredLocale: locale,
            timezone: "Asia/Jakarta",
          },
        },
      })
    );
    await page.route("**/api/v1/admin/cms/overview", (route) =>
      route.fulfill({ json: { questions: [], templates: [], feedback: [], auditLogs: [] } })
    );
    await page.route("**/api/v1/tts/metrics", (route) =>
      route.fulfill({
        json: {
          totalRequests: 2,
          cacheHits: 1,
          hitRatePct: 50,
          cachedObjects: 1,
          maxCachedObjects: 1024,
          cacheScope: "POSTGRES_AUDIO_CACHE",
          durableStorage: true,
          status: "READY",
          providerConfigured: true,
          cdnUploadConfigured: true,
          audioAvailable: true,
          fallbackMode: "NEURAL_CDN",
          notice: "External TTS audio backend is attached.",
        },
      })
    );
    await page.route("**/api/v1/tts/synthesize", (route) =>
      route.fulfill({
        json: {
          hash: TTS_SAMPLE_HASH,
          locale,
          voiceId: `planetlogi-child-${locale}-v1`,
          verbalized:
            locale === "id"
              ? "3 per 4 ditambah 1 per 4 sama dengan 1"
              : "three quarters plus one quarter equals 1",
          audioUrl: audioPath,
          audioAvailable: true,
          status: "READY",
          providerConfigured: true,
          cdnUploadConfigured: true,
          storageScope: "POSTGRES_AUDIO_CACHE",
          cacheHit: false,
          cacheControl: "public, max-age=31536000, immutable",
          fallbackMode: "NEURAL_CDN",
        },
      })
    );
    await page.route(`**${audioPath}`, async (route) => {
      const rangeHeader = route.request().headers()["range"];
      const total = TTS_SAMPLE_MP3.byteLength;
      if (rangeHeader) {
        const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
        const start = match ? Number(match[1]) : 0;
        const end = match && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
        const slice = TTS_SAMPLE_MP3.subarray(start, end + 1);
        await route.fulfill({
          status: 206,
          headers: {
            "Content-Type": "audio/mpeg",
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Content-Length": String(slice.byteLength),
          },
          body: slice,
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Accept-Ranges": "bytes",
          "Content-Length": String(total),
        },
        body: TTS_SAMPLE_MP3,
      });
    });

    await page.goto(`/${locale}`);
    await page
      .getByRole("button", { name: id ? "Status & Pratinjau TTS" : "TTS Status & Preview" })
      .click();
    await page
      .getByRole("button", {
        name: id ? "Jalankan Pratinjau Verbalisasi" : "Run Verbalization Preview",
      })
      .click();
    await expect(page.getByText(audioPath)).toBeVisible();
    await expectPlayableAudio(page.locator("audio"));
  });

  test(`admin CMS has zero horizontal overflow on 375px mobile (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "admin-1",
            role: "ADMIN",
            displayName: "Admin",
            preferredLocale: locale,
            timezone: "Asia/Jakarta",
          },
        },
      })
    );
    await page.route("**/api/v1/admin/cms/overview", (route) =>
      route.fulfill({ json: { questions: [], templates: [], feedback: [], auditLogs: [] } })
    );
    await page.goto(`/${locale}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test.describe("Live PostgreSQL Admin CMS E2E", () => {
  test.skip(
    !LIVE_API,
    "Set E2E_LIVE_API=1 with running API + Postgres + Redis (seeded via `make api-seed-e2e`) to run live durable CMS checks"
  );

  test("Admin creates, reviews with audited override, publishes, reloads, and inspects live TTS status", async ({
    page,
  }) => {
    page.on("dialog", (d) => void d.accept());
    const uniqueCode = `g4_live_e2e_${Date.now()}`;

    await page.goto("/en/login");
    await page.locator("#admin-identifier").fill("admin@planetlogi.local");
    await page.locator("#admin-password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(en|id)$/);

    await page.getByLabel(/Question Code|Kode Soal/i).fill(uniqueCode);
    await page.getByRole("button", { name: /Save Draft|Simpan Draf/i }).click();
    await page.getByRole("button", { name: /Submit for Review|Ajukan Tinjauan/i }).click();

    const checkboxes = page.locator('input[type="checkbox"]');
    for (let i = 0; i < 4; i++) {
      await checkboxes.nth(i).check();
    }
    await page
      .getByLabel(/Audited Admin Self-Approval Reason|Alasan Override/i)
      .fill("Live E2E verification run for Issue #21.");
    await page.getByRole("button", { name: /Approve Review|Setujui Tinjauan/i }).click();
    await page.getByRole("button", { name: /Publish Reviewed Question|Terbitkan Soal Tertinjau/i }).click();
    await expect(page.getByText(/PUBLISHED|TERBIT/).first()).toBeVisible();

    await page.reload();
    await expect(page.getByText(uniqueCode)).toBeVisible();

    await page.getByRole("button", { name: /TTS Status & Preview|Status & Pratinjau TTS/i }).click();
    if (TTS_CONFIGURED) {
      await page
        .getByRole("button", { name: /Run Verbalization Preview|Jalankan Pratinjau Verbalisasi/i })
        .click();
      await expectPlayableAudio(page.locator("audio"));
    } else {
      await expect(page.getByText(/Not configured|Belum dikonfigurasi/i).first()).toBeVisible();
    }
  });

  test("a question reported in Training reaches the Admin CMS with its exact question", async ({ page }) => {
    const webBaseUrl = (process.env.E2E_WEB_BASE_URL ?? "http://localhost:5173").replace(/\/+$/, "");
    const note = `Live report ${Date.now()}`;

    await page.context().clearCookies();
    await page.goto(`${webBaseUrl}/en/login`);
    await page.locator("#loginId").fill("pilot1");
    await page.locator("#password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(en|id)\/dashboard$/);
    await page.goto(`${webBaseUrl}/en/training`);
    const started = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/v1/training/sessions" &&
        r.request().method() === "POST" &&
        r.ok()
    );
    await page.getByRole("button", { name: /^Practice( →)?$/ }).first().click();
    const session = (await (await started).json()) as { questions: Array<{ templateCode: string }> };

    await page.getByRole("button", { name: "Feedback", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Picture problem" }).click();
    await dialog.getByRole("textbox").fill(note);
    await dialog.getByRole("button", { name: "Send Feedback" }).click();
    await expect(dialog.getByRole("status")).toContainText("received your feedback");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await page.context().clearCookies();
    await page.goto("/en/login");
    await page.locator("#admin-identifier").fill("admin@planetlogi.local");
    await page.locator("#admin-password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(en|id)$/);
    await page.goto("/en");
    await page.getByRole("button", { name: "Feedback Queue" }).click();
    await expect(page.getByText(note)).toBeVisible();
    await expect(
      page.getByText(`${session.questions[0]!.templateCode} (`, { exact: false }).first()
    ).toBeVisible();
  });
});
