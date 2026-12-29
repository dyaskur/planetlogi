export const SUPPORTED_LOCALES = ["en", "id"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE_NAME = "PLANETLOGI_LOCALE";

export const I18N_NAMESPACES = [
  "common",
  "auth",
  "dashboard",
  "daily-orbit",
  "training",
  "player",
  "academy",
  "astro-quiz",
  "portals",
  "stories",
  "social",
  "brain-galaxy",
  "teacher-admin",
  "marketing",
  "reports",
  "whats-new",
] as const;
export type I18nNamespace = (typeof I18N_NAMESPACES)[number];

export interface ResolveInitialLocaleInput {
  pathname?: string | null;
  savedLocale?: string | null;
  cookieLocale?: string | null;
  browserLanguage?: string | null;
}

export function isSupportedLocale(value: string | undefined | null): value is Locale {
  return value === "en" || value === "id";
}

export function normalizeLocale(value: string | undefined | null): Locale {
  if (!value) return DEFAULT_LOCALE;
  const lower = value.toLowerCase().trim();
  if (lower === "id" || lower.startsWith("id-") || lower.startsWith("id_")) return "id";
  if (lower === "en" || lower.startsWith("en-") || lower.startsWith("en_")) return "en";
  return DEFAULT_LOCALE;
}

export function extractPathLocale(pathname: string | undefined | null): Locale | null {
  if (!pathname) return null;
  const firstSeg = pathname.split("/").filter(Boolean)[0]?.toLowerCase();
  return isSupportedLocale(firstSeg) ? firstSeg : null;
}

export function parseLocaleCookie(cookieHeader: string | undefined | null): Locale | null {
  if (!cookieHeader) return null;
  const prefix = `${LOCALE_COOKIE_NAME}=`;
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((row) => row.startsWith(prefix));
  if (!match) return null;
  const raw = match.slice(prefix.length).trim();
  if (!raw) return null;
  return normalizeLocale(raw);
}

export function resolveInitialLocale(input: ResolveInitialLocaleInput = {}): Locale {
  const pathLocale = extractPathLocale(input.pathname);
  if (pathLocale) return pathLocale;
  const saved = input.savedLocale?.toLowerCase().trim();
  if (isSupportedLocale(saved)) return saved;
  const cookie = input.cookieLocale?.trim();
  if (cookie) return normalizeLocale(cookie);
  const browser = input.browserLanguage?.trim();
  if (browser) return normalizeLocale(browser);
  return DEFAULT_LOCALE;
}
