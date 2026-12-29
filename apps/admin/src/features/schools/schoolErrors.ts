import { ApiError } from "@planetlogi/api-client";

export function schoolCreateErrorKey(err: unknown): string {
  if (!(err instanceof ApiError)) return "teacher-admin:admin.schoolCreateError";
  if (err.status === 403) return "admin-app:schoolErrors.permissionDenied";
  if (err.status === 409) return "teacher-admin:admin.schoolConflictError";
  const detail = (err.detail ?? "").toLowerCase();
  if (detail.includes("school name")) return "admin-app:schoolErrors.invalidName";
  if (detail.includes("countrycode")) return "admin-app:schoolErrors.invalidCountry";
  if (detail.includes("timezone")) return "admin-app:schoolErrors.invalidTimezone";
  if (detail.includes("rollovermonth")) return "admin-app:schoolErrors.invalidRolloverMonth";
  if (detail.includes("rolloverday")) return "admin-app:schoolErrors.invalidRolloverDay";
  if (detail.includes("licenseseats")) return "admin-app:schoolErrors.invalidLicenseSeats";
  return "teacher-admin:admin.schoolCreateError";
}

export function staffAddErrorKey(err: unknown): string {
  if (!(err instanceof ApiError)) return "teacher-admin:admin.staffAddError";
  if (err.status === 403) return "admin-app:schoolErrors.permissionDenied";
  if (err.status === 404) return "admin-app:schoolErrors.schoolNotFound";
  const detail = (err.detail ?? "").toLowerCase();
  if (err.status === 409) {
    if (detail.includes("already belongs to")) return "admin-app:schoolErrors.incompatibleRole";
    if (detail.includes("already a member")) return "admin-app:schoolErrors.alreadyMember";
    return "teacher-admin:admin.staffConflictError";
  }
  if (detail.includes("valid email")) return "admin-app:schoolErrors.invalidEmail";
  if (detail.includes("role must be")) return "admin-app:schoolErrors.invalidRole";
  if (detail.includes("at most 100")) return "admin-app:schoolErrors.displayNameMax";
  if (detail.includes("displayname")) return "admin-app:schoolErrors.displayNameRequired";
  return "teacher-admin:admin.staffAddError";
}

export function staffRevokeErrorKey(err: unknown): string {
  if (!(err instanceof ApiError)) return "teacher-admin:admin.revokeStaffError";
  if (err.status === 403) return "admin-app:schoolErrors.permissionDenied";
  if (err.status === 404) {
    const detail = (err.detail ?? "").toLowerCase();
    if (detail.includes("member")) return "admin-app:schoolErrors.memberNotFound";
    if (detail.includes("school")) return "admin-app:schoolErrors.schoolNotFound";
  }
  return "teacher-admin:admin.revokeStaffError";
}
