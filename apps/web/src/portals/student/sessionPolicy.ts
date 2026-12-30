import type { WebSessionPolicy } from "../../store/authStore";

export const STUDENT_SESSION_POLICY: WebSessionPolicy = {
  portal: "student",
  preserveObservedAssignmentDetailOnExpiry: true,
  clearAllQueriesOnExpiry: false,
};
