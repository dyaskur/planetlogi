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

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const PREVIEW_HOST_PATTERN = /^(?:pr-\d+|[a-f0-9]{8})\..+\.pages\.dev$/i;
export const MAX_PROXY_REQUEST_BYTES = 2 * 1024 * 1024;

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "127.0.0.1" || lower === "localhost" || lower === "[::1]";
}

function hasWhitespaceOrControlChar(value: string): boolean {
  if (/\s/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export function parseUpstreamOrigin(
  raw: string | undefined,
  allowLoopbackHttp = false
): string | null {
  if (!raw || hasWhitespaceOrControlChar(raw)) return null;

  const schemeMatch = allowLoopbackHttp
    ? /^(https?):\/\//i.exec(raw)
    : /^(https):\/\//i.exec(raw);
  if (!schemeMatch) return null;

  const afterScheme = raw.slice(schemeMatch[0].length);
  const authority = afterScheme.endsWith("/") ? afterScheme.slice(0, -1) : afterScheme;
  if (!authority || /[/?#@\\%]/.test(authority) || authority.endsWith(":")) return null;

  let rawHost = authority;
  if (authority.startsWith("[")) {
    const closeIdx = authority.indexOf("]");
    if (closeIdx === -1) return null;
    rawHost = authority.slice(0, closeIdx + 1);
    const remainder = authority.slice(closeIdx + 1);
    if (remainder !== "" && !/^:[1-9]\d*$/.test(remainder)) return null;
  } else {
    const colonIdx = authority.indexOf(":");
    if (colonIdx !== -1) {
      rawHost = authority.slice(0, colonIdx);
      const rawPort = authority.slice(colonIdx + 1);
      if (!/^[1-9]\d*$/.test(rawPort)) return null;
    }
  }
  if (!rawHost) return null;
  if (!rawHost.startsWith("[")) {
    if (
      /[\u3002\uff0e\uff61]/.test(rawHost) ||
      rawHost.startsWith(".") ||
      rawHost.endsWith(".") ||
      rawHost.includes("..")
    ) {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (
    parsed.hostname === "" ||
    parsed.hostname.startsWith(".") ||
    parsed.hostname.endsWith(".") ||
    parsed.hostname.includes("..")
  ) {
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

  const hostname = requestUrl.hostname.toLowerCase().replace(/\.+$/, "");
  if (PREVIEW_HOST_PATTERN.test(hostname)) {
    return true;
  }

  const allowLoopback = env.ALLOW_LOOPBACK_UPSTREAM === "true";
  if (env.ADMIN_EXPECTED_ORIGIN !== undefined && env.ADMIN_EXPECTED_ORIGIN !== "") {
    const expectedOrigin = parseUpstreamOrigin(env.ADMIN_EXPECTED_ORIGIN, allowLoopback);
    if (!expectedOrigin) {
      return hostname.endsWith(".pages.dev");
    }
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
  if (env.ADMIN_EXPECTED_ORIGIN !== undefined && env.ADMIN_EXPECTED_ORIGIN !== "") {
    const expectedOrigin = parseUpstreamOrigin(env.ADMIN_EXPECTED_ORIGIN, allowLoopback);
    if (!expectedOrigin) {
      return {
        ok: false,
        status: 503,
        detail: "expected admin origin is malformed",
      };
    }
  }
  const preview = isPreviewDeployment(requestUrl, env);
  const prodOrigin = parseUpstreamOrigin(env.ADMIN_API_UPSTREAM_ORIGIN, allowLoopback);

  if (preview) {
    if (!prodOrigin) {
      return {
        ok: false,
        status: 503,
        detail: "production API upstream origin must be configured for preview isolation verification",
      };
    }
    const previewOrigin = parseUpstreamOrigin(env.ADMIN_PREVIEW_API_UPSTREAM_ORIGIN, allowLoopback);
    if (!previewOrigin) {
      return {
        ok: false,
        status: 503,
        detail: "preview API upstream origin is not configured",
      };
    }
    if (previewOrigin.toLowerCase() === prodOrigin.toLowerCase()) {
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

function extractSetCookies(headers: Headers): string[] {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const legacyHeaders = headers as Headers & { getAll?: (name: string) => string[] };
  if (typeof legacyHeaders.getAll === "function") {
    return legacyHeaders.getAll("Set-Cookie");
  }
  return [];
}

async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<
  | { ok: true; body: Uint8Array<ArrayBuffer> | undefined }
  | { ok: false; status: 400 | 413; detail: string }
> {
  const rawLength = request.headers.get("content-length");
  if (rawLength !== null) {
    const trimmed = rawLength.trim();
    if (!/^\d+$/.test(trimmed)) {
      return { ok: false, status: 400, detail: "invalid content-length header" };
    }
    const parsedLength = Number(trimmed);
    if (!Number.isSafeInteger(parsedLength) || parsedLength > maxBytes) {
      return { ok: false, status: 413, detail: "request body too large" };
    }
  }

  if (request.body === null) {
    return { ok: true, body: undefined };
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, detail: "request body too large" };
      }
      chunks.push(value);
    }
  } catch {
    if (reader) {
      await reader.cancel().catch(() => undefined);
    }
    return { ok: false, status: 400, detail: "failed to read request body" };
  }

  if (totalBytes === 0) {
    return { ok: true, body: undefined };
  }
  const merged = new Uint8Array(new ArrayBuffer(totalBytes));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body: merged };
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
  const fetchSite = request.headers.get("sec-fetch-site");
  if (origin !== null && origin.trim().toLowerCase() !== requestUrl.origin.toLowerCase()) {
    return jsonError(403, "cross-origin request blocked by admin proxy");
  }
  if (!SAFE_METHODS.has(method)) {
    if (fetchSite !== null && fetchSite.trim().toLowerCase() !== "same-origin") {
      return jsonError(403, "cross-site mutation blocked by admin proxy");
    }
    if (origin === null && fetchSite === null) {
      return jsonError(403, "missing same-origin header on mutation");
    }
  }

  if (method === "OPTIONS") {
    const bounded = await readBoundedBody(request, MAX_PROXY_REQUEST_BYTES);
    if (!bounded.ok) {
      return jsonError(bounded.status, bounded.detail);
    }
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
  if (!SAFE_METHODS.has(method) && origin === null) {
    upstreamHeaders.set("Origin", requestUrl.origin);
  }
  upstreamHeaders.set("X-Forwarded-Host", requestUrl.host);
  upstreamHeaders.set("X-Forwarded-Proto", requestUrl.protocol.replace(":", ""));

  const init: RequestInit = {
    method,
    headers: upstreamHeaders,
    redirect: "manual",
  };

  if (method !== "GET" && method !== "HEAD") {
    const bounded = await readBoundedBody(request, MAX_PROXY_REQUEST_BYTES);
    if (!bounded.ok) {
      return jsonError(bounded.status, bounded.detail);
    }
    if (bounded.body) {
      init.body = bounded.body;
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
  const setCookies = extractSetCookies(upstreamRes.headers);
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
