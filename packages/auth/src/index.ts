export {
  createAuthStore,
  type AccountChangeEvent,
  type ApiClient,
  type AuthState,
  type AuthStoreInstance,
  type CreateAuthStoreOptions,
} from "./createAuthStore";

export {
  CMS_ROLES,
  SCHOOL_ONBOARDING_ROLES,
  TEACHER_PORTAL_ROLES,
  accountScope,
  canAccessAdminCms,
  canAccessTeacherPortal,
  canManageSchools,
  hasRole,
  isParent,
  isStudent,
  isUnauthenticatedError,
  resolveApiUrlWithBase,
} from "./roles";
