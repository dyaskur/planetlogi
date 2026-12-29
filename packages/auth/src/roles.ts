import { ApiError, type Principal, type Role } from "@planetlogi/api-client";

export const CMS_ROLES: readonly Role[] = ["ADMIN", "CONTENT_EDITOR"];
export const SCHOOL_ONBOARDING_ROLES: readonly Role[] = ["ADMIN"];
export const TEACHER_PORTAL_ROLES: readonly Role[] = ["TEACHER", "SCHOOL_ADMIN", "ADMIN"];

export function hasRole(
  principal: Pick<Principal, "role"> | null | undefined,
  allowed: readonly Role[]
): boolean {
  return principal != null && allowed.includes(principal.role);
}

export function canAccessAdminCms(
  principal: Pick<Principal, "role"> | null | undefined
): boolean {
  return hasRole(principal, CMS_ROLES);
}

export function canManageSchools(
  principal: Pick<Principal, "role"> | null | undefined
): boolean {
  return hasRole(principal, SCHOOL_ONBOARDING_ROLES);
}

export function canAccessTeacherPortal(
  principal: Pick<Principal, "role"> | null | undefined
): boolean {
  return hasRole(principal, TEACHER_PORTAL_ROLES);
}

export function isStudent(
  principal: Pick<Principal, "role"> | null | undefined
): boolean {
  return principal?.role === "STUDENT";
}

export function isParent(
  principal: Pick<Principal, "role"> | null | undefined
): boolean {
  return principal?.role === "PARENT";
}

/** Identity segment for query keys of account-scoped data, so late responses for a previous
 * account can never be read by the next one. */
export function accountScope(user: Pick<Principal, "id"> | null | undefined): string {
  return user?.id ?? "guest";
}

export function isUnauthenticatedError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

export function resolveApiUrlWithBase(apiBase: string, path: string): string {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  const base = apiBase.replace(/\/+$/, "");
  if (!base) return path;
  return path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;
}
