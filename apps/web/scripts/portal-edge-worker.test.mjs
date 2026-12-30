import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPortalEdgeWorkerSource,
  buildPortalRoutesJson,
} from "./portal-edge-worker.mjs";

async function loadWorker(options) {
  const source = buildPortalEdgeWorkerSource(options);
  const encoded = Buffer.from(source, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

test("buildPortalRoutesJson always includes /api/* and adds admin redirects only when requested", () => {
  assert.deepEqual(buildPortalRoutesJson({ portal: "student" }), {
    version: 1,
    include: ["/api/*"],
    exclude: [],
  });
  assert.deepEqual(
    buildPortalRoutesJson({ portal: "public", includeAdminRedirects: true }),
    {
      version: 1,
      include: ["/api/*", "/en/admin", "/en/admin/*", "/id/admin", "/id/admin/*"],
      exclude: [],
    }
  );
});

test("buildPortalEdgeWorkerSource rejects invalid origins and identical prod/preview upstreams", () => {
  assert.throws(
    () =>
      buildPortalEdgeWorkerSource({
        portal: "student",
        prodApiUpstreamOrigin: "http://api.planetlogi.example",
      }),
    /https:\/\//
  );
  assert.throws(
    () =>
      buildPortalEdgeWorkerSource({
        portal: "parent",
        prodApiUpstreamOrigin: "https://api.planetlogi.example",
        previewApiUpstreamOrigin: "https://API.PLANETLOGI.EXAMPLE:443",
      }),
    /must differ/
  );
});

test("generated worker proxies prod and preview upstreams, preserves Set-Cookie, and fails closed", async () => {
  const worker = await loadWorker({
    portal: "parent",
    prodApiUpstreamOrigin: "https://api.planetlogi.example",
    previewApiUpstreamOrigin: "https://staging-api.planetlogi.example",
    expectedOrigin: "https://parent.planetlogi.example",
  });

  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url, init });
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    });
    headers.append("Set-Cookie", "pl_access=a1; Path=/; HttpOnly; SameSite=Lax");
    headers.append("Set-Cookie", "pl_refresh=r1; Path=/api/v1/auth; HttpOnly; SameSite=Lax");
    return new Response('{"ok":true}', { status: 200, headers });
  };

  // Production GET
  const prodRes = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/auth/me", {
      headers: { Cookie: "pl_access=old" },
    }),
    {},
    fakeFetch
  );
  assert.equal(prodRes.status, 200);
  assert.equal(seen[0].url, "https://api.planetlogi.example/api/v1/auth/me");
  assert.equal(prodRes.headers.get("cache-control"), "no-store, private");
  assert.equal(prodRes.headers.get("access-control-allow-origin"), null);
  assert.equal(prodRes.headers.getSetCookie().length, 2);

  // Preview hostname automatically routes to preview upstream
  const prevRes = await worker.handlePortalEdgeRequest(
    new Request("https://pr-42.planetlogi-parent.pages.dev/api/v1/parent/overview?locale=en"),
    { CF_PAGES_BRANCH: "pr-42" },
    fakeFetch
  );
  assert.equal(prevRes.status, 200);
  assert.equal(
    seen[1].url,
    "https://staging-api.planetlogi.example/api/v1/parent/overview?locale=en"
  );

  // Fail closed when preview upstream is missing or equals prod
  const unconfigured = await loadWorker({ portal: "student" });
  const missingProd = await unconfigured.handlePortalEdgeRequest(
    new Request("https://learn.planetlogi.example/api/v1/auth/me"),
    {},
    fakeFetch
  );
  assert.equal(missingProd.status, 503);

  const missingPreview = await worker.handlePortalEdgeRequest(
    new Request("https://pr-42.planetlogi-parent.pages.dev/api/v1/auth/me"),
    { PARENT_PREVIEW_API_UPSTREAM_ORIGIN: "" },
    fakeFetch
  );
  assert.equal(missingPreview.status, 503);

  const samePreview = await worker.handlePortalEdgeRequest(
    new Request("https://pr-42.planetlogi-parent.pages.dev/api/v1/auth/me"),
    { PARENT_PREVIEW_API_UPSTREAM_ORIGIN: "https://api.planetlogi.example" },
    fakeFetch
  );
  assert.equal(samePreview.status, 503);

  // Security guards: cross-origin, cross-site mutation, missing origin/fetch-site, traversal
  const crossOrigin = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/auth/logout", {
      method: "POST",
      headers: { Origin: "https://learn.planetlogi.example" },
    }),
    {},
    fakeFetch
  );
  assert.equal(crossOrigin.status, 403);

  const crossSite = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/auth/logout", {
      method: "POST",
      headers: { "Sec-Fetch-Site": "cross-site" },
    }),
    {},
    fakeFetch
  );
  assert.equal(crossSite.status, 403);

  const missingHeaders = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/auth/logout", {
      method: "POST",
    }),
    {},
    fakeFetch
  );
  assert.equal(missingHeaders.status, 403);

  const rawTraversal = await worker.handlePortalEdgeRequest(
    {
      url: "https://parent.planetlogi.example/api/v1/%2e%2e/secret",
      method: "GET",
      headers: new Headers(),
      body: null,
    },
    {},
    fakeFetch
  );
  assert.equal(rawTraversal.status, 400);

  const encodedSlashTraversal = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/%2e%2e%2f%2e%2e%2fsecret"),
    {},
    fakeFetch
  );
  assert.equal(encodedSlashTraversal.status, 400);
});

test("public worker combines admin redirects (strip query, # fragment, 405 POST) with /api/* proxy", async () => {
  const worker = await loadWorker({
    portal: "public",
    prodApiUpstreamOrigin: "https://api.planetlogi.example",
    previewApiUpstreamOrigin: "https://staging-api.planetlogi.example",
    adminRedirectOrigin: "https://admin.planetlogi.example",
    expectedOrigin: "https://planetlogi.example",
  });

  const redirectRes = await worker.handlePortalEdgeRequest(
    new Request("https://planetlogi.example/id/admin/schools?token=secret"),
    {},
    async () => {
      throw new Error("should not proxy admin redirect");
    }
  );
  assert.equal(redirectRes.status, 302);
  assert.equal(redirectRes.headers.get("location"), "https://admin.planetlogi.example/id#");
  assert.equal(redirectRes.headers.get("referrer-policy"), "no-referrer");
  assert.equal(redirectRes.headers.get("cache-control"), "no-store");

  const postRedirect = await worker.handlePortalEdgeRequest(
    new Request("https://planetlogi.example/en/admin", { method: "POST" }),
    {},
    async () => {
      throw new Error("should not proxy admin redirect");
    }
  );
  assert.equal(postRedirect.status, 405);
  assert.equal(postRedirect.headers.get("allow"), "GET, HEAD");

  const pricingRes = await worker.handlePortalEdgeRequest(
    new Request("https://planetlogi.example/api/v1/billing/plans?locale=en"),
    {},
    async (url) => {
      assert.equal(url, "https://api.planetlogi.example/api/v1/billing/plans?locale=en");
      return new Response('{"plans":[]}', { status: 200 });
    }
  );
  assert.equal(pricingRes.status, 200);
});

test("rejects raw API traversal before redirect dispatch or ASSETS.fetch fallback", async () => {
  const worker = await loadWorker({
    portal: "public",
    prodApiUpstreamOrigin: "https://api.planetlogi.example",
    previewApiUpstreamOrigin: "https://staging-api.planetlogi.example",
    adminRedirectOrigin: "https://admin.planetlogi.example",
    expectedOrigin: "https://planetlogi.example",
  });

  const env = {
    ASSETS: {
      fetch: async () => {
        throw new Error("should not reach ASSETS.fetch");
      },
    },
  };
  const failFetch = async () => {
    throw new Error("should not reach upstream fetch");
  };

  for (const rawUrl of [
    "https://learn.planetlogi.yaskur.net/api/%2e%2e/x",
    "https://learn.planetlogi.yaskur.net/api/../x",
    "https://learn.planetlogi.yaskur.net/api%2f..%2fx",
    "https://planetlogi.example/api/%2e%2e/en/admin",
  ]) {
    const res = await worker.handlePortalEdgeRequest(
      {
        url: rawUrl,
        method: "GET",
        headers: new Headers(),
        body: null,
      },
      env,
      failFetch
    );
    assert.equal(res.status, 400, `expected 400 for ${rawUrl}`);
  }
});

test("blocks cross-site/same-site reads, strips CORS headers, and isolates digest unsubscribe", async () => {
  const worker = await loadWorker({
    portal: "parent",
    prodApiUpstreamOrigin: "https://api.planetlogi.example",
    previewApiUpstreamOrigin: "https://staging-api.planetlogi.example",
    expectedOrigin: "https://parent.planetlogi.example",
  });

  const captured = [];
  const fakeFetch = async (url, init) => {
    captured.push({ url, init });
    return new Response('{"ok":true}', {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "https://learn.planetlogi.example",
        "Access-Control-Allow-Credentials": "true",
      },
    });
  };

  // Sibling subdomain (same-site) and cross-site GET reads are rejected with 403.
  for (const fetchSite of ["same-site", "cross-site"]) {
    const res = await worker.handlePortalEdgeRequest(
      new Request("https://parent.planetlogi.example/api/v1/parent/overview", {
        headers: { "Sec-Fetch-Site": fetchSite, Cookie: "pl_access=secret" },
      }),
      {},
      fakeFetch
    );
    assert.equal(res.status, 403, `expected 403 for Sec-Fetch-Site: ${fetchSite}`);
  }
  assert.equal(captured.length, 0);

  // Same-origin read succeeds and strips all Access-Control-* headers.
  const okRead = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/parent/overview", {
      headers: { "Sec-Fetch-Site": "same-origin" },
    }),
    {},
    fakeFetch
  );
  assert.equal(okRead.status, 200);
  assert.equal(okRead.headers.get("access-control-allow-origin"), null);
  assert.equal(okRead.headers.get("access-control-allow-credentials"), null);

  // Unsubscribe GET from webmail (cross-site) strips Cookie/Authorization.
  const unsubGet = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/parent/digest/unsubscribe?token=abc", {
      headers: {
        "Sec-Fetch-Site": "cross-site",
        Cookie: "pl_access=should-strip",
        Authorization: "Bearer should-strip",
      },
    }),
    {},
    fakeFetch
  );
  assert.equal(unsubGet.status, 200);
  assert.equal(captured[1].init.headers.get("cookie"), null);
  assert.equal(captured[1].init.headers.get("authorization"), null);

  // RFC 8058 1-click POST without Origin/Sec-Fetch-Site works and strips auth headers.
  const unsubPost = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/parent/digest/unsubscribe?token=abc", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: "pl_access=should-strip",
      },
      body: "List-Unsubscribe=One-Click",
    }),
    {},
    fakeFetch
  );
  assert.equal(unsubPost.status, 200);
  assert.equal(captured[2].init.headers.get("cookie"), null);

  // Confirmation form POST with Origin: null (from Referrer-Policy: no-referrer) succeeds and strips auth headers.
  const unsubNullOrigin = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/parent/digest/unsubscribe?token=abc", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "null",
        Cookie: "pl_access=should-strip",
        Authorization: "Bearer should-strip",
      },
      body: "List-Unsubscribe=One-Click",
    }),
    {},
    fakeFetch
  );
  assert.equal(unsubNullOrigin.status, 200);
  assert.equal(captured[3].init.headers.get("cookie"), null);
  assert.equal(captured[3].init.headers.get("authorization"), null);

  // Origin: null remains blocked (403) on every other API route.
  const overviewNullOrigin = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/parent/overview", {
      method: "POST",
      headers: { Origin: "null", Cookie: "pl_access=secret" },
    }),
    {},
    fakeFetch
  );
  assert.equal(overviewNullOrigin.status, 403);

  // Mismatched non-null Origin on unsubscribe is still blocked (403).
  const unsubCrossOrigin = await worker.handlePortalEdgeRequest(
    new Request("https://parent.planetlogi.example/api/v1/parent/digest/unsubscribe?token=abc", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    }),
    {},
    fakeFetch
  );
  assert.equal(unsubCrossOrigin.status, 403);
});
