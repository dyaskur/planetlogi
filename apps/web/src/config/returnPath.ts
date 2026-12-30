import type { Locale } from "@planetlogi/i18n/config";

/** Routes that each portal can reopen after login. `*` stands for one path segment. */
export const PARENT_RETURN_ROUTES = [
  "/parent",
  "/parent/assignments/new",
  "/assignments",
  "/profile-settings",
  "/profile-settings/subscription",
  "/report/print",
  "/help/tickets",
] as const;

/** The portal's own home is left out, because login goes there anyway. */
export const STUDENT_RETURN_ROUTES = [
  "/daily-orbit",
  "/streak",
  "/training",
  "/report",
  "/report/print",
  "/exp-level",
  "/academy",
  "/astro-quiz",
  "/astro-quiz/print/*",
  "/super-nova",
  "/stories",
  "/astro-buddy",
  "/showcase",
  "/achievement",
  "/star-duels",
  "/star-crew",
  "/events",
  "/leaderboard",
  "/brain-galaxy",
  "/assignments",
  "/profile-settings",
  "/help/tickets",
] as const;

export const TEACHER_RETURN_ROUTES = [
  "/teacher/classes/*/report/print",
  "/profile-settings",
  "/help/tickets",
] as const;

/** The parameters that each page reads from links. */
const LINK_PARAMS: Record<string, readonly string[]> = {
  "/training": ["curriculum", "grade", "skill", "difficulty", "mode"],
  "/academy": ["curriculum", "grade", "skill", "lesson", "question", "step"],
  "/star-duels": ["tab"],
  "/report/print": ["curriculum", "grade", "childId", "from"],
  "/parent/assignments/new": ["skill", "childId"],
};
const LINK_VALUE_RE = /^[A-Za-z0-9._:-]{1,64}$/;

/** Keeps only the parameters that this page reads. The page validates the values itself. */
export function pickLinkParams(route: string, params: URLSearchParams): URLSearchParams {
  const kept = new URLSearchParams();
  for (const key of LINK_PARAMS[route] ?? []) {
    const value = params.get(key);
    if (value && LINK_VALUE_RE.test(value)) kept.set(key, value);
  }
  return kept;
}

const LOOP_PREFIXES = ["/login", "/register", "/forgot-password", "/admin"] as const;
const SAFE_CODE_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const ALLOWED_CURRICULA = new Set([
  "ALL",
  "KURIKULUM_MERDEKA",
  "SINGAPORE_MOE",
  "CAMBRIDGE_0096",
  "CHALLENGING_MATHS",
  "HOTS_WHEEL",
  "EXPLORER_SERIES",
]);

function hasControlOrUnsafeEncoding(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  const lower = value.toLowerCase();
  return (
    value.includes("\\") ||
    value.includes("..") ||
    lower.includes("%2e") ||
    lower.includes("%2f") ||
    lower.includes("%5c") ||
    lower.includes("%00")
  );
}

export function parseLoginSearch(raw: Record<string, unknown>): { next?: string } {
  return { next: typeof raw.next === "string" && raw.next.trim() ? raw.next.trim() : undefined };
}

export function parseParentAssignSkill(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!SAFE_CODE_RE.test(trimmed)) return undefined;
  return trimmed;
}

export function parseParentAssignChildId(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!SAFE_CODE_RE.test(trimmed)) return undefined;
  return trimmed;
}

export function rewriteReturnPathLocale(sanitizedPath: string, targetLocale: Locale): string {
  return sanitizedPath.replace(/^\/(?:en|id)(?=\/|$)/, `/${targetLocale}`);
}

/**
 * Validates an internal post-login return path against the active locale,
 * explicit route allowlist, loop exclusions, and per-route query allowlist.
 * Never preserves tokens, codes, credentials, or external redirects (#103).
 */
export function sanitizeReturnPath(
  raw: string | undefined | null,
  options: { locale: Locale; allowedRoutes: readonly string[] }
): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (hasControlOrUnsafeEncoding(trimmed)) return null;

  const hashIdx = trimmed.indexOf("#");
  const withoutHash = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const queryIdx = withoutHash.indexOf("?");
  const pathname = queryIdx === -1 ? withoutHash : withoutHash.slice(0, queryIdx);
  const rawQuery = queryIdx === -1 ? "" : withoutHash.slice(queryIdx + 1);

  const localePrefix = `/${options.locale}/`;
  if (!pathname.startsWith(localePrefix)) return null;

  const routeSuffix = pathname.slice(localePrefix.length - 1).replace(/\/$/, "");
  if (LOOP_PREFIXES.some((prefix) => routeSuffix === prefix || routeSuffix.startsWith(`${prefix}/`))) {
    return null;
  }

  const segments = routeSuffix.split("/");
  const allowed = options.allowedRoutes.some((route) => {
    const parts = route.split("/");
    return (
      parts.length === segments.length &&
      parts.every((part, i) => (part === "*" ? segments[i] !== "" : part === segments[i]))
    );
  });
  if (!allowed) return null;

  if (!rawQuery) {
    return pathname;
  }

  const parsedParams = new URLSearchParams(rawQuery);
  let kept = new URLSearchParams();

  if (routeSuffix === "/parent/assignments/new") {
    const skill = parseParentAssignSkill(parsedParams.get("skill"));
    if (skill) kept.set("skill", skill);
    const childId = parseParentAssignChildId(parsedParams.get("childId"));
    if (childId) kept.set("childId", childId);
  } else if (routeSuffix === "/report/print") {
    const curriculum = parsedParams.get("curriculum");
    if (curriculum && ALLOWED_CURRICULA.has(curriculum)) {
      kept.set("curriculum", curriculum);
    }
    const gradeRaw = parsedParams.get("grade");
    if (gradeRaw && /^[1-6]$/.test(gradeRaw)) {
      kept.set("grade", gradeRaw);
    }
    const childId = parsedParams.get("childId");
    if (childId && SAFE_CODE_RE.test(childId)) {
      kept.set("childId", childId);
    }
    const from = parsedParams.get("from");
    if (from === "parent" || from === "report") {
      kept.set("from", from);
    }
  } else {
    kept = pickLinkParams(routeSuffix, parsedParams);
  }

  const qs = kept.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** The validated page to open after signing in, in the account's language, or null for the default. */
export function resolveReturnPath(
  raw: string | undefined | null,
  targetLocale: Locale,
  allowedRoutes: readonly string[]
): string | null {
  const path =
    sanitizeReturnPath(raw, { locale: "en", allowedRoutes }) ??
    sanitizeReturnPath(raw, { locale: "id", allowedRoutes });
  return path && rewriteReturnPathLocale(path, targetLocale);
}
