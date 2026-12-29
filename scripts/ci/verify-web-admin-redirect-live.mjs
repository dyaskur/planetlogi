import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { validateHttpsOrigin } from "./validate-admin-deploy.mjs";

const REDIRECT_CASES = [
  { path: "/en/admin?review=live&token=strip", locale: "en" },
  { path: "/en/admin/schools?review=live&next=/evil", locale: "en" },
  { path: "/id/admin?review=live&token=strip", locale: "id" },
  { path: "/id/admin/schools?review=live&next=/evil", locale: "id" },
];

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function fetchWithRetry(url, init, fetchImpl, maxAttempts, retryDelayMs) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetchImpl(url, { ...init, redirect: "manual" });
      if (attempt < maxAttempts && (res.status >= 500 || res.status === 404)) {
        lastError = new Error(`Transient HTTP ${res.status} for ${url}`);
        await sleep(retryDelayMs);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await sleep(retryDelayMs);
        continue;
      }
    }
  }
  throw lastError ?? new Error(`Failed to fetch ${url}`);
}

export async function verifyLiveAdminRedirects({
  webBaseUrl,
  expectedAdminOrigin,
  fetchImpl = fetch,
  maxAttempts = 8,
  retryDelayMs = 3000,
}) {
  const normalizedWeb = validateHttpsOrigin(webBaseUrl, "WEB_BASE_URL");
  const normalizedAdmin = validateHttpsOrigin(expectedAdminOrigin, "EXPECTED_ADMIN_ORIGIN");
  if (normalizedWeb.toLowerCase() === normalizedAdmin.toLowerCase()) {
    throw new Error("WEB_BASE_URL and EXPECTED_ADMIN_ORIGIN must differ");
  }

  for (const { path, locale } of REDIRECT_CASES) {
    const url = `${normalizedWeb}${path}`;
    const res = await fetchWithRetry(url, { method: "GET" }, fetchImpl, maxAttempts, retryDelayMs);
    if (res.status !== 302) {
      throw new Error(`Expected HTTP 302 for ${path}, got ${res.status}`);
    }
    const expectedLocation = `${normalizedAdmin}/${locale}#`;
    const actualLocation = res.headers.get("location") ?? "";
    if (actualLocation !== expectedLocation) {
      throw new Error(
        `Unexpected Location for ${path}: expected "${expectedLocation}", got "${actualLocation}"`
      );
    }
    const cacheControl = (res.headers.get("cache-control") ?? "").toLowerCase();
    if (!cacheControl.includes("no-store")) {
      throw new Error(`Expected Cache-Control containing no-store for ${path}, got "${cacheControl}"`);
    }
    const referrerPolicy = (res.headers.get("referrer-policy") ?? "").toLowerCase();
    if (!referrerPolicy.includes("no-referrer")) {
      throw new Error(
        `Expected Referrer-Policy containing no-referrer for ${path}, got "${referrerPolicy}"`
      );
    }
    const robots = (res.headers.get("x-robots-tag") ?? "").toLowerCase();
    if (!robots.includes("noindex")) {
      throw new Error(`Expected X-Robots-Tag containing noindex for ${path}, got "${robots}"`);
    }
  }

  const postRes = await fetchWithRetry(
    `${normalizedWeb}/en/admin?review=live`,
    { method: "POST" },
    fetchImpl,
    maxAttempts,
    retryDelayMs
  );
  if (postRes.status !== 405) {
    throw new Error(`Expected HTTP 405 for POST /en/admin?review=live, got ${postRes.status}`);
  }

  return { webBaseUrl: normalizedWeb, expectedAdminOrigin: normalizedAdmin, checked: REDIRECT_CASES.length + 1 };
}

async function main() {
  const result = await verifyLiveAdminRedirects({
    webBaseUrl: process.env.WEB_BASE_URL,
    expectedAdminOrigin: process.env.EXPECTED_ADMIN_ORIGIN,
  });
  console.log(
    `Verified ${result.checked} live /admin edge redirect checks on ${result.webBaseUrl} -> ${result.expectedAdminOrigin}`
  );
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  await main();
}
