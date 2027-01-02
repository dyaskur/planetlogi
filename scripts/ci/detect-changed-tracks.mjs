import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const STUDENT_ONLY_ROUTE_PREFIXES = [
  "apps/web/src/routes/$locale/dashboard/",
  "apps/web/src/routes/$locale/daily-orbit/",
  "apps/web/src/routes/$locale/streak/",
  "apps/web/src/routes/$locale/training/",
  "apps/web/src/routes/$locale/exp-level/",
  "apps/web/src/routes/$locale/academy/",
  "apps/web/src/routes/$locale/astro-quiz/",
  "apps/web/src/routes/$locale/super-nova/",
  "apps/web/src/routes/$locale/stories/",
  "apps/web/src/routes/$locale/astro-buddy/",
  "apps/web/src/routes/$locale/showcase/",
  "apps/web/src/routes/$locale/achievement/",
  "apps/web/src/routes/$locale/star-duels/",
  "apps/web/src/routes/$locale/star-crew/",
  "apps/web/src/routes/$locale/events/",
  "apps/web/src/routes/$locale/brain-galaxy/",
  "apps/web/src/routes/$locale/report/ReportPage",
];

// Specs and entry files covered by playwright.family.config.ts. They need the browser job even
// when no portal has to be rebuilt or redeployed.
const FAMILY_E2E_FILES = new Set([
  "apps/web/src/main.tsx",
  "apps/web/src/router.tsx",
  "tests/e2e/academy-worked-examples.spec.ts",
  "tests/e2e/parent-pilot.spec.ts",
  "tests/e2e/portal-entries.spec.ts",
  "tests/e2e/portal-move.spec.ts",
  "tests/e2e/school-teacher.spec.ts",
  "tests/e2e/teacher-portal.spec.ts",
]);

function enableAllPortals(tracks) {
  tracks.web = true;
  tracks.portalPublic = true;
  tracks.portalStudent = true;
  tracks.portalParent = true;
  tracks.portalTeacher = true;
}

function enableAll(tracks) {
  tracks.go = true;
  tracks.contract = true;
  tracks.admin = true;
  enableAllPortals(tracks);
}

export function classifyChangedPaths(files) {
  const tracks = {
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

  for (const raw of files) {
    const file = raw.trim();
    if (!file) continue;
    if (FAMILY_E2E_FILES.has(file)) tracks.familyE2e = true;

    if (file === ".github/workflows/ci.yml" || file === "scripts/ci/detect-changed-tracks.mjs") {
      enableAll(tracks);
      continue;
    }

    if (file === ".env.example") {
      tracks.go = true;
      continue;
    }

    if (
      file.startsWith("content/academy/") ||
      file === "apps/api/internal/modules/academy/media.json" ||
      file.startsWith("apps/web/src/routes/$locale/academy/examples/data/")
    ) {
      tracks.go = true;
      tracks.contract = true;
      tracks.web = true;
      tracks.portalStudent = true;
      continue;
    }

    if (file.startsWith("packages/api-client/")) {
      enableAll(tracks);
      continue;
    }

    if (
      file.startsWith("apps/admin/") ||
      file === ".github/workflows/deploy-admin.yml" ||
      file === "scripts/ci/verify-admin-independent.mjs" ||
      file === "scripts/ci/verify-admin-independent.test.mjs" ||
      file === "tests/e2e/playwright.admin.config.ts" ||
      file === "tests/e2e/admin-global-setup.ts" ||
      file === "tests/e2e/admin-app.spec.ts" ||
      file === "tests/e2e/admin-cms-durable.spec.ts" ||
      file === "tests/e2e/admin-session-isolation.spec.ts"
    ) {
      tracks.admin = true;
      continue;
    }

    // Isolated portal-specific paths
    if (
      file.startsWith("apps/web/src/portals/parent/") ||
      file.startsWith("apps/web/src/routes/$locale/parent/") ||
      file.startsWith("apps/web/src/routes/$locale/profile-settings/subscription/") ||
      file.startsWith("apps/web/src/routes/$locale/(auth)/register/")
    ) {
      tracks.web = true;
      tracks.portalParent = true;
      continue;
    }

    if (
      file.startsWith("apps/web/src/portals/teacher/") ||
      file.startsWith("apps/web/src/routes/$locale/teacher/")
    ) {
      tracks.web = true;
      tracks.portalTeacher = true;
      continue;
    }

    if (
      file.startsWith("apps/web/src/portals/public/") ||
      file.startsWith("apps/web/src/routes/$locale/(marketing)/") ||
      file === "apps/web/scripts/prerender-marketing.mjs" ||
      file.startsWith("apps/web/scripts/admin-redirect-worker") ||
      file === "scripts/ci/verify-web-admin-redirect-live.mjs" ||
      file === "scripts/ci/verify-web-admin-redirect-live.test.mjs"
    ) {
      tracks.web = true;
      tracks.portalPublic = true;
      continue;
    }

    if (file.startsWith("apps/web/src/components/astro-buddy/")) {
      tracks.web = true;
      tracks.portalPublic = true;
      tracks.portalStudent = true;
      continue;
    }

    if (
      file.startsWith("apps/web/src/portals/student/") ||
      file.startsWith("packages/brain-games/") ||
      file.startsWith("apps/web/src/components/shell/") ||
      STUDENT_ONLY_ROUTE_PREFIXES.some((prefix) => file.startsWith(prefix))
    ) {
      tracks.web = true;
      tracks.portalStudent = true;
      continue;
    }

    // Multi-portal shared web modules
    if (
      file.startsWith("apps/web/src/routes/$locale/assignments/") ||
      file.startsWith("apps/web/src/components/question-player/") ||
      file.startsWith("apps/web/src/components/ttsAudio") ||
      file.startsWith("apps/web/src/routes/$locale/report/StudentReportCardPrintPage") ||
      file.startsWith("apps/web/src/routes/$locale/report/bestScore")
    ) {
      tracks.web = true;
      tracks.portalStudent = true;
      tracks.portalParent = true;
      continue;
    }

    if (
      file.startsWith("apps/web/src/routes/$locale/report/downloadCsv") ||
      file.startsWith("apps/web/src/routes/$locale/profile-settings/") ||
      file.startsWith("apps/web/src/routes/$locale/help/HelpTicketsPage") ||
      file.startsWith("apps/web/src/routes/$locale/(auth)/login/") ||
      file.startsWith("apps/web/src/routes/$locale/(auth)/forgot-password/") ||
      file.startsWith("apps/web/src/config/returnPath") ||
      file.startsWith("apps/web/src/components/auth/")
    ) {
      tracks.web = true;
      tracks.portalStudent = true;
      tracks.portalParent = true;
      tracks.portalTeacher = true;
      continue;
    }

    if (file.startsWith("apps/web/src/routes/$locale/leaderboard/")) {
      tracks.web = true;
      tracks.portalStudent = true;
      continue;
    }

    if (file.startsWith("apps/web/src/routes/$locale/pricing/")) {
      tracks.web = true;
      tracks.portalPublic = true;
      tracks.portalStudent = true;
      tracks.portalParent = true;
      continue;
    }

    if (
      file === "scripts/academy-movies.mjs" ||
      file === "scripts/academy-movies.test.mjs" ||
      file === "scripts/ops/generate-movie-audio.mjs" ||
      file === "scripts/ops/movie-audio-lib.mjs" ||
      file === "scripts/ops/movie-audio-lib.test.mjs"
    ) {
      tracks.web = true;
      continue;
    }

    // Combined legacy web entry/deploy checks (leave isolated portals untouched)
    if (
      file === "apps/web/src/main.tsx" ||
      file === "apps/web/src/router.tsx" ||
      file === "apps/web/scripts/measure-portal.mjs" ||
      file === "scripts/ci/verify-pwa-dist.mjs" ||
      file === "tests/e2e/admin-redirect.spec.ts" ||
      file === "tests/e2e/pwa-admin-cutover.spec.ts"
    ) {
      tracks.web = true;
      continue;
    }

    // Go tests compare these with the API's own values.
    if (file === "apps/web/src/config/privacyNotice.ts" || file === "apps/web/src/config/demoLogin.ts") {
      tracks.go = true;
      enableAllPortals(tracks);
      continue;
    }

    // Shared across all 4 web portals (not admin)
    if (
      file.startsWith("apps/web/") ||
      file.startsWith("scripts/ci/verify-web-portals") ||
      file.startsWith("scripts/ci/validate-portal-deploy") ||
      file === ".github/workflows/deploy-portals.yml" ||
      file === "tests/e2e/playwright.family.config.ts" ||
      file === "tests/e2e/run-family-e2e.mjs"
    ) {
      enableAllPortals(tracks);
      continue;
    }

    if (
      file.startsWith("apps/api/") ||
      file.startsWith("content/") ||
      file.startsWith("docker/") ||
      file === "Makefile"
    ) {
      tracks.go = true;
      tracks.contract = true;
      continue;
    }

    if (
      file.startsWith("packages/") ||
      file.startsWith("scripts/ci/") ||
      file === "tests/e2e/e2eOrigins.ts" ||
      file === "package.json" ||
      file === "pnpm-lock.yaml" ||
      file === "pnpm-workspace.yaml" ||
      file === "turbo.json" ||
      file === "tsconfig.json"
    ) {
      tracks.admin = true;
      enableAllPortals(tracks);
    }
  }

  return tracks;
}

function hasCommit(sha) {
  if (!sha || /^0+$/.test(sha)) return false;
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function writeOutputs(tracks, outputPath) {
  const lines = [
    `go=${tracks.go}`,
    `contract=${tracks.contract}`,
    `web=${tracks.web}`,
    `admin=${tracks.admin}`,
    `portal_public=${tracks.portalPublic}`,
    `portal_student=${tracks.portalStudent}`,
    `portal_parent=${tracks.portalParent}`,
    `portal_teacher=${tracks.portalTeacher}`,
    `family_e2e=${tracks.familyE2e}`,
  ].join("\n");
  if (outputPath) {
    appendFileSync(outputPath, `${lines}\n`, "utf8");
  } else {
    console.log(lines);
  }
}

function main() {
  const eventName = process.env.EVENT_NAME ?? "";
  const base =
    eventName === "pull_request"
      ? process.env.PR_BASE_SHA ?? ""
      : process.env.PUSH_BEFORE_SHA ?? "";
  const head = process.env.HEAD_SHA ?? "HEAD";
  const outputPath = process.env.GITHUB_OUTPUT;

  if (!hasCommit(base)) {
    writeOutputs(
      {
        go: true,
        contract: true,
        web: true,
        admin: true,
        portalPublic: true,
        portalStudent: true,
        portalParent: true,
        portalTeacher: true,
        familyE2e: true,
      },
      outputPath
    );
    console.log("Fallback: running all CI jobs.");
    return;
  }

  const raw = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", base, head], {
    encoding: "utf8",
  });
  const files = raw.split("\0").filter(Boolean);
  console.log("Changed files:");
  for (const file of files) {
    console.log(`  ${file}`);
  }
  writeOutputs(classifyChangedPaths(files), outputPath);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main();
}
