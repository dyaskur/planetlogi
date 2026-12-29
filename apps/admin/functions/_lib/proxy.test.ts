import { describe, expect, it, vi } from "vitest";
import {
  MAX_PROXY_REQUEST_BYTES,
  handleAdminApiProxy,
  isPreviewDeployment,
  parseUpstreamOrigin,
  resolveUpstreamOrigin,
  type AdminProxyEnv,
} from "./proxy";

const PROD_ENV: AdminProxyEnv = {
  ADMIN_API_UPSTREAM_ORIGIN: "https://api.yaskur.net",
  ADMIN_PREVIEW_API_UPSTREAM_ORIGIN: "https://api-staging.yaskur.net",
  ADMIN_EXPECTED_ORIGIN: "https://admin.planetlogi.yaskur.net",
  CF_PAGES_BRANCH: "main",
};

describe("admin Pages Function /api/* proxy", () => {
  it("validates exact HTTPS upstream origins and rejects credentials, paths, queries, and HTTP", () => {
    expect(parseUpstreamOrigin("https://api.yaskur.net")).toBe("https://api.yaskur.net");
    expect(parseUpstreamOrigin("https://api.yaskur.net/")).toBe("https://api.yaskur.net");
    expect(parseUpstreamOrigin("https://api.yaskur.net/api")).toBeNull();
    expect(parseUpstreamOrigin("https://api.yaskur.net?foo=1")).toBeNull();
    expect(parseUpstreamOrigin("https://api.yaskur.net#frag")).toBeNull();
    expect(parseUpstreamOrigin("https://user:pass@api.yaskur.net")).toBeNull();
    expect(parseUpstreamOrigin("https:prod.example.test")).toBeNull();
    expect(parseUpstreamOrigin("https://prod.example.test/dir/..")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test.")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test.:443")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test//")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test:")).toBeNull();
    expect(parseUpstreamOrigin("https://api%2eexample.test")).toBeNull();
    expect(parseUpstreamOrigin(" https://api.example.test")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test\r\n")).toBeNull();
    expect(parseUpstreamOrigin("\thttps://api.example.test")).toBeNull();
    expect(parseUpstreamOrigin("https://192.0.2.1.:443")).toBeNull();
    expect(parseUpstreamOrigin("https://192.0.2.1.")).toBeNull();
    expect(parseUpstreamOrigin("https://api..example.test")).toBeNull();
    expect(parseUpstreamOrigin("https://.api.example.test")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test:0443")).toBeNull();
    expect(parseUpstreamOrigin("https://api.example.test:0")).toBeNull();
    expect(parseUpstreamOrigin("http://api.yaskur.net")).toBeNull();
    expect(parseUpstreamOrigin("http://127.0.0.1:8080", false)).toBeNull();
    expect(parseUpstreamOrigin("http://127.0.0.1:8080", true)).toBe("http://127.0.0.1:8080");
    expect(parseUpstreamOrigin("http://evil.example:8080", true)).toBeNull();
  });

  it("isolates preview deployments and fails closed if preview upstream is missing or equals prod", () => {
    const previewUrl = new URL("https://pr-279.planetlogi-admin.pages.dev/api/v1/auth/me");
    expect(isPreviewDeployment(previewUrl, { ADMIN_EXPECTED_ORIGIN: "https://admin.planetlogi.yaskur.net" })).toBe(true);
    expect(isPreviewDeployment(new URL("https://admin.planetlogi.yaskur.net/api/v1/auth/me"), PROD_ENV)).toBe(false);

    const missingProdOnPreview = resolveUpstreamOrigin(previewUrl, {
      ADMIN_PREVIEW_API_UPSTREAM_ORIGIN: "https://api-staging.yaskur.net",
      CF_PAGES_BRANCH: "pr-279",
    });
    expect(missingProdOnPreview).toEqual({
      ok: false,
      status: 503,
      detail: "production API upstream origin must be configured for preview isolation verification",
    });

    const malformedProdOnPreview = resolveUpstreamOrigin(previewUrl, {
      ADMIN_API_UPSTREAM_ORIGIN: "http://api.yaskur.net",
      ADMIN_PREVIEW_API_UPSTREAM_ORIGIN: "https://api-staging.yaskur.net",
      CF_PAGES_BRANCH: "pr-279",
    });
    expect(malformedProdOnPreview).toEqual({
      ok: false,
      status: 503,
      detail: "production API upstream origin must be configured for preview isolation verification",
    });

    for (const badProd of [
      "https:prod.example.test",
      "https://prod.example.test/dir/..",
      "https://api.example.test.",
      "https://api.example.test.:443",
      "https://api.example.test//",
      "https://api.example.test:",
      "https://api%2eexample.test",
      " https://api.example.test",
      "https://api.example.test\r\n",
      "\thttps://api.example.test",
      "https://192.0.2.1.:443",
      "https://192.0.2.1.",
      "https://api..example.test",
      "https://.api.example.test",
      "https://api.example.test:0443",
      "https://api.example.test:0",
    ]) {
      expect(
        resolveUpstreamOrigin(previewUrl, {
          ADMIN_API_UPSTREAM_ORIGIN: badProd,
          ADMIN_PREVIEW_API_UPSTREAM_ORIGIN: "https://api-staging.yaskur.net",
          CF_PAGES_BRANCH: "pr-279",
        }),
        `bad prod origin ${badProd}`
      ).toEqual({
        ok: false,
        status: 503,
        detail: "production API upstream origin must be configured for preview isolation verification",
      });
    }

    const trailingDotPreview = resolveUpstreamOrigin(previewUrl, {
      ADMIN_API_UPSTREAM_ORIGIN: "https://api.example.test",
      ADMIN_PREVIEW_API_UPSTREAM_ORIGIN: "https://api.example.test.",
      CF_PAGES_BRANCH: "pr-279",
    });
    expect(trailingDotPreview).toEqual({
      ok: false,
      status: 503,
      detail: "preview API upstream origin is not configured",
    });

    const missingPreview = resolveUpstreamOrigin(previewUrl, {
      ADMIN_API_UPSTREAM_ORIGIN: "https://api.yaskur.net",
      CF_PAGES_BRANCH: "pr-279",
    });
    expect(missingPreview).toEqual({
      ok: false,
      status: 503,
      detail: "preview API upstream origin is not configured",
    });

    const sharedWithProd = resolveUpstreamOrigin(previewUrl, {
      ADMIN_API_UPSTREAM_ORIGIN: "https://api.yaskur.net",
      ADMIN_PREVIEW_API_UPSTREAM_ORIGIN: "https://API.YASKUR.NET/",
      CF_PAGES_BRANCH: "pr-279",
    });
    expect(sharedWithProd).toEqual({
      ok: false,
      status: 503,
      detail: "preview API upstream must be isolated from production",
    });

    const isolatedPreview = resolveUpstreamOrigin(previewUrl, {
      ...PROD_ENV,
      CF_PAGES_BRANCH: "pr-279",
    });
    expect(isolatedPreview).toEqual({
      ok: true,
      upstreamOrigin: "https://api-staging.yaskur.net",
      preview: true,
    });
  });

  it("fails closed when configured ADMIN_EXPECTED_ORIGIN is malformed or host is default .pages.dev", async () => {
    const defaultPagesUrl = new URL("https://planetlogi-admin.pages.dev/api/v1/auth/me");
    const trailingDotPagesUrl = new URL("https://planetlogi-admin.pages.dev./api/v1/auth/me");
    const prodHostUrl = new URL("https://admin.planetlogi.yaskur.net/api/v1/auth/me");

    const validExpectedEnv: AdminProxyEnv = {
      ADMIN_API_UPSTREAM_ORIGIN: "https://api.yaskur.net",
      ADMIN_EXPECTED_ORIGIN: "https://admin.planetlogi.yaskur.net",
      CF_PAGES_BRANCH: "main",
    };
    expect(isPreviewDeployment(defaultPagesUrl, validExpectedEnv)).toBe(true);
    expect(isPreviewDeployment(trailingDotPagesUrl, validExpectedEnv)).toBe(true);
    expect(resolveUpstreamOrigin(defaultPagesUrl, validExpectedEnv)).toEqual({
      ok: false,
      status: 503,
      detail: "preview API upstream origin is not configured",
    });
    expect(resolveUpstreamOrigin(trailingDotPagesUrl, validExpectedEnv)).toEqual({
      ok: false,
      status: 503,
      detail: "preview API upstream origin is not configured",
    });

    const fetchMock = vi.fn<typeof fetch>();
    for (const badExpected of [
      " https://admin.planetlogi.yaskur.net",
      "   ",
      "http://admin.planetlogi.yaskur.net",
    ]) {
      const env: AdminProxyEnv = {
        ADMIN_API_UPSTREAM_ORIGIN: "https://api.yaskur.net",
        ADMIN_EXPECTED_ORIGIN: badExpected,
        CF_PAGES_BRANCH: "main",
      };
      expect(isPreviewDeployment(defaultPagesUrl, env), `isPreview ${JSON.stringify(badExpected)}`).toBe(true);
      expect(
        resolveUpstreamOrigin(defaultPagesUrl, env),
        `pages.dev ${JSON.stringify(badExpected)}`
      ).toEqual({
        ok: false,
        status: 503,
        detail: "expected admin origin is malformed",
      });
      expect(
        resolveUpstreamOrigin(prodHostUrl, env),
        `prod host ${JSON.stringify(badExpected)}`
      ).toEqual({
        ok: false,
        status: 503,
        detail: "expected admin origin is malformed",
      });
      const res = await handleAdminApiProxy(
        new Request(defaultPagesUrl.toString()),
        env,
        fetchMock
      );
      expect(res.status, `proxy status ${JSON.stringify(badExpected)}`).toBe(503);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks cross-origin GET, POST, and OPTIONS without CORS headers", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    for (const method of ["GET", "POST", "OPTIONS"]) {
      const req = new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
        method,
        headers: { Origin: "https://planetlogi.yaskur.net" },
      });
      const res = await handleAdminApiProxy(req, PROD_ENV, fetchMock);
      expect(res.status).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(res.headers.get("cache-control")).toBe("no-store, private");
    }
    expect(fetchMock).not.toHaveBeenCalled();

    const sameOriginOptions = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
        method: "OPTIONS",
        headers: { Origin: "https://admin.planetlogi.yaskur.net" },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(sameOriginOptions.status).toBe(204);
    expect(sameOriginOptions.headers.get("access-control-allow-origin")).toBeNull();

    const malformedOptionsLength = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
        method: "OPTIONS",
        headers: {
          Origin: "https://admin.planetlogi.yaskur.net",
          "Content-Length": "abc",
        },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(malformedOptionsLength.status).toBe(400);

    const oversizedOptionsLength = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
        method: "OPTIONS",
        headers: {
          Origin: "https://admin.planetlogi.yaskur.net",
          "Content-Length": String(MAX_PROXY_REQUEST_BYTES + 1),
        },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(oversizedOptionsLength.status).toBe(413);
  });

  it("requires same-origin Origin or Sec-Fetch-Site on all mutation methods", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const missingBoth = await handleAdminApiProxy(
        new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", { method }),
        PROD_ENV,
        fetchMock
      );
      expect(missingBoth.status, `${method} missing both headers`).toBe(403);

      const crossSite = await handleAdminApiProxy(
        new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
          method,
          headers: { "Sec-Fetch-Site": "cross-site" },
        }),
        PROD_ENV,
        fetchMock
      );
      expect(crossSite.status, `${method} cross-site`).toBe(403);

      const conflicting = await handleAdminApiProxy(
        new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
          method,
          headers: {
            Origin: "https://admin.planetlogi.yaskur.net",
            "Sec-Fetch-Site": "cross-site",
          },
        }),
        PROD_ENV,
        fetchMock
      );
      expect(conflicting.status, `${method} conflicting Origin and Sec-Fetch-Site`).toBe(403);
    }
    expect(fetchMock).not.toHaveBeenCalled();

    const sameOriginFetchSiteOnly = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
        method: "POST",
        headers: { "Sec-Fetch-Site": "same-origin" },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(sameOriginFetchSiteOnly.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const forwardedHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(forwardedHeaders.get("origin")).toBe("https://admin.planetlogi.yaskur.net");
  });

  it("enforces bounded request body reads and handles stream failures", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const oversizedHeader = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/cms/questions", {
        method: "POST",
        headers: {
          Origin: "https://admin.planetlogi.yaskur.net",
          "Content-Length": String(MAX_PROXY_REQUEST_BYTES + 1),
        },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(oversizedHeader.status).toBe(413);

    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_PROXY_REQUEST_BYTES));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const oversizedBody = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/cms/questions", {
        method: "POST",
        headers: { Origin: "https://admin.planetlogi.yaskur.net" },
        body: oversizedStream,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
      PROD_ENV,
      fetchMock
    );
    expect(oversizedBody.status).toBe(413);

    const failingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("boom"));
      },
    });
    const brokenBody = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/cms/questions", {
        method: "POST",
        headers: { Origin: "https://admin.planetlogi.yaskur.net" },
        body: failingStream,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
      PROD_ENV,
      fetchMock
    );
    expect(brokenBody.status).toBe(400);

    const lockedRequest = new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/cms/questions", {
      method: "POST",
      headers: { Origin: "https://admin.planetlogi.yaskur.net" },
      body: "{}",
    });
    lockedRequest.body?.getReader();
    const lockedBody = await handleAdminApiProxy(lockedRequest, PROD_ENV, fetchMock);
    expect(lockedBody.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to getAll('Set-Cookie') when getSetCookie is unavailable", async () => {
    const legacyCookies = [
      "pl_access=tokLegacy; Path=/; HttpOnly; Secure; SameSite=Lax",
      "pl_refresh=refLegacy; Path=/api/v1/auth; HttpOnly; Secure; SameSite=Lax",
    ];
    const fakeHeaders = new Headers({ "Content-Type": "application/json" });
    Object.defineProperty(fakeHeaders, "getSetCookie", { value: undefined });
    Object.defineProperty(fakeHeaders, "getAll", {
      value: (name: string) => (name.toLowerCase() === "set-cookie" ? legacyCookies : []),
    });
    const fetchMock = vi.fn<typeof fetch>(async () => ({
      status: 200,
      statusText: "OK",
      headers: fakeHeaders,
      body: null,
    }) as unknown as Response);

    const res = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/auth/me"),
      PROD_ENV,
      fetchMock
    );
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual(legacyCookies);
  });

  it("preserves Origin, Cookie, separate Set-Cookie headers, and strips upstream CORS and cache headers", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      seenUrl = String(input);
      seenInit = init;
      const headers = new Headers({
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "https://evil.example",
        "Access-Control-Allow-Credentials": "true",
        "Cache-Control": "public, max-age=3600",
        Pragma: "public",
      });
      headers.append("Set-Cookie", "pl_access=tok1; Path=/; HttpOnly; Secure; SameSite=Lax");
      headers.append(
        "Set-Cookie",
        "pl_refresh=ref1; Path=/api/v1/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=1209600"
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    });

    const req = new Request("https://admin.planetlogi.yaskur.net/api/v1/auth/refresh?tab=1", {
      method: "POST",
      headers: {
        Origin: "https://admin.planetlogi.yaskur.net",
        Cookie: "pl_refresh=old",
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.10",
        "X-Request-ID": "req-123",
      },
      body: JSON.stringify({}),
    });

    const res = await handleAdminApiProxy(req, PROD_ENV, fetchMock);
    expect(res.status).toBe(200);
    expect(seenUrl).toBe("https://api.yaskur.net/api/v1/auth/refresh?tab=1");
    expect(seenInit?.redirect).toBe("manual");

    const sentHeaders = new Headers(seenInit?.headers);
    expect(sentHeaders.get("origin")).toBe("https://admin.planetlogi.yaskur.net");
    expect(sentHeaders.get("cookie")).toBe("pl_refresh=old");
    expect(sentHeaders.get("x-request-id")).toBe("req-123");
    expect(sentHeaders.get("x-forwarded-for")).toBeNull();
    expect(sentHeaders.get("x-forwarded-host")).toBe("admin.planetlogi.yaskur.net");
    expect(sentHeaders.get("x-forwarded-proto")).toBe("https");

    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("vary")).toBe("Origin, Cookie");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    expect(res.headers.getSetCookie()).toEqual([
      "pl_access=tok1; Path=/; HttpOnly; Secure; SameSite=Lax",
      "pl_refresh=ref1; Path=/api/v1/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=1209600",
    ]);
  });

  it("rejects path traversal and non-/api/ paths, and handles 204 responses", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));

    const normalizedTraversal = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/../metrics"),
      PROD_ENV,
      fetchMock
    );
    // Standard Request normalizes /api/../metrics to /metrics before handler sees it; proxy rejects with 404.
    expect(normalizedTraversal.status).toBe(404);

    const rawTraversal = await handleAdminApiProxy(
      {
        url: "https://admin.planetlogi.yaskur.net/api/../metrics",
        method: "GET",
        headers: new Headers(),
      } as Request,
      PROD_ENV,
      fetchMock
    );
    expect(rawTraversal.status).toBe(400);

    const rawEncodedTraversal = await handleAdminApiProxy(
      {
        url: "https://admin.planetlogi.yaskur.net/api/v1/%2e%2e/metrics",
        method: "GET",
        headers: new Headers(),
      } as Request,
      PROD_ENV,
      fetchMock
    );
    expect(rawEncodedTraversal.status).toBe(400);

    const encodedSlashTraversal = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/..%2f..%2fmetrics"),
      PROD_ENV,
      fetchMock
    );
    expect(encodedSlashTraversal.status).toBe(400);

    const doubleEncodedTraversal = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/%2e%2e%2f%2e%2e%2fmetrics"),
      PROD_ENV,
      fetchMock
    );
    expect(doubleEncodedTraversal.status).toBe(400);

    const nonApi = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/en/login"),
      PROD_ENV,
      fetchMock
    );
    expect(nonApi.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();

    const noContent = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/auth/logout", {
        method: "POST",
        headers: { Origin: "https://admin.planetlogi.yaskur.net" },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(noContent.status).toBe(204);
    expect(await noContent.text()).toBe("");
  });
});
