import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, posix, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { BELL_DUEL_SHOTS, bellDuelFixture } from "./bell-duel-shots.mjs";
import { QUICK_GAME_SHOTS, quickGameFixture } from "./quick-game-shots.mjs";
import { badgeFixture, BADGE_SHOTS } from "./badge-shots.mjs";
import { TRAINING_ANSWER_SHOTS, trainingAnswerFixture } from "./training-answer-shots.mjs";
import { academyFixture, MOVIE_SHOTS, MOVIE_VIEWPORTS } from "./movie-shots.mjs";
import { quizFixture, QUIZ_SHOTS } from "./quiz-shots.mjs";
import { reportFixture, REPORT_SHOTS } from "./report-shots.mjs";

let chromiumModule = null;
async function loadChromium() {
  if (!chromiumModule) {
    chromiumModule = await import("@playwright/test");
  }
  return chromiumModule.chromium;
}

export const DIFF_SETTINGS = {
  tolerance: 16,
  noiseFloor: 0.0005,
};

export const VIEWPORTS = {
  desktop: { name: "desktop", width: 1440, height: 900 },
  tablet: { name: "tablet", width: 768, height: 1024 },
  mobile: { name: "mobile", width: 375, height: 812 },
  ...MOVIE_VIEWPORTS,
};

export const SHOT_MATRIX = [
  {
    id: "en-landing-desktop",
    route: "/en",
    locale: "en",
    viewport: "desktop",
    authenticated: false,
    readyText: null,
  },
  {
    id: "en-landing-tablet",
    route: "/en",
    locale: "en",
    viewport: "tablet",
    authenticated: false,
    readyText: null,
  },
  {
    id: "en-landing-mobile",
    route: "/en",
    locale: "en",
    viewport: "mobile",
    authenticated: false,
    readyText: null,
  },
  {
    id: "id-landing-desktop",
    route: "/id",
    locale: "id",
    viewport: "desktop",
    authenticated: false,
    readyText: null,
  },
  {
    id: "id-landing-mobile",
    route: "/id",
    locale: "id",
    viewport: "mobile",
    authenticated: false,
    readyText: null,
  },
  {
    id: "en-login-desktop",
    route: "/en/login",
    locale: "en",
    viewport: "desktop",
    authenticated: false,
    readySelector: "#loginId",
  },
  {
    id: "en-login-mobile",
    route: "/en/login",
    locale: "en",
    viewport: "mobile",
    authenticated: false,
    readySelector: "#loginId",
  },
  {
    id: "en-daily-orbit-desktop",
    route: "/en/daily-orbit",
    locale: "en",
    viewport: "desktop",
    authenticated: true,
    readyText: "What is 7 + 5?",
  },
  {
    id: "en-daily-orbit-tablet",
    route: "/en/daily-orbit",
    locale: "en",
    viewport: "tablet",
    authenticated: true,
    readyText: "What is 7 + 5?",
  },
  {
    id: "id-brain-galaxy-desktop",
    route: "/id/brain-galaxy",
    locale: "id",
    viewport: "desktop",
    authenticated: true,
    readyText: "Orbit Pairs",
  },
  {
    id: "id-brain-galaxy-tablet",
    route: "/id/brain-galaxy",
    locale: "id",
    viewport: "tablet",
    authenticated: true,
    readyText: "Orbit Pairs",
  },
  ...QUICK_GAME_SHOTS,
  ...BELL_DUEL_SHOTS,
  ...BADGE_SHOTS,
  ...TRAINING_ANSWER_SHOTS,
  ...QUIZ_SHOTS,
  ...REPORT_SHOTS,
  ...MOVIE_SHOTS,
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function isFileInsideRoot(root, candidate) {
  const absolute = resolve(root, candidate);
  if (absolute !== root && !absolute.startsWith(root + sep)) return false;
  if (!existsSync(absolute) || !statSync(absolute).isFile()) return false;
  let realRoot;
  let realAbsolute;
  try {
    realRoot = realpathSync(root);
    realAbsolute = realpathSync(absolute);
  } catch {
    return false;
  }
  return realAbsolute === realRoot || realAbsolute.startsWith(realRoot + sep);
}

function staticCandidates(pathname) {
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  if (trimmed === "/") return ["index.html"];
  if (trimmed === "/en") return ["en.html", "en/index.html"];
  if (trimmed === "/id") return ["id.html", "id/index.html"];
  if (trimmed === "/en/landing") return ["en/landing.html", "en/landing/index.html"];
  if (trimmed === "/id/landing") return ["id/landing.html", "id/landing/index.html"];
  const relativePath = trimmed.replace(/^\/+/, "");
  return [relativePath, posix.join(relativePath, "index.html")];
}

export async function startStaticServer(distDir) {
  const root = resolve(distDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`capture-and-compare-shots: dist directory not found: ${root}`);
  }

  const server = http.createServer((req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Method Not Allowed");
        return;
      }

      const rawTarget = String(req.url ?? "/").split("?")[0].split("#")[0];
      let decodedRawTarget;
      try {
        decodedRawTarget = decodeURIComponent(rawTarget);
      } catch {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
      }
      if (
        decodedRawTarget.includes("\0") ||
        decodedRawTarget.split(/[\\/]+/).includes("..")
      ) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }

      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      let pathname;
      try {
        pathname = decodeURIComponent(requestUrl.pathname);
      } catch {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
      }
      if (pathname.includes("\0")) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
      }
      if (pathname.split(/[\\/]+/).includes("..")) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }

      const candidates = staticCandidates(pathname);
      let filePath = candidates.find((candidate) => isFileInsideRoot(root, candidate));

      if (!filePath) {
        if (extname(pathname)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not Found");
          return;
        }
        if (isFileInsideRoot(root, "index.html")) {
          filePath = "index.html";
        }
      }

      if (!filePath) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const absolute = resolve(root, filePath);
      const body = readFileSync(absolute);
      const contentType = MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": body.byteLength,
        "Cache-Control": "no-store",
      });
      if (req.method === "HEAD") res.end();
      else res.end(body);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(`Static server error: ${err.message}`);
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });

  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolveClose) => {
        server.closeAllConnections?.();
        server.close(() => resolveClose());
      }),
  };
}

function makeStudent(locale) {
  return {
    id: "visual-student-1",
    role: "STUDENT",
    displayName: "Alya P.",
    grade: 3,
    preferredLocale: locale,
    timezone: "Asia/Jakarta",
    totalSp: 120,
    astroCoins: 35,
    pilotLevel: 7,
    currentStreak: 4,
  };
}

function makeLiveFeed() {
  return [
    { id: "f1", maskedName: "Raka S.", grade: 1, avatarId: "astro_fox", points: 3, source: "DAILY_ORBIT", sourceLabel: "Daily Orbit", submittedAt: "2026-01-15T02:40:00Z" },
    { id: "f2", maskedName: "Maya K.", grade: 3, avatarId: "cosmic_dino", points: 2, source: "DAILY_ORBIT", sourceLabel: "Daily Orbit", submittedAt: "2026-01-15T02:35:00Z" },
    { id: "f3", maskedName: "Ethan L.", grade: 5, avatarId: "mini_bot", points: 3, source: "STAR_DUELS", sourceLabel: "Star Duels", submittedAt: "2026-01-15T02:30:00Z" },
    { id: "f4", maskedName: "Siti R.", grade: 2, avatarId: "star_owl", points: 2, source: "DAILY_ORBIT", sourceLabel: "Daily Orbit", submittedAt: "2026-01-15T02:25:00Z" },
    { id: "f5", maskedName: "Lucas W.", grade: 6, avatarId: "mecha_pilot", points: 3, source: "DAILY_ORBIT", sourceLabel: "Daily Orbit", submittedAt: "2026-01-15T02:20:00Z" },
  ];
}

function makeDailyOrbitQuestion(index, locale) {
  const a = 7;
  const b = 5;
  return {
    id: `visual-q-${index}`,
    templateCode: "VISUAL_ADD_20",
    seed: 1000 + index,
    grade: 3,
    skillCode: "ADD_WITHIN_20",
    skillName: locale === "id" ? "Penjumlahan hingga 20" : "Addition within 20",
    curriculumCode: "SINGAPORE_MOE",
    difficulty: Math.min(5, 1 + Math.floor((index - 1) / 2)),
    inputType: "single_numeric",
    locale,
    stem: `What is ${a} + ${b}?`,
    ttsText: `What is ${a} plus ${b}?`,
    hints: ["Count on from 7."],
    diagram: { type: "number_line", params: { start: a, jump: b, end: "?" } },
    parts: [{ key: "answer", label: locale === "id" ? "Jawaban" : "Answer", suffix: "?" }],
  };
}

function makeDailyOrbitSession(locale) {
  const slots = Array.from({ length: 10 }, (_, i) => {
    const index = i + 1;
    return {
      index,
      stageName: `Stage ${index}`,
      nodeShape: index <= 4 ? "circle" : index <= 7 ? "hexagon" : "star",
      rewardSp: Math.min(50, index * 5),
      status: "PENDING",
      earnedSp: 0,
      question: makeDailyOrbitQuestion(index, locale),
    };
  });

  return {
    localDate: "2026-01-15",
    isOpen: true,
    windowNotice: "Daily Orbit is open today.",
    tier: "ELEMENTARY",
    unlockedTiers: ["ELEMENTARY", "INTERMEDIATE", "ADVANCED", "MASTER"],
    activeCurricula: ["SINGAPORE_MOE", "KURIKULUM_MERDEKA"],
    changeQuestionUsed: 0,
    changeQuestionLimit: 3,
    correctCount: 0,
    completedCount: 0,
    totalSpEarned: 0,
    completionBonusAwarded: false,
    todaySpBreakdown: {
      dailyOrbit: 0,
      starDuels: 0,
      sundayMeteor: 0,
      totalToday: 0,
    },
    slots,
  };
}

function makeBrainGalaxyHub() {
  return {
    localDate: "2026-01-15",
    isOpen: true,
    windowNotice: "Brain Galaxy is open today until 22:00.",
    accountType: "INDIVIDUAL",
    windowStart: "2026-01-15T06:00:00+07:00",
    windowEnd: "2026-01-15T22:00:00+07:00",
    idleTimeoutSec: 120,
    dailyCapSec: 1500,
    usedSec: 0,
    remainingSec: 1500,
    isLockedByTimer: false,
    zones: [
      {
        gameId: "orbit-pairs",
        zone: "MEMORY",
        title: "Orbit Pairs",
        description: "Match the identical cosmic cards.",
        icon: "🪐",
        accentColor: "#22D3EE",
        entryCostAc: 0,
        unlockedToday: true,
        bestScore: 120,
      },
      {
        gameId: "rule-switcher",
        zone: "FLEXIBILITY",
        title: "Rule Switcher",
        description: "Switch rules quickly and classify each meteor.",
        icon: "☄️",
        accentColor: "#FBBF24",
        entryCostAc: 0,
        unlockedToday: true,
        bestScore: 90,
      },
      {
        gameId: "comet-blitz",
        zone: "SPEED",
        title: "Comet Blitz",
        description: "Pick the larger value before the comet passes.",
        icon: "💫",
        accentColor: "#F472B6",
        entryCostAc: 0,
        unlockedToday: true,
        bestScore: 80,
      },
      {
        gameId: "balance-scale",
        zone: "PROBLEM_SOLVING",
        title: "Star Balance",
        description: "Balance the scale using the available weights.",
        icon: "⚖️",
        accentColor: "#A78BFA",
        entryCostAc: 0,
        unlockedToday: true,
        bestScore: 70,
      },
      {
        gameId: "star-pathfinder",
        zone: "ADVENTURE",
        title: "Star Pathfinder",
        description: "Choose three tiles that add up to the target sum.",
        icon: "🚀",
        accentColor: "#34D399",
        entryCostAc: 0,
        unlockedToday: true,
        bestScore: 65,
      },
    ],
  };
}

export function buildApiFixtureResponse(pathname, method, shot) {
  if (pathname === "/api/v1/auth/me") {
    if (shot.authenticated) {
      return { status: 200, body: { user: { ...makeStudent(shot.locale), ...shot.student } } };
    }
    return { status: 401, body: { error: "unauthenticated" } };
  }
  if (pathname === "/api/v1/auth/refresh") {
    return { status: 401, body: { error: "unauthenticated" } };
  }
  if (pathname === "/api/v1/auth/logout") {
    return { status: 200, body: { ok: true } };
  }
  if (pathname === "/api/v1/auth/live-feed") {
    return { status: 200, body: { items: makeLiveFeed() } };
  }
  if (pathname === "/api/v1/notifications" || pathname === "/api/v1/notifications/read") {
    if (pathname.endsWith("/read")) return { status: 200, body: { ok: true } };
    return { status: 200, body: { items: shot.notifications ?? [] } };
  }
  if (pathname === "/api/v1/bonus-gift" || pathname === "/api/v1/bonus-gift/claim") {
    return {
      status: 200,
      body: {
        localDate: "2026-01-15",
        claimed: pathname.endsWith("/claim"),
        rewardAc: 1,
      },
    };
  }
  if (pathname === "/api/v1/daily-orbit/today") {
    return { status: 200, body: makeDailyOrbitSession(shot.locale) };
  }
  if (pathname === "/api/v1/brain-galaxy/hub") {
    return { status: 200, body: makeBrainGalaxyHub() };
  }
  const bellDuel = bellDuelFixture(pathname, shot);
  if (bellDuel) return { status: 200, body: bellDuel };
  const quickGame = quickGameFixture(pathname, shot);
  if (quickGame) return { status: 200, body: quickGame };
  const trainingAnswer = trainingAnswerFixture(pathname, shot);
  if (trainingAnswer) return { status: 200, body: trainingAnswer };

  const badges = badgeFixture(pathname, shot);
  if (badges) return { status: 200, body: badges };
  const report = reportFixture(pathname, shot);
  if (report) return { status: 200, body: report };
  const quiz = quizFixture(pathname);
  if (quiz) return { status: 200, body: quiz };
  const academy = academyFixture(pathname, shot, makeDailyOrbitQuestion);
  if (academy) return { status: 200, body: academy };
  return {
    status: 404,
    body: { error: "visual-preview fixture not found", method, path: pathname },
  };
}

async function installContextRoutes(context, shot, serverOrigin) {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const requestUrl = new URL(request.url());
    if (requestUrl.origin !== serverOrigin) {
      await route.abort("blockedbyclient");
      return;
    }
    if (requestUrl.pathname.startsWith("/api/v1/")) {
      const fixture = buildApiFixtureResponse(requestUrl.pathname, request.method(), shot);
      await route.fulfill({
        status: fixture.status,
        contentType: "application/json",
        body: JSON.stringify(fixture.body),
        headers: { "Cache-Control": "no-store" },
      });
      return;
    }
    await route.continue();
  });
}

async function captureShot(browser, serverUrl, shot, screenshotPath) {
  const viewport = VIEWPORTS[shot.viewport];
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    locale: shot.locale === "id" ? "id-ID" : "en-US",
    timezoneId: "Asia/Jakarta",
    reducedMotion: "reduce",
    colorScheme: "dark",
    serviceWorkers: "block",
    hasTouch: Boolean(viewport.touch),
    isMobile: Boolean(viewport.touch),
  });
  try {
    if (shot.init) await context.addInitScript(shot.init);
    await installContextRoutes(context, shot, serverUrl);
    const page = await context.newPage();
    await page.goto(`${serverUrl}${shot.route}`, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await page.locator("main").first().waitFor({ state: "visible", timeout: 15_000 });

    if (shot.readySelector) {
      await page.locator(shot.readySelector).first().waitFor({ state: "visible", timeout: 15_000 });
    }
    if (shot.readyText) {
      await page.getByText(shot.readyText, { exact: false }).first().waitFor({
        state: "visible",
        timeout: 15_000,
      });
    }
    if (shot.steps) await shot.steps(page, shot, viewport, buildApiFixtureResponse);
    // A click can leave a replacement button under the pointer after scrolling.
    if (shot.steps) await page.mouse.move(-1, -1);
    await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });

    await page.screenshot({
      path: screenshotPath,
      fullPage: false,
      animations: "disabled",
      caret: "hide",
      scale: "css",
    });
    const dimensions = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    return { dimensions };
  } finally {
    await context.close();
  }
}

async function computePixelDiff(diffPage, basePngBuffer, headPngBuffer) {
  const baseBase64 = basePngBuffer.toString("base64");
  const headBase64 = headPngBuffer.toString("base64");
  const result = await diffPage.evaluate(
    async ({ baseB64, headB64, tolerance, noiseFloor }) => {
      function loadImage(base64) {
        return new Promise((resolveImage, rejectImage) => {
          const image = new Image();
          image.onload = () => resolveImage(image);
          image.onerror = () => rejectImage(new Error("failed to decode PNG for pixel diff"));
          image.src = `data:image/png;base64,${base64}`;
        });
      }

      const [baseImage, headImage] = await Promise.all([
        loadImage(baseB64),
        loadImage(headB64),
      ]);
      const width = Math.max(baseImage.naturalWidth, headImage.naturalWidth);
      const height = Math.max(baseImage.naturalHeight, headImage.naturalHeight);
      const sizeMismatch =
        baseImage.naturalWidth !== headImage.naturalWidth ||
        baseImage.naturalHeight !== headImage.naturalHeight;

      const baseCanvas = document.createElement("canvas");
      baseCanvas.width = width;
      baseCanvas.height = height;
      const baseCtx = baseCanvas.getContext("2d", { willReadFrequently: true });
      baseCtx.drawImage(baseImage, 0, 0);
      const baseData = baseCtx.getImageData(0, 0, width, height).data;

      const headCanvas = document.createElement("canvas");
      headCanvas.width = width;
      headCanvas.height = height;
      const headCtx = headCanvas.getContext("2d", { willReadFrequently: true });
      headCtx.drawImage(headImage, 0, 0);
      const headData = headCtx.getImageData(0, 0, width, height).data;

      const totalPixels = width * height;
      const changedMask = new Uint8Array(totalPixels);
      let changedPixels = 0;
      for (let i = 0, p = 0; i < baseData.length; i += 4, p += 1) {
        const channelDiff = Math.max(
          Math.abs(baseData[i] - headData[i]),
          Math.abs(baseData[i + 1] - headData[i + 1]),
          Math.abs(baseData[i + 2] - headData[i + 2]),
          Math.abs(baseData[i + 3] - headData[i + 3])
        );
        if (channelDiff > tolerance) {
          changedMask[p] = 1;
          changedPixels += 1;
        }
      }

      const diffRatio = totalPixels > 0 ? changedPixels / totalPixels : 0;
      const withinNoiseFloor = diffRatio <= noiseFloor;
      const status = !sizeMismatch && withinNoiseFloor ? "unchanged" : "changed";

      const diffCanvas = document.createElement("canvas");
      diffCanvas.width = width;
      diffCanvas.height = height;
      const diffCtx = diffCanvas.getContext("2d", { willReadFrequently: true });
      diffCtx.drawImage(baseImage, 0, 0);
      diffCtx.fillStyle = "rgba(11, 16, 38, 0.62)";
      diffCtx.fillRect(0, 0, width, height);
      const diffImageData = diffCtx.getImageData(0, 0, width, height);
      const diffData = diffImageData.data;
      for (let p = 0; p < totalPixels; p += 1) {
        if (!changedMask[p]) continue;
        const idx = p * 4;
        diffData[idx] = 255;
        diffData[idx + 1] = 0;
        diffData[idx + 2] = 255;
        diffData[idx + 3] = 255;
      }
      diffCtx.putImageData(diffImageData, 0, 0);

      return {
        status,
        changedPixels,
        totalPixels,
        diffRatio,
        diffPercent: Number((diffRatio * 100).toFixed(4)),
        withinNoiseFloor,
        sizeMismatch,
        unionWidth: width,
        unionHeight: height,
        baseDimensions: {
          width: baseImage.naturalWidth,
          height: baseImage.naturalHeight,
        },
        headDimensions: {
          width: headImage.naturalWidth,
          height: headImage.naturalHeight,
        },
        diffDataUrl: diffCanvas.toDataURL("image/png"),
      };
    },
    {
      baseB64: baseBase64,
      headB64: headBase64,
      tolerance: DIFF_SETTINGS.tolerance,
      noiseFloor: DIFF_SETTINGS.noiseFloor,
    }
  );

  const diffBase64 = result.diffDataUrl.split(",")[1] ?? "";
  return {
    ...result,
    diffBuffer: Buffer.from(diffBase64, "base64"),
  };
}

function parseArgs(argv) {
  const options = {
    head: null,
    base: null,
    out: "shots",
    headSha: null,
    baseSha: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--head") options.head = argv[++i];
    else if (arg === "--base") options.base = argv[++i];
    else if (arg === "--out") options.out = argv[++i];
    else if (arg === "--workers") options.workers = Number(argv[++i]);
    else if (arg === "--head-sha" || arg === "--commit") options.headSha = argv[++i];
    else if (arg === "--base-sha") options.baseSha = argv[++i];
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else if (!options.head) options.head = arg;
    else if (!options.base) options.base = arg;
    else if (options.out === "shots") options.out = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  options.head = options.head ?? "apps/web/dist";
  return options;
}

export async function captureAndCompareShots(options = {}) {
  const workers = options.workers ?? 1;
  if (!Number.isSafeInteger(workers) || workers < 1) {
    throw new Error("--workers must be a positive integer");
  }
  const headDir = resolve(options.head ?? "apps/web/dist");
  const outDir = resolve(options.out ?? "shots");
  const baseDirOption = options.base ? resolve(options.base) : null;
  const baseDir =
    baseDirOption && existsSync(baseDirOption) && statSync(baseDirOption).isDirectory()
      ? baseDirOption
      : null;
  const baseNote =
    !options.base
      ? "base dist not provided"
      : baseDir
        ? null
        : `base dist not found: ${baseDirOption}`;

  mkdirSync(outDir, { recursive: true });
  for (const sub of ["base", "head", "diff"]) {
    rmSync(resolve(outDir, sub), { recursive: true, force: true });
    mkdirSync(resolve(outDir, sub), { recursive: true });
  }

  let headServer = null;
  let baseServer = null;
  let browser = null;
  const shots = [];
  try {
    headServer = await startStaticServer(headDir);
    if (baseDir) baseServer = await startStaticServer(baseDir);

    const chromium = await loadChromium();
    browser = await chromium.launch({
      headless: true,
      args: [
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--font-render-hinting=none",
        "--force-color-profile=srgb",
      ],
    });
    const captureEntry = async (shot, diffPage) => {
      const viewport = VIEWPORTS[shot.viewport];
      const entry = {
        id: shot.id,
        route: shot.route,
        locale: shot.locale,
        viewport: {
          name: viewport.name,
          width: viewport.width,
          height: viewport.height,
        },
        status: "added",
        diffPercent: null,
        changedPixels: null,
        totalPixels: null,
        diffRatio: null,
        withinNoiseFloor: null,
        sizeMismatch: false,
        baseImage: null,
        headImage: `head/${shot.id}.png`,
        diffImage: null,
        baseDimensions: null,
        headDimensions: null,
        unionWidth: null,
        unionHeight: null,
        baseError: null,
      };

      const headPath = resolve(outDir, "head", `${shot.id}.png`);
      let headCaptured = null;
      try {
        headCaptured = await captureShot(browser, headServer.url, shot, headPath);
        entry.headDimensions = headCaptured.dimensions;
      } catch (err) {
        entry.status = "error";
        entry.error = `head capture failed: ${err.message}`;
        console.error(`${shot.id}: ${entry.error}`);
        entry.headImage = null;
        return entry;
      }

      if (!baseServer) {
        entry.status = "added";
        return entry;
      }

      const basePath = resolve(outDir, "base", `${shot.id}.png`);
      let baseCaptured = null;
      try {
        baseCaptured = await captureShot(browser, baseServer.url, shot, basePath);
        entry.baseDimensions = baseCaptured.dimensions;
        entry.baseImage = `base/${shot.id}.png`;
      } catch (err) {
        entry.baseError = `base capture failed: ${err.message}`;
        entry.status = "added";
        return entry;
      }

      const baseBuffer = readFileSync(basePath);
      const headBuffer = readFileSync(headPath);
      try {
        const diff = await computePixelDiff(diffPage, baseBuffer, headBuffer);
        const diffPath = resolve(outDir, "diff", `${shot.id}.png`);
        writeFileSync(diffPath, diff.diffBuffer);
        entry.diffImage = `diff/${shot.id}.png`;
        entry.status = diff.status;
        entry.diffPercent = diff.diffPercent;
        entry.changedPixels = diff.changedPixels;
        entry.totalPixels = diff.totalPixels;
        entry.diffRatio = Number(diff.diffRatio.toFixed(8));
        entry.withinNoiseFloor = diff.withinNoiseFloor;
        entry.sizeMismatch = diff.sizeMismatch;
        entry.unionWidth = diff.unionWidth;
        entry.unionHeight = diff.unionHeight;
      } catch (err) {
        entry.status = "error";
        entry.error = `pixel diff failed: ${err.message}`;
      }
      return entry;
    };

    // Preserve report order even when scenarios finish at different times.
    let nextShot = 0;
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(workers, SHOT_MATRIX.length) }, async () => {
        const diffPage = await browser.newPage();
        while (nextShot < SHOT_MATRIX.length) {
          const index = nextShot++;
          shots[index] = await captureEntry(SHOT_MATRIX[index], diffPage);
        }
      }),
    );
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
  } finally {
    const closeServer = async (server) => {
      if (!server) return;
      try {
        await server.close();
      } catch {
        // Swallow close errors so remaining resources still get released.
      }
    };
    if (browser) {
      try {
        await browser.close();
      } catch {
        // Ignore browser close failures to keep cleanup deterministic.
      }
    }
    await closeServer(headServer);
    await closeServer(baseServer);
  }

  const summary = {
    total: shots.length,
    changed: shots.filter((s) => s.status === "changed").length,
    unchanged: shots.filter((s) => s.status === "unchanged").length,
    added: shots.filter((s) => s.status === "added").length,
    removed: shots.filter((s) => s.status === "removed").length,
    error: shots.filter((s) => s.status === "error").length,
  };

  const compare = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    headCommit: options.headSha ?? null,
    baseCommit: options.baseSha ?? null,
    baseAvailable: Boolean(baseServer),
    baseNote,
    tolerance: DIFF_SETTINGS.tolerance,
    noiseFloor: DIFF_SETTINGS.noiseFloor,
    viewports: VIEWPORTS,
    shots,
    summary,
  };

  writeFileSync(resolve(outDir, "compare.json"), `${JSON.stringify(compare, null, 2)}\n`, "utf8");
  return compare;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isMainModule()) {
  const options = parseArgs(process.argv.slice(2));
  const compare = await captureAndCompareShots(options);
  console.log(
    `Captured ${compare.summary.total} shots (changed ${compare.summary.changed}, unchanged ${compare.summary.unchanged}, added ${compare.summary.added}, error ${compare.summary.error}) -> ${resolve(options.out)}`
  );
  if (compare.summary.error > 0) process.exitCode = 1;
}
