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
  currentOrigin?: string;
}

export function resolvePortalOrigin(
  portal: PortalKey,
  options?: PortalOriginOptions
): string | null {
  const rawEnv = options && "rawEnv" in options ? options.rawEnv : readPortalEnv(portal);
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
