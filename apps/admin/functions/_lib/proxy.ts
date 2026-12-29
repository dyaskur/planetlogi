export interface AdminProxyEnv {
  ADMIN_API_UPSTREAM_ORIGIN?: string;
  ADMIN_PREVIEW_API_UPSTREAM_ORIGIN?: string;
  ADMIN_DEPLOY_ENV?: string;
  ADMIN_EXPECTED_ORIGIN?: string;
  CF_PAGES_BRANCH?: string;
  ALLOW_LOOPBACK_UPSTREAM?: string;
}

export interface AdminPagesContext {
  request: Request;
  env: AdminProxyEnv;
}

const FORWARDED_REQUEST_HEADERS = [
  "origin",
  "cookie",
  "authorization",
  "content-type",
  "accept",
  "accept-language",
  "range",
  "if-none-match",
  "if-modified-since",
  "x-csrf-token",
  "x-parent-otp",
  "x-request-id",
] as const;

const STRIPPED_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "set-cookie",
  "content-encoding",
  "content-length",
  "cache-control",
  "pragma",
  "expires",
  "vary",
  "x-robots-tag",
]);

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PREVIEW_HOST_PATTERN = /^(?:pr-\d+|[a-f0-9]{8})\..+\.pages\.dev$/i;

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "127.0.0.1" || lower === "localhost" || lower === "[::1]";
}

export function parseUpstreamOrigin(
  raw: string | undefined,
  allowLoopbackHttp = false
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username !== "" || parsed.password !== "") return null;
  if (parsed.search !== "" || parsed.hash !== "") return null;
  if (parsed.pathname !== "" && parsed.pathname !== "/") return null;

  const isHttps = parsed.protocol === "https:";
  const isAllowedLoopbackHttp =
    allowLoopbackHttp && parsed.protocol === "http:" && isLoopbackHost(parsed.hostname);
  if (!isHttps && !isAllowedLoopbackHttp) return null;

  return parsed.origin;
}

export function isPreviewDeployment(requestUrl: URL, env: AdminProxyEnv): boolean {
  if (env.ADMIN_DEPLOY_ENV?.trim().toLowerCase() === "preview") {
    return true;
  }

  const branch = env.CF_PAGES_BRANCH?.trim();
  if (branch && branch !== "main") {
    return true;
  }

  const hostname = requestUrl.hostname.toLowerCase();
  if (PREVIEW_HOST_PATTERN.test(hostname)) {
    return true;
  }

  const allowLoopback = env.ALLOW_LOOPBACK_UPSTREAM === "true";
  const expectedOrigin = parseUpstreamOrigin(env.ADMIN_EXPECTED_ORIGIN, allowLoopback);
  if (expectedOrigin) {
    const expectedHost = new URL(expectedOrigin).hostname.toLowerCase();
    if (!expectedHost.endsWith(".pages.dev") && hostname.endsWith(".pages.dev")) {
      return true;
    }
  }

  return false;
}

export function resolveUpstreamOrigin(
  requestUrl: URL,
  env: AdminProxyEnv
): { ok: true; upstreamOrigin: string; preview: boolean } | { ok: false; status: 503; detail: string } {
  const allowLoopback = env.ALLOW_LOOPBACK_UPSTREAM === "true";
  const preview = isPreviewDeployment(requestUrl, env);
  const prodOrigin = parseUpstreamOrigin(env.ADMIN_API_UPSTREAM_ORIGIN, allowLoopback);

  if (preview) {
    const previewOrigin = parseUpstreamOrigin(env.ADMIN_PREVIEW_API_UPSTREAM_ORIGIN, allowLoopback);
    if (!previewOrigin) {
      return {
        ok: false,
        status: 503,
        detail: "preview API upstream origin is not configured",
      };
    }
    if (prodOrigin && previewOrigin.toLowerCase() === prodOrigin.toLowerCase()) {
      return {
        ok: false,
        status: 503,
        detail: "preview API upstream must be isolated from production",
      };
    }
    return { ok: true, upstreamOrigin: previewOrigin, preview: true };
  }

  if (!prodOrigin) {
    return {
      ok: false,
      status: 503,
      detail: "admin API upstream origin is not configured",
    };
  }

  return { ok: true, upstreamOrigin: prodOrigin, preview: false };
}

function baseResponseHeaders(): Headers {
  const headers = new Headers();
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("Vary", "Origin, Cookie");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return headers;
}

function jsonError(status: number, detail: string): Response {
  const headers = baseResponseHeaders();
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ detail }), { status, headers });
}

function hasUnsafeRawPath(rawUrl: string): boolean {
  const schemeEnd = rawUrl.indexOf("://");
  const pathStart = schemeEnd === -1 ? rawUrl.indexOf("/") : rawUrl.indexOf("/", schemeEnd + 3);
  if (pathStart === -1) return false;
  const queryStart = rawUrl.indexOf("?", pathStart);
  const hashStart = rawUrl.indexOf("#", pathStart);
  let pathEnd = rawUrl.length;
  if (queryStart !== -1 && queryStart < pathEnd) pathEnd = queryStart;
  if (hashStart !== -1 && hashStart < pathEnd) pathEnd = hashStart;
  const rawPath = rawUrl.slice(pathStart, pathEnd);
  const lower = rawPath.toLowerCase();
  return (
    rawPath.includes("..") ||
    rawPath.includes("\\") ||
    rawPath.includes("\0") ||
    lower.includes("%2e.") ||
    lower.includes(".%2e") ||
    lower.includes("%2e%2e") ||
    lower.includes("%2f") ||
    lower.includes("%5c") ||
    lower.includes("%00")
  );
}

export async function handleAdminApiProxy(
  request: Request,
  env: AdminProxyEnv,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  if (hasUnsafeRawPath(request.url)) {
    return jsonError(400, "invalid request path");
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return jsonError(400, "invalid request URL");
  }

  if (!requestUrl.pathname.startsWith("/api/")) {
    return jsonError(404, "not found");
  }

  const method = request.method.toUpperCase();
  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (origin.trim().toLowerCase() !== requestUrl.origin.toLowerCase()) {
      return jsonError(403, "cross-origin request blocked by admin proxy");
    }
  } else if (MUTATING_METHODS.has(method)) {
    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite !== null && fetchSite.trim().toLowerCase() !== "same-origin") {
      return jsonError(403, "cross-site mutation blocked by admin proxy");
    }
  }

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: baseResponseHeaders() });
  }

  const resolved = resolveUpstreamOrigin(requestUrl, env);
  if (!resolved.ok) {
    return jsonError(resolved.status, resolved.detail);
  }

  const targetUrl = new URL(`${requestUrl.pathname}${requestUrl.search}`, resolved.upstreamOrigin);
  const upstreamHeaders = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      upstreamHeaders.set(name, value);
    }
  }
  upstreamHeaders.set("X-Forwarded-Host", requestUrl.host);
  upstreamHeaders.set("X-Forwarded-Proto", requestUrl.protocol.replace(":", ""));

  const init: RequestInit = {
    method,
    headers: upstreamHeaders,
    redirect: "manual",
  };

  if (method !== "GET" && method !== "HEAD" && request.body !== null) {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > 0) {
      init.body = buf;
    }
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetchImpl(targetUrl.toString(), init);
  } catch {
    return jsonError(502, "upstream API unavailable");
  }

  const outHeaders = baseResponseHeaders();
  upstreamRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith("access-control-")) {
      return;
    }
    outHeaders.append(key, value);
  });

  // Preserve each Set-Cookie header separately so pl_access (/) and pl_refresh (/api/v1/auth) stay intact.
  const setCookies =
    typeof upstreamRes.headers.getSetCookie === "function"
      ? upstreamRes.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    outHeaders.append("Set-Cookie", cookie);
  }

  const emptyBody = upstreamRes.status === 204 || upstreamRes.status === 304 || method === "HEAD";
  return new Response(emptyBody ? null : upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders,
  });
}
