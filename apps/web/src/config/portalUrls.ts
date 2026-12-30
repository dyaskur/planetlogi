import { normalizeLocale, type Locale } from "@planetlogi/i18n/config";
import { DEV_DEFAULT_ADMIN_ORIGIN, parseAdminOrigin } from "./adminUrl";

export type PortalKey = "public" | "student" | "parent" | "teacher" | "admin";

export type PortalRouteKey =
  | "home"
  | "login"
  | "register"
  | "forgot-password"
  | "pricing"
  | "help"
  | "whats-new";

const PORTAL_ROUTE_SUFFIX: Record<PortalRouteKey, string> = {
  home: "",
  login: "/login",
  register: "/register",
  "forgot-password": "/forgot-password",
  pricing: "/pricing",
  help: "/help",
  "whats-new": "/whats-new",
};

const DEV_DEFAULT_PORTAL_ORIGINS: Record<PortalKey, string> = {
  public: "http://public.localhost:5175",
  student: "http://learn.localhost:5176",
  parent: "http://parent.localhost:5177",
  teacher: "http://teacher.localhost:5178",
  admin: DEV_DEFAULT_ADMIN_ORIGIN,
};

function readPortalEnv(portal: PortalKey): string | undefined {
  switch (portal) {
    case "public":
      return import.meta.env.VITE_PUBLIC_URL as string | undefined;
    case "student":
      return import.meta.env.VITE_STUDENT_URL as string | undefined;
    case "parent":
      return import.meta.env.VITE_PARENT_URL as string | undefined;
    case "teacher":
      return import.meta.env.VITE_TEACHER_URL as string | undefined;
    case "admin":
      return import.meta.env.VITE_ADMIN_URL as string | undefined;
  }
}

export interface PortalOriginOptions {
  rawEnv?: string;
  isDev?: boolean;
  allowDevDefault?: boolean;
  currentOrigin?: string;
}

export function resolvePortalOrigin(
  portal: PortalKey,
  options?: PortalOriginOptions
): string | null {
  const rawEnv = options && "rawEnv" in options ? options.rawEnv : readPortalEnv(portal);
  const isDev = options?.isDev ?? Boolean(import.meta.env.DEV);
  const allowDevDefault = options?.allowDevDefault ?? true;
  const currentOrigin =
    options && "currentOrigin" in options
      ? options.currentOrigin
      : typeof window !== "undefined"
        ? window.location.origin
        : undefined;

  let origin: string | null;
  if (rawEnv !== undefined && rawEnv !== "") {
    origin = parseAdminOrigin(rawEnv, { allowLoopbackHttp: isDev });
  } else if (isDev && allowDevDefault) {
    origin = DEV_DEFAULT_PORTAL_ORIGINS[portal];
  } else {
    origin = null;
  }

  if (!origin) return null;
  if (currentOrigin && origin.toLowerCase() === currentOrigin.toLowerCase()) {
    return null;
  }
  return origin;
}

export function buildPortalUrl(
  portal: PortalKey,
  locale: Locale,
  routeKey: PortalRouteKey = "home",
  options?: PortalOriginOptions
): string | null {
  const origin = resolvePortalOrigin(portal, options);
  if (!origin) return null;
  const normalizedLocale = normalizeLocale(locale);
  const suffix = PORTAL_ROUTE_SUFFIX[routeKey];
  return `${origin}/${normalizedLocale}${suffix}`;
}

export interface CurrentStudentOriginOptions {
  studentRawEnv?: string;
  publicRawEnv?: string;
  isDev?: boolean;
  currentOrigin?: string;
}

/**
 * Resolves the active student login host across rollout phases:
 * - Phase 9+: VITE_STUDENT_URL (e.g. https://learn.planetlogi.yaskur.net)
 * - Phase 8 pilot: VITE_PUBLIC_URL (e.g. https://planetlogi.yaskur.net)
 * - Local dev fallback: http://localhost:5173 (combined student host)
 */
export function resolveCurrentStudentOrigin(
  options?: CurrentStudentOriginOptions
): string | null {
  const isDev = options?.isDev ?? Boolean(import.meta.env.DEV);
  const studentRaw =
    options && "studentRawEnv" in options
      ? options.studentRawEnv
      : (import.meta.env.VITE_STUDENT_URL as string | undefined);
  const publicRaw =
    options && "publicRawEnv" in options
      ? options.publicRawEnv
      : (import.meta.env.VITE_PUBLIC_URL as string | undefined);
  const currentOrigin =
    options && "currentOrigin" in options
      ? options.currentOrigin
      : typeof window !== "undefined"
        ? window.location.origin
        : undefined;

  const candidate = studentRaw || publicRaw;
  let origin: string | null = null;
  if (candidate) {
    origin = parseAdminOrigin(candidate, { allowLoopbackHttp: isDev });
  } else if (isDev) {
    origin = "http://localhost:5173";
  }

  if (!origin) return null;
  if (currentOrigin && origin.toLowerCase() === currentOrigin.toLowerCase()) {
    return null;
  }
  return origin;
}

export function buildCurrentStudentUrl(
  locale: Locale,
  routeKey: "home" | "login" = "login",
  options?: CurrentStudentOriginOptions
): string | null {
  const origin = resolveCurrentStudentOrigin(options);
  if (!origin) return null;
  const normalizedLocale = normalizeLocale(locale);
  const suffix = routeKey === "login" ? "/login" : "";
  return `${origin}/${normalizedLocale}${suffix}`;
}
