import { describe, expect, it, vi } from "vitest";
import {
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
    expect(parseUpstreamOrigin("http://api.yaskur.net")).toBeNull();
    expect(parseUpstreamOrigin("http://127.0.0.1:8080", false)).toBeNull();
    expect(parseUpstreamOrigin("http://127.0.0.1:8080", true)).toBe("http://127.0.0.1:8080");
    expect(parseUpstreamOrigin("http://evil.example:8080", true)).toBeNull();
  });

  it("isolates preview deployments and fails closed if preview upstream is missing or equals prod", () => {
    const previewUrl = new URL("https://pr-279.planetlogi-admin.pages.dev/api/v1/auth/me");
    expect(isPreviewDeployment(previewUrl, { ADMIN_EXPECTED_ORIGIN: "https://admin.planetlogi.yaskur.net" })).toBe(true);
    expect(isPreviewDeployment(new URL("https://admin.planetlogi.yaskur.net/api/v1/auth/me"), PROD_ENV)).toBe(false);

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
  });

  it("blocks cross-site mutations via Sec-Fetch-Site when Origin header is absent", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const res = await handleAdminApiProxy(
      new Request("https://admin.planetlogi.yaskur.net/api/v1/admin/schools", {
        method: "POST",
        headers: { "Sec-Fetch-Site": "cross-site" },
      }),
      PROD_ENV,
      fetchMock
    );
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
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
