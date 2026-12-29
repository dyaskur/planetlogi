import type {
  CurriculumSummary,
  DifficultyFilter,
  HOTSQuadrant,
  SkillView,
} from "@planetlogi/api-client";

export const DEFAULT_CURRICULUM_CODE = "SINGAPORE_MOE";
export const HOTS_CURRICULUM_CODE = "HOTS_WHEEL";
export const DIFFICULTY_FILTERS: readonly DifficultyFilter[] = [
  "all",
  "easy",
  "medium",
  "hard",
  "challenge",
];
export const DIFFICULTY_STORAGE_KEY = "pl_training_difficulty";
export const CURRICULUM_STORAGE_PREFIX = "pl_training_curriculum:";

export function loadSavedCurriculum(userId?: string | null): string | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${CURRICULUM_STORAGE_PREFIX}${userId}`);
    const trimmed = raw?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function saveCurriculumPreference(
  userId: string | null | undefined,
  curCode: string
): void {
  if (!userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${CURRICULUM_STORAGE_PREFIX}${userId}`, curCode);
  } catch {
    // ignore storage errors in restricted/private mode
  }
}

export function normalizeDifficultyFilter(raw: unknown): DifficultyFilter {
  if (typeof raw !== "string") return "all";
  const v = raw.trim().toLowerCase();
  if (
    v === "easy" ||
    v === "medium" ||
    v === "hard" ||
    v === "challenge" ||
    v === "all"
  ) {
    return v;
  }
  return "all";
}

export function loadSavedDifficulty(): DifficultyFilter {
  if (typeof window === "undefined") return "all";
  try {
    return normalizeDifficultyFilter(window.localStorage.getItem(DIFFICULTY_STORAGE_KEY));
  } catch {
    return "all";
  }
}

export function saveDifficultyPreference(diff: DifficultyFilter): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DIFFICULTY_STORAGE_KEY, diff);
  } catch {
    // ignore storage errors in restricted/private mode
  }
}

/**
 * The 9 heuristic codes emitted by GET /api/v1/training/hots.
 * Keep aligned with apps/api/internal/modules/training/service.go.
 */
export const HOTS_HEURISTIC_CODES = new Set([
  "DRAW_DIAGRAMS",
  "DRAW_MODELS",
  "MAKE_A_LIST",
  "ACT_IT_OUT",
  "WORK_BACKWARDS",
  "GUESS_AND_CHECK",
  "LOOK_FOR_PATTERNS",
  "MAKE_SUPPOSITION",
  "SIMPLIFY_PROBLEM",
]);

export interface TrainingSearch {
  curriculum?: string;
  grade?: number | string;
  skill?: string;
  difficulty?: DifficultyFilter;
  mode?: "mastery-check";
}

export interface AcademySearch {
  curriculum?: string;
  grade?: number | string;
  lesson?: string;
  skill?: string;
  question?: number | string;
  step?: string;
}

/**
 * TanStack Router's default parseSearch runs JSON.parse on query values, so inputs
 * like grade=true, curriculum=false, skill=null, grade=[], or grade=1e500 arrive
 * as booleans, null, objects/arrays, or Infinity. Preserve all defined values as
 * raw strings so validation can surface localized recovery instead of silently
 * dropping invalid parameters.
 */
function readStringParam(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }
  try {
    const serialized = JSON.stringify(value);
    return serialized && serialized.length > 0 ? serialized : undefined;
  } catch {
    return String(value);
  }
}

function readGradeParam(value: unknown): number | string | undefined {
  const raw = readStringParam(value);
  if (raw === undefined) return undefined;
  const parsed = parseValidGrade(raw);
  return parsed !== null ? parsed : raw;
}

function readQuestionParam(value: unknown): number | string | undefined {
  const raw = readStringParam(value);
  if (raw === undefined) return undefined;
  const parsed = parseValidQuestion(raw);
  return parsed !== null ? parsed : raw;
}

export function parseTrainingSearch(raw: Record<string, unknown>): TrainingSearch {
  const out: TrainingSearch = {};
  const curriculum = readStringParam(raw.curriculum);
  const grade = readGradeParam(raw.grade);
  const skill = readStringParam(raw.skill);
  const diffRaw = readStringParam(raw.difficulty);
  const modeRaw = readStringParam(raw.mode);
  if (curriculum !== undefined) out.curriculum = curriculum;
  if (grade !== undefined) out.grade = grade;
  if (skill !== undefined) out.skill = skill;
  if (diffRaw !== undefined) {
    const normalized = normalizeDifficultyFilter(diffRaw);
    if (normalized !== "all") {
      out.difficulty = normalized;
    }
  }
  if (modeRaw === "mastery-check") out.mode = "mastery-check";
  return out;
}

export function parseAcademySearch(raw: Record<string, unknown>): AcademySearch {
  const out: AcademySearch = {};
  const curriculum = readStringParam(raw.curriculum);
  const grade = readGradeParam(raw.grade);
  const lesson = readStringParam(raw.lesson);
  const skill = readStringParam(raw.skill);
  const question = readQuestionParam(raw.question);
  const step = readStringParam(raw.step);
  if (curriculum !== undefined) out.curriculum = curriculum;
  if (grade !== undefined) out.grade = grade;
  if (lesson !== undefined) out.lesson = lesson;
  if (skill !== undefined) out.skill = skill;
  if (question !== undefined) out.question = question;
  if (step !== undefined) out.step = step;
  return out;
}

export function parseValidQuestion(raw: number | string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 1 && raw <= 4 ? raw : null;
  }
  const trimmed = raw.trim();
  if (!/^[1-4]$/.test(trimmed)) return null;
  return Number(trimmed);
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
  difficulty?: DifficultyFilter | null;
  mode?: "mastery-check" | null;
}): TrainingSearch {
  const out: TrainingSearch = {};
  if (params.curriculum?.trim()) out.curriculum = params.curriculum.trim();
  if (params.grade !== undefined && params.grade !== null) {
    const grade = readGradeParam(params.grade);
    if (grade !== undefined) out.grade = grade;
  }
  if (params.skill?.trim()) out.skill = params.skill.trim();
  if (params.difficulty && params.difficulty !== "all") {
    out.difficulty = normalizeDifficultyFilter(params.difficulty);
  }
  if (params.mode === "mastery-check") out.mode = "mastery-check";
  return out;
}

export function buildAcademySearch(params: {
  curriculum?: string | null;
  grade?: number | string | null;
  lesson?: string | null;
  skill?: string | null;
  question?: number | string | null;
  step?: string | null;
}): AcademySearch {
  const out: AcademySearch = {};
  if (params.curriculum?.trim()) out.curriculum = params.curriculum.trim();
  if (params.grade !== undefined && params.grade !== null) {
    const grade = readGradeParam(params.grade);
    if (grade !== undefined) out.grade = grade;
  }
  if (params.lesson?.trim()) out.lesson = params.lesson.trim();
  if (params.skill?.trim()) out.skill = params.skill.trim();
  if (params.question !== undefined && params.question !== null) {
    const question = readQuestionParam(params.question);
    if (question !== undefined) out.question = question;
  }
  if (params.step?.trim()) out.step = params.step.trim();
  return out;
}

/**
 * Collects the actual skill codes emitted by GET /api/v1/training/hots?ageBand=ALL.
 */
export function collectHotsWheelSkillCodes(
  quadrants: readonly HOTSQuadrant[] | undefined
): Set<string> {
  const set = new Set<string>();
  for (const q of quadrants ?? []) {
    for (const h of q.heuristics ?? []) {
      for (const sk of h.skills ?? []) {
        set.add(sk.code);
      }
    }
  }
  return set;
}

/**
 * Checks whether a skill is actually selectable on the HOTS Constellation Wheel.
 * When live wheel membership is provided, trusts it exclusively; otherwise falls
 * back to verifying that heuristicCode is one of the 9 emitted wheel heuristics.
 */
export function isSkillOnHotsWheel(
  skill: Pick<SkillView, "curricula" | "heuristicCode"> & { code?: string },
  hotsWheelSkillCodes?: ReadonlySet<string>
): boolean {
  if (hotsWheelSkillCodes) {
    return Boolean(skill.code && hotsWheelSkillCodes.has(skill.code));
  }
  return Boolean(skill.heuristicCode && HOTS_HEURISTIC_CODES.has(skill.heuristicCode));
}

function isSkillAvailableInCurriculum(
  skill: Pick<SkillView, "curricula" | "heuristicCode"> & { code?: string },
  curriculumCode: string,
  hotsWheelSkillCodes?: ReadonlySet<string>
): boolean {
  if (!skill.curricula.includes(curriculumCode)) return false;
  if (curriculumCode === HOTS_CURRICULUM_CODE) {
    return isSkillOnHotsWheel(skill, hotsWheelSkillCodes);
  }
  return true;
}

/**
 * Returns true only when resolving the target curriculum genuinely requires
 * live GET /api/v1/training/hots?ageBand=ALL membership. Standard-track visits
 * and dual-listed skills that already have a supported non-HOTS curriculum do
 * not need to fetch (or fail on) the HOTS wheel endpoint.
 */
export function needsHotsWheelLookup(input: {
  skill?: Pick<SkillView, "curricula"> | null;
  curricula?: readonly CurriculumSummary[];
  requestedCurriculum?: string;
}): boolean {
  const { skill, curricula, requestedCurriculum } = input;
  if (!skill || !skill.curricula.includes(HOTS_CURRICULUM_CODE)) return false;
  if (requestedCurriculum === HOTS_CURRICULUM_CODE) return true;
  const supportedCodes = new Set((curricula ?? []).map((c) => c.code));
  if (
    requestedCurriculum &&
    requestedCurriculum !== HOTS_CURRICULUM_CODE &&
    supportedCodes.has(requestedCurriculum) &&
    skill.curricula.includes(requestedCurriculum)
  ) {
    return false;
  }
  const hasStandardTrack = skill.curricula.some(
    (code) => code !== HOTS_CURRICULUM_CODE && supportedCodes.has(code)
  );
  return !hasStandardTrack;
}

/**
 * Selects a supported curriculum code containing the given skill.
 * Preserves preferredCurriculum only when both the loaded curriculum catalog
 * and the skill itself support it (and, for HOTS_WHEEL, the skill is actually
 * present on the wheel). Prefers standard list tracks over HOTS_WHEEL when
 * choosing a default track for direct Academy visits.
 */
export function pickSupportedCurriculum(
  skill: Pick<SkillView, "curricula" | "heuristicCode"> & { code?: string },
  curricula: readonly CurriculumSummary[],
  preferredCurriculum?: string,
  hotsWheelSkillCodes?: ReadonlySet<string>
): string | null {
  const supportedCodes = new Set(curricula.map((c) => c.code));
  if (
    preferredCurriculum &&
    supportedCodes.has(preferredCurriculum) &&
    isSkillAvailableInCurriculum(skill, preferredCurriculum, hotsWheelSkillCodes)
  ) {
    return preferredCurriculum;
  }
  const standardMatch = skill.curricula.find(
    (code) => code !== HOTS_CURRICULUM_CODE && supportedCodes.has(code)
  );
  if (standardMatch) return standardMatch;
  if (
    supportedCodes.has(HOTS_CURRICULUM_CODE) &&
    isSkillAvailableInCurriculum(skill, HOTS_CURRICULUM_CODE, hotsWheelSkillCodes)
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
  | "curriculumMismatch"
  | "noSupportedCurriculum";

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
        actualGrade?: number;
        recoveryTarget: RecoveryTarget | null;
      };

export function resolveTrainingContext(input: {
  search: TrainingSearch;
  defaultGrade: number;
  curricula: readonly CurriculumSummary[];
  allSkills?: readonly SkillView[];
  hotsWheelSkillCodes?: ReadonlySet<string>;
  savedCurriculum?: string | null;
  profileCurriculum?: string | null;
  locale?: string;
}): TrainingContextResolution {
  const { search, curricula, allSkills, hotsWheelSkillCodes } = input;
  const safeDefaultGrade =
    Number.isInteger(input.defaultGrade) && input.defaultGrade >= 1 && input.defaultGrade <= 6
      ? input.defaultGrade
      : 1;
  const curriculumMap = new Map(curricula.map((c) => [c.code, c]));
  const ownCurriculum = [input.savedCurriculum, input.profileCurriculum, input.locale === "id" ? "KURIKULUM_MERDEKA" : undefined]
    .find((code): code is string => Boolean(code && curriculumMap.has(code)));
  const defaultCurriculum = ownCurriculum ?? curricula[0]?.code ?? DEFAULT_CURRICULUM_CODE;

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
    const supportedCode = pickSupportedCurriculum(
      skill,
      curricula,
      search.curriculum,
      hotsWheelSkillCodes
    );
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

  if (
    hasCurriculum &&
    !isSkillAvailableInCurriculum(matchedSkill, search.curriculum!, hotsWheelSkillCodes)
  ) {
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

  // Links without a track stay on the student's own list track when it has the skill.
  const supportedCurriculum = pickSupportedCurriculum(
    matchedSkill,
    curricula,
    ownCurriculum === HOTS_CURRICULUM_CODE ? undefined : ownCurriculum,
    hotsWheelSkillCodes
  );

  if (!hasCurriculum && !supportedCurriculum) {
    return {
      mode: "recovery",
      reason: "noSupportedCurriculum",
      curriculum: defaultCurriculum,
      grade: matchedSkill.grade,
      focusedSkillCode: null,
      requestedSkill: search.skill,
      recoveryTarget: null,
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
      actualGrade: matchedSkill.grade,
      recoveryTarget: makeRecoveryTarget(matchedSkill),
    };
  }

  const resolvedCurriculum = hasCurriculum ? search.curriculum! : supportedCurriculum;

  if (!resolvedCurriculum) {
    return {
      mode: "recovery",
      reason: "noSupportedCurriculum",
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
