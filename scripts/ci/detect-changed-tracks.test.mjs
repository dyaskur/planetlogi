import assert from "node:assert/strict";
import test from "node:test";
import { classifyChangedPaths } from "./detect-changed-tracks.mjs";

test("selects only admin track for admin-only changes", () => {
  assert.deepEqual(classifyChangedPaths(["apps/admin/src/auth/AdminLoginPage.tsx"]), {
    go: false,
    contract: false,
    web: false,
    admin: true,
  });
  assert.deepEqual(classifyChangedPaths(["tests/e2e/admin-app.spec.ts"]), {
    go: false,
    contract: false,
    web: false,
    admin: true,
  });
  for (const path of [
    "apps/admin/src/features/schools/AdminSchoolsOnboarding.tsx",
    ".github/workflows/deploy-admin.yml",
    "scripts/ci/verify-admin-independent.mjs",
    "scripts/ci/verify-admin-independent.test.mjs",
    "tests/e2e/admin-global-setup.ts",
    "tests/e2e/admin-cms-durable.spec.ts",
    "tests/e2e/admin-session-isolation.spec.ts",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { go: false, contract: false, web: false, admin: true },
      path
    );
  }
});

test("selects only web track for web-only, brain-games, and pwa script changes", () => {
  assert.deepEqual(classifyChangedPaths(["apps/web/src/router.tsx"]), {
    go: false,
    contract: false,
    web: true,
    admin: false,
  });
  assert.deepEqual(classifyChangedPaths(["packages/brain-games/src/index.ts"]), {
    go: false,
    contract: false,
    web: true,
    admin: false,
  });
  for (const path of [
    ".github/workflows/deploy-web.yml",
    "scripts/ci/verify-pwa-dist.mjs",
    "scripts/ci/verify-web-admin-redirect-live.mjs",
    "scripts/ci/verify-web-admin-redirect-live.test.mjs",
    "tests/e2e/admin-redirect.spec.ts",
    "tests/e2e/pwa-admin-cutover.spec.ts",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { go: false, contract: false, web: true, admin: false },
      path
    );
  }
});

test("selects both web and admin for shared frontend packages and root workspace config", () => {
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
    assert.deepEqual(
      classifyChangedPaths([path]),
      { go: false, contract: false, web: true, admin: true },
      path
    );
  }
});

test("selects all tracks for api-client and CI track classifier changes", () => {
  for (const path of [
    "packages/api-client/src/index.ts",
    "scripts/ci/detect-changed-tracks.mjs",
    ".github/workflows/ci.yml",
  ]) {
    assert.deepEqual(
      classifyChangedPaths([path]),
      { go: true, contract: true, web: true, admin: true },
      path
    );
  }
});

test("selects go/contract (plus web for academy worked examples) for backend/content changes", () => {
  assert.deepEqual(classifyChangedPaths(["apps/api/internal/modules/school/onboarding.go"]), {
    go: true,
    contract: true,
    web: false,
    admin: false,
  });
  assert.deepEqual(classifyChangedPaths(["apps/web/src/routes/$locale/academy/examples/data/en/g1.json"]), {
    go: true,
    contract: true,
    web: true,
    admin: false,
  });
  assert.deepEqual(classifyChangedPaths([".env.example"]), {
    go: true,
    contract: false,
    web: false,
    admin: false,
  });
});
