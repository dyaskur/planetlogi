import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  parseLocaleCookie,
  resolveInitialLocale,
  type Locale,
} from "@planetlogi/i18n/config";
import * as commonNs from "@planetlogi/i18n/namespaces/common";
import * as authNs from "@planetlogi/i18n/namespaces/auth";
import * as teacherAdminNs from "@planetlogi/i18n/namespaces/teacher-admin";
import { ADMIN_APP_NAMESPACE, adminAppEn, adminAppId } from "./adminAppI18n";

export const ADMIN_LOCALE_STORAGE_KEY = "planetlogi_admin_locale";

function readSavedLocale(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ADMIN_LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readLocaleCookie(): Locale | null {
  if (typeof document === "undefined") return null;
  return parseLocaleCookie(document.cookie);
}

export function persistAdminLocale(locale: Locale): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ADMIN_LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }
  if (typeof document !== "undefined") {
    document.cookie = `${LOCALE_COOKIE_NAME}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
    document.documentElement.lang = locale;
  }
}

export function detectInitialLocale(): Locale {
  return resolveInitialLocale({
    pathname: typeof window !== "undefined" ? window.location.pathname : null,
    savedLocale: readSavedLocale(),
    cookieLocale: readLocaleCookie(),
    browserLanguage: typeof navigator !== "undefined" ? navigator.language : null,
  });
}

const adminI18n = i18next.createInstance();

const initialLocale = detectInitialLocale();
void adminI18n.use(initReactI18next).init({
  resources: {
    en: {
      common: commonNs.en,
      auth: authNs.en,
      "teacher-admin": teacherAdminNs.en,
      [ADMIN_APP_NAMESPACE]: adminAppEn,
    },
    id: {
      common: commonNs.id,
      auth: authNs.id,
      "teacher-admin": teacherAdminNs.id,
      [ADMIN_APP_NAMESPACE]: adminAppId,
    },
  },
  lng: initialLocale,
  fallbackLng: DEFAULT_LOCALE,
  defaultNS: "common",
  ns: ["common", "auth", "teacher-admin", ADMIN_APP_NAMESPACE],
  interpolation: { escapeValue: false },
});
persistAdminLocale(initialLocale);

export async function setAppLocale(locale: Locale): Promise<void> {
  persistAdminLocale(locale);
  await adminI18n.changeLanguage(locale);
}

export default adminI18n;
