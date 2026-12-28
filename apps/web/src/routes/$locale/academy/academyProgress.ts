import type {
  AcademyLessonSummary,
  AcademyProgressSummary,
  AcademyResume,
  AcademyTopicsResponse,
  AcademyTopicSummary,
} from "@planetlogi/api-client";
import { buildAcademySearch, type AcademySearch } from "../training/practiceContext";

export type AcademyHubState =
  | {
      kind: "resume";
      resume: AcademyResume;
      progress: AcademyProgressSummary;
    }
  | {
      kind: "completed";
      progress: AcademyProgressSummary;
    }
  | {
      kind: "firstVisit";
      progress: AcademyProgressSummary;
    }
  | {
      kind: "unavailable";
    };

/**
 * Derives the hub/dashboard state from the batch topics response. Missing
 * progress data is an explicit unavailable state, never zero evidence.
 */
export function resolveAcademyHubState(
  data?: AcademyTopicsResponse | null
): AcademyHubState {
  if (!data || !data.progress) {
    return { kind: "unavailable" };
  }
  if (data.resume) {
    return { kind: "resume", resume: data.resume, progress: data.progress };
  }
  if (!data.progress.hasEvidence) {
    return { kind: "firstVisit", progress: data.progress };
  }
  return { kind: "completed", progress: data.progress };
}

export function lessonStarted(lesson: AcademyLessonSummary): boolean {
  return lesson.started ?? (lesson.completionPct > 0 || lesson.scrollEarned);
}

export function lessonCompleted(lesson: AcademyLessonSummary): boolean {
  return lesson.completed ?? (lesson.completionPct >= 100 || lesson.scrollEarned);
}

export function buildResumeSearch(resume: AcademyResume): AcademySearch {
  return buildAcademySearch({
    grade: resume.grade,
    lesson: resume.lessonCode,
    question:
      resume.nextStep === "DO_LEARN" && resume.nextQuestionIndex
        ? resume.nextQuestionIndex
        : undefined,
    step: resume.nextStep === "SELF_CHECK" ? "SELF_CHECK" : undefined,
  });
}

export function buildLessonRowSearch(
  lesson: AcademyLessonSummary,
  grade: number,
  curriculum?: string | null
): AcademySearch {
  const question =
    lesson.nextStep === "DO_LEARN" && lesson.nextQuestionIndex
      ? lesson.nextQuestionIndex
      : undefined;
  return buildAcademySearch({
    grade,
    curriculum: curriculum ?? undefined,
    lesson: lesson.code,
    question,
    step: lesson.nextStep === "SELF_CHECK" ? "SELF_CHECK" : undefined,
  });
}

export function firstLessonOf(
  topics: readonly AcademyTopicSummary[] | undefined
): { lesson: AcademyLessonSummary; grade: number } | null {
  for (const topic of topics ?? []) {
    for (const lesson of topic.lessons ?? []) {
      return { lesson, grade: topic.grade };
    }
  }
  return null;
}

export function firstUnstartedLessonOf(
  topics: readonly AcademyTopicSummary[] | undefined
): { lesson: AcademyLessonSummary; grade: number } | null {
  for (const topic of topics ?? []) {
    for (const lesson of topic.lessons ?? []) {
      if (!lessonStarted(lesson) && !lessonCompleted(lesson)) {
        return { lesson, grade: topic.grade };
      }
    }
  }
  return null;
}
