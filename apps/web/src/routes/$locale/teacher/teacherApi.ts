import {
  ApiError,
  type BulkAssignmentRecord,
  type Classroom,
  type StudentRosterItem,
  type TopicHeatmapCell,
} from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (typeof window !== "undefined" ? "" : "http://localhost:8080");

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

export interface SchoolRolloverResult {
  schoolId?: string;
  schoolName?: string;
  targetYear: number;
  rolloverDate?: string;
  alreadyRan: boolean;
  classesUpdated?: number;
  promotedCount: number;
  alumniCount: number;
}

async function parseErrorDetail(res: Response): Promise<string | undefined> {
  try {
    const data = (await res.json()) as { detail?: string; message?: string };
    return data.detail ?? data.message;
  } catch {
    return undefined;
  }
}

export async function runSchoolRollover(payload: {
  schoolId?: string;
  academicYear: number;
}): Promise<SchoolRolloverResult> {
  const send = () =>
    fetch(`${API_BASE}/api/v1/teacher/rollover`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

  let res = await send();
  if (res.status === 401) {
    try {
      await apiClient.refresh();
      res = await send();
    } catch {
      const detail = await parseErrorDetail(res);
      throw new ApiError(res.status, detail ?? "Authentication required", detail, true);
    }
  }
  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    throw new ApiError(res.status, detail ?? `Request failed (${res.status})`, detail);
  }
  return (await res.json()) as SchoolRolloverResult;
}
