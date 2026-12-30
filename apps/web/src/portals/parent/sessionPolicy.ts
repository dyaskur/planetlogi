import type { WebSessionPolicy } from "../../store/authStore";

export const PARENT_SESSION_POLICY: WebSessionPolicy = {
  portal: "parent",
  preserveObservedAssignmentDetailOnExpiry: false,
  clearAllQueriesOnExpiry: true,
};
