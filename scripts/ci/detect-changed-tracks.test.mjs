import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classifyChangedPaths } from "./detect-changed-tracks.mjs";

const NONE = {
  go: false,
  contract: false,
  web: false,
  admin: false,
  portalPublic: false,
  portalStudent: false,
  portalParent: false,
  portalTeacher: false,
  familyE2e: false,
};

const ALL = {
  go: true,
  contract: true,
  web: true,
  admin: true,
  portalPublic: true,
  portalStudent: true,
  portalParent: true,
  portalTeacher: true,
  familyE2e: false,
};

const ALL_PORTALS = {
  ...NONE,
  web: true,
  portalPublic: true,
  portalStudent: true,
  portalParent: true,
  portalTeacher: true,
};

test("selects only admin track for admin-only changes", () => {
  for (const path of [
    "apps/admin/src/auth/AdminLoginPage.tsx",
    "apps/admin/src/features/schools/AdminSchoolsOnboarding.tsx",
    ".github/workflows/deploy-admin.yml",
    "scripts/ci/verify-admin-independent.mjs",
    "scripts/ci/verify-admin-independent.test.mjs",
    "tests/e2e/admin-global-setup.ts",
    "tests/e2e/admin-app.spec.ts",
    "tests/e2e/admin-cms-durable.spec.ts",
    "tests/e2e/admin-session-isolation.spec.ts",
  ]) {
    assert.deepEqual(classifyChangedPaths([path]), { ...NONE, admin: true }, path);
  }
});

test("isolates parent-only, student-only, teacher-only, and public-only edits", () => {
  for (const path of [
    "apps/web/src/portals/parent/router.tsx",
    "apps/web/src/routes/$locale/parent/ParentPortalPage.tsx",
    "apps/web/src/routes/$locale/profile-settings/subscription/SubscriptionPage.tsx",
    "apps/web/src/routes/$locale/(auth)/register/RegisterPage.tsx",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { ...NONE, web: true, portalParent: true },
      path
    );
  }

  for (const path of [
    "apps/web/src/portals/student/router.tsx",
    "packages/brain-games/src/index.ts",
    "apps/web/src/routes/$locale/brain-galaxy/BrainGalaxyPage.tsx",
    "apps/web/src/routes/$locale/daily-orbit/DailyOrbitPage.tsx",
    "apps/web/src/routes/$locale/report/ReportPage.tsx",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { ...NONE, web: true, portalStudent: true },
      path
    );
  }

  for (const path of [
    "apps/web/src/portals/teacher/router.tsx",
    "apps/web/src/routes/$locale/teacher/TeacherPortalPage.tsx",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { ...NONE, web: true, portalTeacher: true },
      path
    );
  }

  for (const path of [
    "apps/web/src/portals/public/PortalChooserPage.tsx",
    "apps/web/src/routes/$locale/(marketing)/LandingPage.tsx",
    "apps/web/scripts/prerender-marketing.mjs",
    "apps/web/scripts/admin-redirect-worker.mjs",
    "scripts/ci/verify-web-admin-redirect-live.mjs",
    "scripts/ci/verify-web-admin-redirect-live.test.mjs",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { ...NONE, web: true, portalPublic: true },
      path
    );
  }
});

test("fans out multi-portal shared web files to the exact consuming portals", () => {
  for (const path of [
    "apps/web/src/routes/$locale/assignments/AssignmentsPage.tsx",
    "apps/web/src/components/question-player/QuestionPlayer.tsx",
    "apps/web/src/components/ttsAudio.ts",
    "apps/web/src/routes/$locale/report/StudentReportCardPrintPage.tsx",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { ...NONE, web: true, portalStudent: true, portalParent: true },
      path
    );
  }

  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/components/auth/SessionExpiredModal.tsx"]),
    { ...NONE, web: true, portalStudent: true, portalParent: true, portalTeacher: true }
  );
  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/config/returnPath.ts"]),
    { ...NONE, web: true, portalStudent: true, portalParent: true, portalTeacher: true }
  );
  assert.deepEqual(
    classifyChangedPaths(["tests/e2e/playwright.family.config.ts"]),
    ALL_PORTALS
  );

  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/routes/$locale/profile-settings/ProfileSettingsPage.tsx"]),
    { ...NONE, web: true, portalStudent: true, portalParent: true, portalTeacher: true }
  );
  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/routes/$locale/leaderboard/LeaderboardPage.tsx"]),
    { ...NONE, web: true, portalStudent: true }
  );
  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/routes/$locale/pricing/PricingPage.tsx"]),
    { ...NONE, web: true, portalPublic: true, portalStudent: true, portalParent: true }
  );
  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/portals/shared/PortalShell.tsx"]),
    ALL_PORTALS
  );
  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/store/authStore.ts"]),
    ALL_PORTALS
  );
  assert.deepEqual(
    classifyChangedPaths(["scripts/ci/verify-web-portals.mjs"]),
    ALL_PORTALS
  );
  assert.deepEqual(
    classifyChangedPaths([".github/workflows/deploy-portals.yml"]),
    ALL_PORTALS
  );
  assert.deepEqual(
    classifyChangedPaths(["tests/e2e/run-family-e2e.mjs"]),
    ALL_PORTALS
  );
  assert.deepEqual(
    classifyChangedPaths(["apps/web/scripts/portal-edge-worker.mjs"]),
    ALL_PORTALS
  );
});

test("movie authoring and audio pipeline scripts run web validation without deploying portals", () => {
  for (const path of [
    "scripts/academy-movies.mjs",
    "scripts/academy-movies.test.mjs",
    "scripts/ops/generate-movie-audio.mjs",
    "scripts/ops/movie-audio-lib.mjs",
    "scripts/ops/movie-audio-lib.test.mjs",
  ]) {
    assert.deepEqual(classifyChangedPaths([path]), { ...NONE, web: true }, path);
  }
});

test("runs the family browser tests for the old site's entry files and for the specs themselves", () => {
  for (const path of ["apps/web/src/router.tsx", "apps/web/src/main.tsx"]) {
    assert.deepEqual(classifyChangedPaths([path]), { ...NONE, web: true, familyE2e: true }, path);
  }
  const specs = readFileSync("tests/e2e/playwright.family.config.ts", "utf8")
    .match(/testMatch: \/\(([^)]+)\)/)[1]
    .split("|");
  for (const spec of specs) {
    assert.deepEqual(classifyChangedPaths([`tests/e2e/${spec}.spec.ts`]), { ...NONE, familyE2e: true }, spec);
  }
});

test("keeps legacy combined web files scoped to web track without redeploying isolated portals", () => {
  for (const path of [
    "scripts/ci/verify-pwa-dist.mjs",
    "tests/e2e/admin-redirect.spec.ts",
    "tests/e2e/pwa-admin-cutover.spec.ts",
  ]) {
    assert.deepEqual(classifyChangedPaths([path]), { ...NONE, web: true }, path);
  }
});

test("selects both admin and all web portals for shared frontend packages and root config", () => {
  for (const path of [
    "packages/auth/src/createAuthStore.ts",
    "packages/auth/src/roles.ts",
    "packages/i18n/locales/en/common.json",
    "packages/ui/src/components/GalaxyButton.tsx",
    "packages/config/tsconfig/react.json",
    "scripts/ci/check-boundaries.mjs",
    "scripts/ci/validate-admin-deploy.mjs",
    "scripts/ci/validate-admin-deploy.test.mjs",
    "tests/e2e/e2eOrigins.ts",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "turbo.json",
  ]) {
    assert.deepEqual(classifyChangedPaths([path]), { ...ALL_PORTALS, admin: true }, path);
  }
});

test("selects all tracks for api-client and CI track classifier changes", () => {
  for (const path of [
    "packages/api-client/src/index.ts",
    "scripts/ci/detect-changed-tracks.mjs",
    ".github/workflows/ci.yml",
  ]) {
    assert.deepEqual(classifyChangedPaths([path]), ALL, path);
  }
});

test("selects go/contract (plus student portal for academy worked examples) for backend/content changes", () => {
  assert.deepEqual(classifyChangedPaths(["apps/api/internal/modules/school/onboarding.go"]), {
    ...NONE,
    go: true,
    contract: true,
  });
  assert.deepEqual(
    classifyChangedPaths(["apps/web/src/routes/$locale/academy/examples/data/en/g1.json"]),
    { ...NONE, go: true, contract: true, web: true, portalStudent: true }
  );
  assert.deepEqual(classifyChangedPaths([".env.example"]), { ...NONE, go: true });
});

test("runs the Go tests that read web config files when those files change", () => {
  for (const path of ["apps/web/src/config/privacyNotice.ts", "apps/web/src/config/demoLogin.ts"]) {
    assert.deepEqual(classifyChangedPaths([path]), { ...ALL_PORTALS, go: true }, path);
  }
});
