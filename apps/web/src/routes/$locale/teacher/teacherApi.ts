import {
  type BulkAssignmentRecord,
  type Classroom,
  type StudentRosterItem,
  type TopicHeatmapCell,
} from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";

export interface ExtendedStudentRosterItem extends StudentRosterItem {
  accountProvisioned?: boolean;
}

export interface ExtendedClassroom extends Omit<Classroom, "students"> {
  schoolId?: string;
  rolloverMonth?: number;
  rolloverDay?: number;
  timezone?: string;
  currentCalendarAcademicYear?: number;
  nextRolloverDate?: string;
  rolloverEligible?: boolean;
  students: ExtendedStudentRosterItem[];
}

export interface ExtendedHeatmapCell extends TopicHeatmapCell {
  attemptedCount?: number;
  studentCount?: number;
}

export interface ExtendedBulkAssignmentRecord extends BulkAssignmentRecord {
  completedCount?: number;
}

export function runSchoolRollover(payload: {
  schoolId?: string;
  academicYear: number;
}) {
  return apiClient.runAnnualRollover(payload.academicYear, payload.schoolId);
}
