import type { WebSessionPolicy } from "../../store/authStore";

export const TEACHER_SESSION_POLICY: WebSessionPolicy = {
  portal: "teacher",
  preserveObservedAssignmentDetailOnExpiry: false,
  clearAllQueriesOnExpiry: true,
};
