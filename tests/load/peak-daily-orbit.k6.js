import http from "k6/http";
import { check, fail, sleep } from "k6";

// PlanetLogi Peak Daily Orbit (19:00-21:00) + Leaderboard Storm Load Test (P5-QA-02).
//
// HONESTY NOTE: This script is a representative authenticated student workload for
// staging/soak validation, NOT a local mock smoke test and NOT proof of production
// 5,000-student capacity. A real 5,000-CCU acceptance run requires dedicated staging
// infrastructure with seeded synthetic student accounts, production-sized PostgreSQL/Redis,
// a multi-node API deployment, and monitoring enabled. Defaults are intentionally small
// (VUS=25) so local smoke runs do not claim peak launch volume.
//
// Staging 5k example (run only against dedicated staging targeting the 19:00-21:00 WIB
// peak-traffic window, with sessions valid for the run — e.g. a staging JWT access TTL
// longer than setup + run):
//   docker run --rm -i --network=<staging-network> -e BASE_URL=http://api:8080 \
//     -e VUS=5000 -e DURATION=30m -e RAMP_UP=3m -e SETUP_TIMEOUT=5m \
//     -e LOAD_TEST_ACCOUNTS="load-student-0001,..." -e LOAD_TEST_PASSWORD="..." \
//     grafana/k6:0.55.0 run - < tests/load/peak-daily-orbit.k6.js
//
// `SETUP_TIMEOUT` bounds the sequential login/setup phase (default "5m"); choose a value
// that fits the account count and ensure the staging session lifetime covers setup + run.
// `SMOKE_MODE=true` explicitly opts into reusing fewer accounts than VUS for local smoke
// runs. Student-capacity acceptance mode (SMOKE_MODE not "true") requires at least VUS
// unique configured accounts and at least VUS distinct authenticated `user.id` values.
//
// Expected status handling: every request in this script expects HTTP 200. Real 4xx/5xx
// responses (including 401/403/503) are counted as failed requests and FAIL the gate; no
// negative tests are hidden with expected-status allowlists.

const BASE_URL = (__ENV.BASE_URL || __ENV.API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
const VUS = Number(__ENV.VUS || 25);
const DURATION = __ENV.DURATION || "2m";
const RAMP_UP = __ENV.RAMP_UP || "30s";
const THINK_TIME = Number(__ENV.THINK_TIME || 1);
const P95_MS = Number(__ENV.EXPECTED_P95_MS || 250);
const LOAD_TEST_ACCOUNTS = (__ENV.LOAD_TEST_ACCOUNTS || "pilot1")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const LOAD_TEST_PASSWORD = __ENV.LOAD_TEST_PASSWORD || "planet123";
const SMOKE_MODE = __ENV.SMOKE_MODE === "true";

if (!Number.isFinite(VUS) || VUS < 1) {
  throw new Error("VUS must be a positive number");
}
if (!Number.isFinite(THINK_TIME) || THINK_TIME < 0) {
  throw new Error("THINK_TIME must be zero or positive");
}
if (!Number.isFinite(P95_MS) || P95_MS <= 0) {
  throw new Error("EXPECTED_P95_MS must be a positive number");
}
if (LOAD_TEST_ACCOUNTS.length === 0) {
  throw new Error("LOAD_TEST_ACCOUNTS must contain at least one synthetic student account");
}
http.setResponseCallback(http.expectedStatuses(200));

export const options = {
  setupTimeout: __ENV.SETUP_TIMEOUT || "5m",
  scenarios: {
    peak_daily_orbit: {
      executor: "ramping-vus",
      exec: "studentWorkload",
      startVUs: Math.min(50, VUS),
      stages: [
        { duration: RAMP_UP, target: VUS },
        { duration: DURATION, target: VUS },
        { duration: "15s", target: 0 },
      ],
      gracefulRampDown: "15s",
      tags: { workload: "authenticated_representative_student" },
    },
  },
  thresholds: {
    checks: ["rate>0.99"],
    http_req_failed: ["rate<0.01"],
    http_req_duration: [`p(95)<${P95_MS}`],
  },
};

function extractAccessToken(response) {
  const cookies = response.cookies && response.cookies.pl_access;
  if (Array.isArray(cookies) && cookies.length > 0 && cookies[0].value) {
    return cookies[0].value;
  }
  const setCookie = response.headers["Set-Cookie"] || response.headers["set-cookie"] || "";
  const entries = Array.isArray(setCookie) ? setCookie : String(setCookie).split(/,(?=\s*pl_access=)/);
  for (const entry of entries) {
    const match = /(?:^|,\s*)pl_access=([^;]+)/.exec(String(entry));
    if (match) {
      return match[1];
    }
  }
  return "";
}

export function setup() {
  if (!SMOKE_MODE && LOAD_TEST_ACCOUNTS.length < VUS) {
    fail(
      `LOAD_TEST_ACCOUNTS has ${LOAD_TEST_ACCOUNTS.length} account(s) but VUS=${VUS}; ` +
        "student-capacity acceptance mode requires at least one unique synthetic account per VU " +
        '(set SMOKE_MODE=true only for local smoke runs that intentionally reuse accounts)'
    );
  }
  if (!SMOKE_MODE && new Set(LOAD_TEST_ACCOUNTS).size !== LOAD_TEST_ACCOUNTS.length) {
    fail(
      "LOAD_TEST_ACCOUNTS contains duplicate account identifiers; " +
        "student-capacity acceptance mode requires unique accounts (set SMOKE_MODE=true for smoke reuse)"
    );
  }
  const sessions = [];
  for (const identifier of LOAD_TEST_ACCOUNTS) {
    const login = http.post(
      `${BASE_URL}/api/v1/auth/login`,
      JSON.stringify({ identifier, password: LOAD_TEST_PASSWORD }),
      {
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        tags: { name: "POST /api/v1/auth/login", phase: "setup" },
      }
    );
    if (login.status !== 200) {
      fail(
        `setup login failed for synthetic account ${identifier}: status=${login.status} ` +
          `(ensure seeded staging accounts are used; real 4xx/5xx errors must fail the gate)`
      );
    }
    const token = extractAccessToken(login);
    if (!token) {
      fail(`setup login for ${identifier} returned no pl_access session token`);
    }
    let loginBody;
    try {
      loginBody = login.json();
    } catch (err) {
      fail(`setup login for ${identifier} returned invalid JSON: ${err}`);
    }
    const user = loginBody && loginBody.user;
    const userId = user && user.id;
    if (typeof userId !== "string" || userId.trim() === "") {
      fail(`setup login for ${identifier} returned no authenticated user.id`);
    }
    sessions.push({ identifier, token, userId });
  }
  const seenUserIds = new Set();
  for (const session of sessions) {
    if (!SMOKE_MODE && seenUserIds.has(session.userId)) {
      fail(
        `setup authenticated duplicate student identity ${session.userId} for multiple accounts; ` +
          "student-capacity acceptance mode requires unique authenticated accounts"
      );
    }
    seenUserIds.add(session.userId);
  }
  if (!SMOKE_MODE && seenUserIds.size < VUS) {
    fail(
      `setup authenticated only ${seenUserIds.size} distinct student identity(ies) for VUS=${VUS}; ` +
        "student-capacity acceptance mode requires at least one unique authenticated student per VU " +
        '(set SMOKE_MODE=true only for local smoke runs that intentionally reuse accounts)'
    );
  }
  return { sessions };
}

export function studentWorkload(data) {
  const session = data.sessions[(__VU - 1) % data.sessions.length];
  const headers = {
    Authorization: `Bearer ${session.token}`,
    Accept: "application/json",
  };
  const common = { headers, tags: { account: session.identifier } };

  const me = http.get(`${BASE_URL}/api/v1/auth/me?locale=id`, {
    ...common,
    tags: { ...common.tags, name: "GET /api/v1/auth/me" },
  });
  check(me, { "auth/me 200": (r) => r.status === 200 });

  const orbit = http.get(`${BASE_URL}/api/v1/daily-orbit/today?locale=id`, {
    ...common,
    tags: { ...common.tags, name: "GET /api/v1/daily-orbit/today" },
  });
  check(orbit, { "daily-orbit/today 200": (r) => r.status === 200 });

  const hub = http.get(`${BASE_URL}/api/v1/brain-galaxy/hub?locale=id`, {
    ...common,
    tags: { ...common.tags, name: "GET /api/v1/brain-galaxy/hub" },
  });
  check(hub, {
    "brain-galaxy/hub 200": (r) => r.status === 200,
    // GET /hub returns 200 with isOpen=false outside operating hours; closed-hours
    // 403 enforcement applies to game entry, not this GET. Run during the
    // 19:00-21:00 WIB peak-traffic target window for representative load.
  });

  const leaderboard = http.get(
    `${BASE_URL}/api/v1/leaderboards/HERO_OF_DAY?scope=NATIONAL&viewMode=TOP50&locale=id`,
    {
      ...common,
      tags: { ...common.tags, name: "GET /api/v1/leaderboards/{challenge}" },
    }
  );
  check(leaderboard, {
    "leaderboard 200": (r) => r.status === 200,
    "leaderboard under 250ms": (r) => r.status === 200 && r.timings.duration < 250,
  });

  const stories = http.get(`${BASE_URL}/api/v1/stories/planets?locale=id`, {
    ...common,
    tags: { ...common.tags, name: "GET /api/v1/stories/planets" },
  });
  check(stories, { "stories/planets 200": (r) => r.status === 200 });

  sleep(THINK_TIME);
}
