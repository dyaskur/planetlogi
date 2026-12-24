import {
  type BulkAssignmentRecord,
  type Classroom,
  type StudentRosterItem,
  type TopicHeatmapCell,
} from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";

export type ExtendedStudentRosterItem = StudentRosterItem;

export type ExtendedClassroom = Omit<Classroom, "students"> & {
  students: ExtendedStudentRosterItem[];
};

export type ExtendedHeatmapCell = TopicHeatmapCell;

export type ExtendedBulkAssignmentRecord = BulkAssignmentRecord;

export function runSchoolRollover(payload: {
  schoolId?: string;
  academicYear: number;
}) {
  return apiClient.runAnnualRollover(payload.academicYear, payload.schoolId);
}

export function reissueStudentCredential(classId: string, studentId: string) {
  return apiClient.reissueTeacherStudentCredential(classId, studentId);
}
