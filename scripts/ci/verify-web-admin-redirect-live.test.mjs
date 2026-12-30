import assert from "node:assert/strict";
import test from "node:test";
import { verifyLiveAdminRedirects } from "./verify-web-admin-redirect-live.mjs";

function makeRedirectResponse(location, status = 302, extra = {}) {
  return new Response(null, {
    status,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      ...extra,
    },
  });
}

test("verifyLiveAdminRedirects passes when query strings and fragments are stripped and POST returns 405", async () => {
  const calls = [];
  const res = await verifyLiveAdminRedirects({
    webBaseUrl: "https://pr-282.planetlogi.pages.dev",
    expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
    retryDelayMs: 0,
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method, redirect: init?.redirect });
      if (init?.method === "POST") {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      const locale = new URL(url).pathname.startsWith("/id/") ? "id" : "en";
      return makeRedirectResponse(`https://admin.planetlogi.yaskur.net/${locale}#`);
    },
  });
  assert.equal(res.checked, 5);
  assert.equal(calls.length, 5);
  assert.ok(calls.every((c) => c.redirect === "manual"));
});

test("verifyLiveAdminRedirects rejects leaked query strings, missing fragment, and wrong status", async () => {
  await assert.rejects(
    () =>
      verifyLiveAdminRedirects({
        webBaseUrl: "https://pr-282.planetlogi.pages.dev",
        expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
        retryDelayMs: 0,
        fetchImpl: async () =>
          makeRedirectResponse("https://admin.planetlogi.yaskur.net/en?review=live"),
      }),
    /Unexpected Location/
  );

  await assert.rejects(
    () =>
      verifyLiveAdminRedirects({
        webBaseUrl: "https://pr-282.planetlogi.pages.dev",
        expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
        retryDelayMs: 0,
        fetchImpl: async () =>
          makeRedirectResponse("https://admin.planetlogi.yaskur.net/en"),
      }),
    /Unexpected Location/
  );

  await assert.rejects(
    () =>
      verifyLiveAdminRedirects({
        webBaseUrl: "https://pr-282.planetlogi.pages.dev",
        expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
        retryDelayMs: 0,
        maxAttempts: 1,
        fetchImpl: async () => new Response(null, { status: 200 }),
      }),
    /Expected HTTP 302/
  );

  await assert.rejects(
    () =>
      verifyLiveAdminRedirects({
        webBaseUrl: "https://pr-282.planetlogi.pages.dev",
        expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
        retryDelayMs: 0,
        fetchImpl: async () =>
          makeRedirectResponse("https://admin.planetlogi.yaskur.net/en#", 302, {
            "Referrer-Policy": "no-referrer-when-downgrade",
          }),
      }),
    /Expected exact Referrer-Policy "no-referrer"/
  );
});

test("verifyLiveAdminRedirects retries transient 502 responses before succeeding", async () => {
  let firstCallAttempts = 0;
  const res = await verifyLiveAdminRedirects({
    webBaseUrl: "https://pr-282.planetlogi.pages.dev",
    expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
    retryDelayMs: 0,
    maxAttempts: 3,
    fetchImpl: async (url, init) => {
      if (init?.method === "POST") {
        return new Response(null, { status: 405 });
      }
      if (url.includes("/en/admin?") && firstCallAttempts < 2) {
        firstCallAttempts += 1;
        return new Response(null, { status: 502 });
      }
      const locale = new URL(url).pathname.startsWith("/id/") ? "id" : "en";
      return makeRedirectResponse(`https://admin.planetlogi.yaskur.net/${locale}#`);
    },
  });
  assert.equal(firstCallAttempts, 2);
  assert.equal(res.checked, 5);
});

test("verifyLiveAdminRedirects parses Cache-Control directives with quote awareness", async () => {
  for (const badCacheControl of [
    'private="x, no-store, y"',
    'private="x, \\"no-store\\", y"',
    'no-store="foo"',
    'private="x, no-store',
  ]) {
    await assert.rejects(
      () =>
        verifyLiveAdminRedirects({
          webBaseUrl: "https://pr-282.planetlogi.pages.dev",
          expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
          retryDelayMs: 0,
          fetchImpl: async () =>
            makeRedirectResponse("https://admin.planetlogi.yaskur.net/en#", 302, {
              "Cache-Control": badCacheControl,
            }),
        }),
      /Expected Cache-Control containing no-store directive/,
      `expected rejection for Cache-Control: ${badCacheControl}`
    );
  }

  const res = await verifyLiveAdminRedirects({
    webBaseUrl: "https://pr-282.planetlogi.pages.dev",
    expectedAdminOrigin: "https://admin.planetlogi.yaskur.net",
    retryDelayMs: 0,
    fetchImpl: async (url, init) => {
      if (init?.method === "POST") {
        return new Response(null, { status: 405 });
      }
      const locale = new URL(url).pathname.startsWith("/id/") ? "id" : "en";
      return makeRedirectResponse(`https://admin.planetlogi.yaskur.net/${locale}#`, 302, {
        "Cache-Control": 'private="x, y", no-store',
      });
    },
  });
  assert.equal(res.checked, 5);
});
