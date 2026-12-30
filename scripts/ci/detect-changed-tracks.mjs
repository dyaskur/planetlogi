import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function classifyChangedPaths(files) {
  const tracks = { go: false, contract: false, web: false, admin: false };

  for (const raw of files) {
    const file = raw.trim();
    if (!file) continue;

    if (file === ".github/workflows/ci.yml" || file === "scripts/ci/detect-changed-tracks.mjs") {
      tracks.go = true;
      tracks.contract = true;
      tracks.web = true;
      tracks.admin = true;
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
      continue;
    }

    if (file.startsWith("packages/api-client/")) {
      tracks.go = true;
      tracks.contract = true;
      tracks.web = true;
      tracks.admin = true;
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

    if (
      file.startsWith("apps/web/") ||
      file.startsWith("packages/brain-games/") ||
      file === ".github/workflows/deploy-web.yml" ||
      file === "scripts/ci/verify-pwa-dist.mjs" ||
      file === "scripts/ci/verify-web-admin-redirect-live.mjs" ||
      file === "scripts/ci/verify-web-admin-redirect-live.test.mjs" ||
      file === "tests/e2e/admin-redirect.spec.ts" ||
      file === "tests/e2e/pwa-admin-cutover.spec.ts"
    ) {
      tracks.web = true;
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
      tracks.web = true;
      tracks.admin = true;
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
    writeOutputs({ go: true, contract: true, web: true, admin: true }, outputPath);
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
