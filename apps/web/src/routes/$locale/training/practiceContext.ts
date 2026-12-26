import type { CurriculumSummary, SkillView } from "@planetlogi/api-client";

export const DEFAULT_CURRICULUM_CODE = "SINGAPORE_MOE";
export const HOTS_CURRICULUM_CODE = "HOTS_WHEEL";

export interface TrainingSearch {
  curriculum?: string;
  grade?: number | string;
  skill?: string;
}

export interface AcademySearch {
  curriculum?: string;
  grade?: number | string;
  lesson?: string;
  skill?: string;
}

function readStringParam(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function readGradeParam(value: unknown): number | string | undefined {
  const raw = readStringParam(value);
  if (!raw) return undefined;
  const parsed = parseValidGrade(raw);
  return parsed !== null ? parsed : raw;
}

export function parseTrainingSearch(raw: Record<string, unknown>): TrainingSearch {
  const out: TrainingSearch = {};
  const curriculum = readStringParam(raw.curriculum);
  const grade = readGradeParam(raw.grade);
  const skill = readStringParam(raw.skill);
  if (curriculum) out.curriculum = curriculum;
  if (grade !== undefined) out.grade = grade;
  if (skill) out.skill = skill;
  return out;
}

export function parseAcademySearch(raw: Record<string, unknown>): AcademySearch {
  const out: AcademySearch = {};
  const curriculum = readStringParam(raw.curriculum);
  const grade = readGradeParam(raw.grade);
  const lesson = readStringParam(raw.lesson);
  const skill = readStringParam(raw.skill);
  if (curriculum) out.curriculum = curriculum;
  if (grade !== undefined) out.grade = grade;
  if (lesson) out.lesson = lesson;
  if (skill) out.skill = skill;
  return out;
}

export function parseValidGrade(raw: number | string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 1 && raw <= 6 ? raw : null;
  }
  const trimmed = raw.trim();
  if (!/^[1-6]$/.test(trimmed)) return null;
  return Number(trimmed);
}

export function buildTrainingSearch(params: {
  curriculum?: string | null;
  grade?: number | string | null;
  skill?: string | null;
}): TrainingSearch {
  const out: TrainingSearch = {};
  if (params.curriculum?.trim()) out.curriculum = params.curriculum.trim();
  const grade = readGradeParam(params.grade);
  if (grade !== undefined) out.grade = grade;
  if (params.skill?.trim()) out.skill = params.skill.trim();
  return out;
}

export function buildAcademySearch(params: {
  curriculum?: string | null;
  grade?: number | string | null;
  lesson?: string | null;
  skill?: string | null;
}): AcademySearch {
  const out: AcademySearch = {};
  if (params.curriculum?.trim()) out.curriculum = params.curriculum.trim();
  const grade = readGradeParam(params.grade);
  if (grade !== undefined) out.grade = grade;
  if (params.lesson?.trim()) out.lesson = params.lesson.trim();
  if (params.skill?.trim()) out.skill = params.skill.trim();
  return out;
}

/**
 * Selects a supported curriculum code containing the given skill.
 * Preserves preferredCurriculum only when both the loaded curriculum catalog
 * and the skill itself support it. Prefers standard list tracks over HOTS_WHEEL
 * when choosing a default track for direct Academy visits.
 */
export function pickSupportedCurriculum(
  skill: Pick<SkillView, "curricula">,
  curricula: readonly CurriculumSummary[],
  preferredCurriculum?: string
): string | null {
  const supportedCodes = new Set(curricula.map((c) => c.code));
  if (
    preferredCurriculum &&
    supportedCodes.has(preferredCurriculum) &&
    skill.curricula.includes(preferredCurriculum)
  ) {
    return preferredCurriculum;
  }
  const standardMatch = skill.curricula.find(
    (code) => code !== HOTS_CURRICULUM_CODE && supportedCodes.has(code)
  );
  if (standardMatch) return standardMatch;
  if (
    skill.curricula.includes(HOTS_CURRICULUM_CODE) &&
    supportedCodes.has(HOTS_CURRICULUM_CODE)
  ) {
    return HOTS_CURRICULUM_CODE;
  }
  return null;
}

export interface RecoveryTarget {
  curriculum: string;
  curriculumName: string;
  grade: number;
  skill: string;
  skillName: string;
}

export type TrainingContextReason =
  | "invalidCurriculum"
  | "invalidGrade"
  | "missingSkill"
  | "gradeMismatch"
  | "curriculumMismatch";

export type TrainingContextResolution =
  | {
      mode: "ordinary";
      curriculum: string;
      grade: number;
      focusedSkillCode: null;
    }
  | {
      mode: "ready";
      curriculum: string;
      grade: number;
      focusedSkillCode: string | null;
    }
  | {
      mode: "recovery";
      reason: TrainingContextReason;
      curriculum: string;
      grade: number;
      focusedSkillCode: null;
      requestedCurriculum?: string;
      requestedCurriculumName?: string;
      requestedGrade?: string;
      requestedSkill?: string;
      recoveryTarget: RecoveryTarget | null;
    };

export function resolveTrainingContext(input: {
  search: TrainingSearch;
  defaultGrade: number;
  curricula: readonly CurriculumSummary[];
  allSkills?: readonly SkillView[];
}): TrainingContextResolution {
  const { search, curricula, allSkills } = input;
  const safeDefaultGrade =
    Number.isInteger(input.defaultGrade) && input.defaultGrade >= 1 && input.defaultGrade <= 6
      ? input.defaultGrade
      : 1;
  const curriculumMap = new Map(curricula.map((c) => [c.code, c]));
  const defaultCurriculum = curriculumMap.has(DEFAULT_CURRICULUM_CODE)
    ? DEFAULT_CURRICULUM_CODE
    : (curricula[0]?.code ?? DEFAULT_CURRICULUM_CODE);

  const hasCurriculum = Boolean(search.curriculum);
  const hasGrade = search.grade !== undefined;
  const hasSkill = Boolean(search.skill);

  if (!hasCurriculum && !hasGrade && !hasSkill) {
    return {
      mode: "ordinary",
      curriculum: defaultCurriculum,
      grade: safeDefaultGrade,
      focusedSkillCode: null,
    };
  }

  const parsedGrade = parseValidGrade(search.grade);
  const curriculumValid = !hasCurriculum || curriculumMap.has(search.curriculum!);
  const matchedSkill = hasSkill ? allSkills?.find((s) => s.code === search.skill) : undefined;

  const makeRecoveryTarget = (skill: SkillView | undefined): RecoveryTarget | null => {
    if (!skill) return null;
    const supportedCode = pickSupportedCurriculum(skill, curricula, search.curriculum);
    if (!supportedCode) return null;
    const supportedCur = curriculumMap.get(supportedCode);
    return {
      curriculum: supportedCode,
      curriculumName: supportedCur?.name ?? supportedCode,
      grade: skill.grade,
      skill: skill.code,
      skillName: skill.name,
    };
  };

  if (hasCurriculum && !curriculumValid) {
    return {
      mode: "recovery",
      reason: "invalidCurriculum",
      curriculum: defaultCurriculum,
      grade: parsedGrade ?? safeDefaultGrade,
      focusedSkillCode: null,
      requestedCurriculum: search.curriculum,
      requestedGrade: search.grade !== undefined ? String(search.grade) : undefined,
      requestedSkill: search.skill,
      recoveryTarget: makeRecoveryTarget(matchedSkill),
    };
  }

  if (hasGrade && parsedGrade === null) {
    return {
      mode: "recovery",
      reason: "invalidGrade",
      curriculum: hasCurriculum ? search.curriculum! : defaultCurriculum,
      grade: safeDefaultGrade,
      focusedSkillCode: null,
      requestedCurriculum: search.curriculum,
      requestedGrade: search.grade !== undefined ? String(search.grade) : undefined,
      requestedSkill: search.skill,
      recoveryTarget: makeRecoveryTarget(matchedSkill),
    };
  }

  if (!hasSkill) {
    return {
      mode: "ready",
      curriculum: hasCurriculum ? search.curriculum! : defaultCurriculum,
      grade: parsedGrade ?? safeDefaultGrade,
      focusedSkillCode: null,
    };
  }

  if (!matchedSkill) {
    return {
      mode: "recovery",
      reason: "missingSkill",
      curriculum: hasCurriculum ? search.curriculum! : defaultCurriculum,
      grade: parsedGrade ?? safeDefaultGrade,
      focusedSkillCode: null,
      requestedCurriculum: search.curriculum,
      requestedGrade: search.grade !== undefined ? String(search.grade) : undefined,
      requestedSkill: search.skill,
      recoveryTarget: null,
    };
  }

  if (hasCurriculum && !matchedSkill.curricula.includes(search.curriculum!)) {
    const requestedCur = curriculumMap.get(search.curriculum!);
    return {
      mode: "recovery",
      reason: "curriculumMismatch",
      curriculum: search.curriculum!,
      grade: parsedGrade ?? safeDefaultGrade,
      focusedSkillCode: null,
      requestedCurriculum: search.curriculum,
      requestedCurriculumName: requestedCur?.name ?? search.curriculum,
      requestedGrade: search.grade !== undefined ? String(search.grade) : undefined,
      requestedSkill: search.skill,
      recoveryTarget: makeRecoveryTarget(matchedSkill),
    };
  }

  if (parsedGrade !== null && matchedSkill.grade !== parsedGrade) {
    return {
      mode: "recovery",
      reason: "gradeMismatch",
      curriculum: hasCurriculum ? search.curriculum! : defaultCurriculum,
      grade: parsedGrade,
      focusedSkillCode: null,
      requestedCurriculum: search.curriculum,
      requestedGrade: search.grade !== undefined ? String(search.grade) : undefined,
      requestedSkill: search.skill,
      recoveryTarget: makeRecoveryTarget(matchedSkill),
    };
  }

  const resolvedCurriculum = hasCurriculum
    ? search.curriculum!
    : pickSupportedCurriculum(matchedSkill, curricula);

  if (!resolvedCurriculum) {
    return {
      mode: "recovery",
      reason: "curriculumMismatch",
      curriculum: defaultCurriculum,
      grade: matchedSkill.grade,
      focusedSkillCode: null,
      requestedSkill: search.skill,
      recoveryTarget: null,
    };
  }

  return {
    mode: "ready",
    curriculum: resolvedCurriculum,
    grade: matchedSkill.grade,
    focusedSkillCode: matchedSkill.code,
  };
}
