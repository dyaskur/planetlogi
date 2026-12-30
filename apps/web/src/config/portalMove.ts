import { buildPortalUrl, resolvePortalOrigin } from "./portalUrls";

export type MovedPortal = "student" | "parent" | "teacher";

export const MOVED_PORTALS: readonly MovedPortal[] = ["student", "parent", "teacher"];

const SEGMENT_OWNER = new Map<string, MovedPortal>([
  ...[
    "dashboard", "daily-orbit", "streak", "training", "report", "exp-level", "academy",
    "astro-quiz", "super-nova", "stories", "astro-buddy", "showcase", "achievement",
    "star-duels", "star-crew", "events", "brain-galaxy",
  ].map((segment): [string, MovedPortal] => [segment, "student"]),
  ["parent", "parent"],
  ["teacher", "teacher"],
]);

const PATH_RE = /^\/(?:en|id)((?:\/[A-Za-z0-9._-]{1,64})+)\/?$/;
const VALUE_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const ALLOWED_PARAMS = [
  "curriculum", "grade", "skill", "difficulty", "mode", "lesson", "question", "step", "tab",
  "childId", "from",
];

export function portalForRole(role: string | undefined): MovedPortal | null {
  if (role === "STUDENT") return "student";
  if (role === "PARENT") return "parent";
  // ADMIN also uses the teacher pages, so it follows the page rather than the role.
  return role === "TEACHER" || role === "SCHOOL_ADMIN" ? "teacher" : null;
}

/** The new home of an old bookmark, or null when the page's audience is unclear or has not moved. */
export function buildMovedUrl(pathname: string, search: string): string | null {
  const rest = PATH_RE.exec(pathname)?.[1];
  if (!rest || rest.includes("..")) return null;
  const params = new URLSearchParams(search);

  let portal = SEGMENT_OWNER.get(rest.split("/")[1] ?? "");
  if (rest === "/profile-settings/subscription") portal = "parent";
  // Parents and students share this print page. Only a parent's link names a child.
  if (rest === "/report/print") portal = params.has("childId") ? "parent" : undefined;
  if (!portal) return null;

  const origin = resolvePortalOrigin(portal, { allowDevDefault: false });
  if (!origin) return null;
  const kept = new URLSearchParams();
  for (const key of ALLOWED_PARAMS) {
    const value = params.get(key);
    if (value && VALUE_RE.test(value)) kept.set(key, value);
  }
  const query = kept.toString();
  return `${origin}${pathname}${query ? `?${query}` : ""}`;
}

export function movedLoginUrl(portal: MovedPortal, locale: "en" | "id"): string | null {
  return buildPortalUrl(portal, locale, "login", { allowDevDefault: false });
}
