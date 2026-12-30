import type { WebSessionPolicy } from "../../store/authStore";

export const PUBLIC_SESSION_POLICY: WebSessionPolicy = {
  portal: "public",
  preserveObservedAssignmentDetailOnExpiry: false,
  clearAllQueriesOnExpiry: true,
};
