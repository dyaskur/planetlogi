import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import {
  DEFAULT_LOCALE,
  I18N_NAMESPACES,
  LOCALE_COOKIE_NAME,
  parseLocaleCookie,
  resolveInitialLocale,
  type Locale,
} from "@planetlogi/i18n/config";
import { resources } from "@planetlogi/i18n";

function readLocaleCookie(): Locale | null {
  if (typeof document === "undefined") return null;
  const parsed = parseLocaleCookie(document.cookie);
  if (parsed) return parsed;
  const prefix = `${LOCALE_COOKIE_NAME}=`;
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((row) => row.startsWith(prefix));
  return match ? DEFAULT_LOCALE : null;
}

export function persistLocaleCookie(locale: Locale): void {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE_NAME}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
  document.documentElement.lang = locale;
}

export function detectInitialLocale(): Locale {
  return resolveInitialLocale({
    pathname: typeof window !== "undefined" ? window.location.pathname : null,
    cookieLocale: readLocaleCookie(),
    browserLanguage: typeof navigator !== "undefined" ? navigator.language : null,
  });
}

if (!i18n.isInitialized) {
  const initialLocale = detectInitialLocale();
  void i18n.use(initReactI18next).init({
    resources,
    lng: initialLocale,
    fallbackLng: DEFAULT_LOCALE,
    defaultNS: "common",
    ns: [...I18N_NAMESPACES],
    interpolation: { escapeValue: false },
  });
  persistLocaleCookie(initialLocale);
}

export async function setAppLocale(locale: Locale): Promise<void> {
  persistLocaleCookie(locale);
  await i18n.changeLanguage(locale);
}

export default i18n;
