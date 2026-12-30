import { normalizeLocale, type Locale } from "@planetlogi/i18n";

export const DEV_DEFAULT_ADMIN_ORIGIN = "http://127.0.0.1:5174";

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "127.0.0.1" ||
    lower === "localhost" ||
    lower === "[::1]" ||
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.localhost$/.test(lower)
  );
}

function hasWhitespaceOrControlChar(value: string): boolean {
  if (/\s/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export function parseAdminOrigin(
  raw: string | undefined,
  options?: { allowLoopbackHttp?: boolean }
): string | null {
  const allowLoopbackHttp = options?.allowLoopbackHttp ?? false;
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

export interface AdminOriginOptions {
  rawEnv?: string;
  isDev?: boolean;
  currentOrigin?: string;
}

export function resolveAdminOrigin(options?: AdminOriginOptions): string | null {
  const rawEnv =
    options && "rawEnv" in options
      ? options.rawEnv
      : (import.meta.env.VITE_ADMIN_URL as string | undefined);
  const isDev = options?.isDev ?? Boolean(import.meta.env.DEV);
  const currentOrigin =
    options && "currentOrigin" in options
      ? options.currentOrigin
      : typeof window !== "undefined"
        ? window.location.origin
        : undefined;

  let origin: string | null;
  if (rawEnv !== undefined && rawEnv !== "") {
    origin = parseAdminOrigin(rawEnv, { allowLoopbackHttp: isDev });
  } else if (isDev) {
    origin = DEV_DEFAULT_ADMIN_ORIGIN;
  } else {
    origin = null;
  }

  if (!origin) return null;
  if (currentOrigin && origin.toLowerCase() === currentOrigin.toLowerCase()) {
    return null;
  }
  return origin;
}

export function buildAdminPortalUrl(locale: Locale, options?: AdminOriginOptions): string | null {
  const origin = resolveAdminOrigin(options);
  if (!origin) return null;
  return `${origin}/${normalizeLocale(locale)}`;
}

export function navigateToAdminPortal(
  locale: Locale,
  options?: AdminOriginOptions & { replace?: boolean; navigate?: (url: string) => void }
): boolean {
  const url = buildAdminPortalUrl(locale, options);
  if (!url) return false;
  if (options?.navigate) {
    options.navigate(url);
    return true;
  }
  if (typeof window === "undefined") return false;
  if (options?.replace) {
    window.location.replace(url);
  } else {
    window.location.assign(url);
  }
  return true;
}
