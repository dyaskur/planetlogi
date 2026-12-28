export const ACADEMY_ALL_CURRICULA = "ALL";

export function academyCurriculumStorageKey(accountId: string): string {
  return `planetlogi:academy-curriculum:${accountId}`;
}

/**
 * Reads an optional saved Space Academy curriculum preference for the given
 * signed-in account. Returns undefined when unavailable, blocked by browser
 * storage policies, or unset. Never infers a curriculum from locale.
 */
export function readSavedAcademyCurriculum(accountId: string | null | undefined): string | undefined {
  if (!accountId || typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(academyCurriculumStorageKey(accountId))?.trim();
    if (!raw || raw === ACADEMY_ALL_CURRICULA) return undefined;
    return raw;
  } catch {
    return undefined;
  }
}

/**
 * Persists (or clears when empty/"ALL") the user's explicit Space Academy
 * curriculum choice. Failures in private/restricted browsing modes are ignored.
 */
export function writeSavedAcademyCurriculum(
  accountId: string | null | undefined,
  curriculum: string | undefined
): void {
  if (!accountId || typeof window === "undefined") return;
  try {
    const key = academyCurriculumStorageKey(accountId);
    const trimmed = curriculum?.trim();
    if (!trimmed || trimmed === ACADEMY_ALL_CURRICULA) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, trimmed);
    }
  } catch {
    // Ignore storage errors (e.g., private browsing quota/restrictions).
  }
}
