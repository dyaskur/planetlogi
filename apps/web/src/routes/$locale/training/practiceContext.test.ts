import { afterEach, describe, expect, it, vi } from "vitest";
import type { CurriculumSummary, SkillView } from "@planetlogi/api-client";
import {
  CURRICULUM_STORAGE_PREFIX,
  buildAcademySearch,
  buildTrainingSearch,
  collectHotsWheelSkillCodes,
  isSkillOnHotsWheel,
  loadSavedCurriculum,
  needsHotsWheelLookup,
  parseAcademySearch,
  parseTrainingSearch,
  parseValidGrade,
  pickSupportedCurriculum,
  resolveTrainingContext,
  saveCurriculumPreference,
} from "./practiceContext";

const CURRICULA: CurriculumSummary[] = [
  { code: "KURIKULUM_MERDEKA", name: "Kurikulum Merdeka", description: "", skillCount: 2 },
  { code: "SINGAPORE_MOE", name: "Singapore Math MOE", description: "", skillCount: 2 },
  { code: "CAMBRIDGE_0096", name: "Cambridge Primary 0096", description: "", skillCount: 1 },
  { code: "HOTS_WHEEL", name: "HOTS Constellation", description: "", skillCount: 1 },
];

const SKILLS: SkillView[] = [
  {
    code: "num-div-remainder",
    name: "Division with Remainders",
    grade: 3,
    topicCode: "mul-div",
    topicName: "Multiplication & Division",
    curricula: ["KURIKULUM_MERDEKA", "SINGAPORE_MOE"],
    category: "CORE",
    difficulty: 3,
    templateCode: "g3_div_with_remainder",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
  {
    code: "hots-only-skill",
    name: "HOTS Only Strategy",
    grade: 4,
    topicCode: "hots",
    topicName: "HOTS",
    curricula: ["HOTS_WHEEL"],
    category: "HOTS",
    difficulty: 4,
    heuristicCode: "WORK_BACKWARDS",
    ageBand: "8-11",
    templateCode: "g4_work_backwards_hots",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
  {
    code: "wp-sum-difference",
    name: "Sum & Difference Model",
    grade: 3,
    topicCode: "word-problems",
    topicName: "Word Problems",
    curricula: ["HOTS_WHEEL", "CHALLENGING_MATHS", "SINGAPORE_MOE"],
    category: "HOTS",
    difficulty: 4,
    templateCode: "g3_hots_sum_diff",
    nationalAvgPct: null,
    attemptsCount: 0,
    correctCount: 0,
    proficiencyPct: 0,
    proficiencyTier: "INCOMPLETE",
    bestSessionScore: 0,
    bestStars: 0,
  },
];

const CURRICULA_WITH_CHALLENGING: CurriculumSummary[] = [
  ...CURRICULA,
  { code: "CHALLENGING_MATHS", name: "Challenging Maths", description: "", skillCount: 1 },
];

describe("practiceContext helpers", () => {
  it("parses and trims search params while preserving invalid raw values", () => {
    expect(parseTrainingSearch({ curriculum: " KURIKULUM_MERDEKA ", grade: "99", skill: "  " })).toEqual({
      curriculum: "KURIKULUM_MERDEKA",
      grade: "99",
    });
    expect(parseAcademySearch({ lesson: " g3-md-l1 ", grade: 3, curriculum: "SINGAPORE_MOE", skill: "num-div-remainder" })).toEqual({
      lesson: "g3-md-l1",
      grade: 3,
      curriculum: "SINGAPORE_MOE",
      skill: "num-div-remainder",
    });
  });

  it("validates grades strictly as integers 1 through 6", () => {
    expect(parseValidGrade("1")).toBe(1);
    expect(parseValidGrade("6")).toBe(6);
    expect(parseValidGrade("0")).toBeNull();
    expect(parseValidGrade("7")).toBeNull();
    expect(parseValidGrade("3.5")).toBeNull();
    expect(parseValidGrade("abc")).toBeNull();
    expect(parseValidGrade(undefined)).toBeNull();
  });

  it("picks preferred curriculum only when supported by both catalog and skill", () => {
    expect(pickSupportedCurriculum(SKILLS[0]!, CURRICULA, "KURIKULUM_MERDEKA")).toBe("KURIKULUM_MERDEKA");
    expect(pickSupportedCurriculum(SKILLS[0]!, CURRICULA, "CAMBRIDGE_0096")).toBe("KURIKULUM_MERDEKA");
    expect(pickSupportedCurriculum(SKILLS[0]!, CURRICULA, "FAKE")).toBe("KURIKULUM_MERDEKA");
    expect(pickSupportedCurriculum(SKILLS[1]!, CURRICULA)).toBe("HOTS_WHEEL");
    expect(pickSupportedCurriculum({ curricula: ["OLD_TRACK"] }, CURRICULA)).toBeNull();
  });

  it("resolves curriculum by address, account, profile, language, then catalog order", () => {
    const base = { defaultGrade: 1, curricula: CURRICULA, locale: "id", savedCurriculum: "CAMBRIDGE_0096", profileCurriculum: "SINGAPORE_MOE" };
    expect(resolveTrainingContext({ ...base, search: { curriculum: "HOTS_WHEEL" } }).curriculum).toBe("HOTS_WHEEL");
    expect(resolveTrainingContext({ ...base, search: {} }).curriculum).toBe("CAMBRIDGE_0096");
    expect(resolveTrainingContext({ ...base, savedCurriculum: "removed", search: {} }).curriculum).toBe("SINGAPORE_MOE");
    expect(resolveTrainingContext({ ...base, savedCurriculum: "removed", profileCurriculum: "also-removed", search: {} }).curriculum).toBe("KURIKULUM_MERDEKA");
    expect(resolveTrainingContext({ ...base, savedCurriculum: null, profileCurriculum: null, search: {} }).curriculum).toBe("KURIKULUM_MERDEKA");
    expect(resolveTrainingContext({ ...base, locale: "id", savedCurriculum: null, profileCurriculum: null, curricula: CURRICULA.slice(1), search: {} }).curriculum).toBe("SINGAPORE_MOE");
    expect(resolveTrainingContext({ ...base, locale: "en", savedCurriculum: null, profileCurriculum: null, curricula: CURRICULA.slice(1), search: {} }).curriculum).toBe("SINGAPORE_MOE");
  });

  it("opens a linked skill on the student's own track when that track has it", () => {
    const linked = (savedCurriculum: string | null) =>
      resolveTrainingContext({
        search: { grade: 3, skill: "num-div-remainder" },
        defaultGrade: 3,
        curricula: CURRICULA,
        allSkills: SKILLS,
        savedCurriculum,
        locale: "en",
      });
    expect(linked("SINGAPORE_MOE")).toMatchObject({
      mode: "ready",
      curriculum: "SINGAPORE_MOE",
      focusedSkillCode: "num-div-remainder",
    });
    for (const elsewhere of [null, "CAMBRIDGE_0096", "HOTS_WHEEL"]) {
      expect(linked(elsewhere)).toMatchObject({ mode: "ready", curriculum: "KURIKULUM_MERDEKA" });
    }
  });

  it("returns ordinary mode when no context params exist", () => {
    expect(resolveTrainingContext({ search: {}, defaultGrade: 2, curricula: CURRICULA })).toEqual({
      mode: "ordinary",
      curriculum: "KURIKULUM_MERDEKA",
      grade: 2,
      focusedSkillCode: null,
    });
  });

  it("resolves valid non-default curriculum, grade, and skill", () => {
    expect(
      resolveTrainingContext({
        search: { curriculum: "KURIKULUM_MERDEKA", grade: "3", skill: "num-div-remainder" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toEqual({
      mode: "ready",
      curriculum: "KURIKULUM_MERDEKA",
      grade: 3,
      focusedSkillCode: "num-div-remainder",
    });
  });

  it("resolves missing curriculum/grade from the loaded skill catalog", () => {
    expect(
      resolveTrainingContext({
        search: { skill: "hots-only-skill" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toEqual({
      mode: "ready",
      curriculum: "HOTS_WHEEL",
      grade: 4,
      focusedSkillCode: "hots-only-skill",
    });
  });

  it("reports invalid curriculum, invalid grade, removed skill, grade mismatch, and curriculum mismatch", () => {
    expect(
      resolveTrainingContext({
        search: { curriculum: "BOGUS", grade: "3", skill: "num-div-remainder" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "invalidCurriculum",
      focusedSkillCode: null,
      recoveryTarget: { curriculum: "KURIKULUM_MERDEKA", grade: 3, skill: "num-div-remainder" },
    });

    expect(
      resolveTrainingContext({
        search: { curriculum: "KURIKULUM_MERDEKA", grade: "9", skill: "num-div-remainder" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "invalidGrade",
      focusedSkillCode: null,
      recoveryTarget: { curriculum: "KURIKULUM_MERDEKA", grade: 3, skill: "num-div-remainder" },
    });

    expect(
      resolveTrainingContext({
        search: { curriculum: "KURIKULUM_MERDEKA", grade: "3", skill: "removed-skill" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "missingSkill",
      focusedSkillCode: null,
      recoveryTarget: null,
    });

    expect(
      resolveTrainingContext({
        search: { curriculum: "KURIKULUM_MERDEKA", grade: "1", skill: "num-div-remainder" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "gradeMismatch",
      focusedSkillCode: null,
      recoveryTarget: { curriculum: "KURIKULUM_MERDEKA", grade: 3, skill: "num-div-remainder" },
    });

    expect(
      resolveTrainingContext({
        search: { curriculum: "CAMBRIDGE_0096", grade: "3", skill: "num-div-remainder" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "curriculumMismatch",
      focusedSkillCode: null,
      recoveryTarget: { curriculum: "KURIKULUM_MERDEKA", grade: 3, skill: "num-div-remainder" },
    });
  });

  it("preserves JSON-parsed invalid query values for recovery instead of dropping them", () => {
    expect(parseTrainingSearch({ curriculum: false, grade: true, skill: null })).toEqual({
      curriculum: "false",
      grade: "true",
      skill: "null",
    });
    expect(parseTrainingSearch({ grade: Infinity })).toEqual({ grade: "Infinity" });
    expect(parseTrainingSearch({ grade: [] })).toEqual({ grade: "[]" });
    expect(parseTrainingSearch({ curriculum: {} })).toEqual({ curriculum: "{}" });
    expect(parseAcademySearch({ grade: true, curriculum: false, skill: null, lesson: false })).toEqual({
      grade: "true",
      curriculum: "false",
      skill: "null",
      lesson: "false",
    });
  });

  it("requires actual HOTS wheel membership or heuristicCode for HOTS_WHEEL", () => {
    const sumDiff = SKILLS[2]!;
    const hotsOnly = SKILLS[1]!;

    // No heuristicCode -> excluded from HOTS_WHEEL even when listed in curricula
    expect(isSkillOnHotsWheel(sumDiff)).toBe(false);
    expect(
      pickSupportedCurriculum(sumDiff, CURRICULA_WITH_CHALLENGING, "HOTS_WHEEL")
    ).toBe("CHALLENGING_MATHS");
    expect(
      resolveTrainingContext({
        search: { curriculum: "HOTS_WHEEL", grade: 3, skill: "wp-sum-difference" },
        defaultGrade: 1,
        curricula: CURRICULA_WITH_CHALLENGING,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "curriculumMismatch",
      requestedCurriculum: "HOTS_WHEEL",
      recoveryTarget: { curriculum: "CHALLENGING_MATHS", grade: 3, skill: "wp-sum-difference" },
    });

    // Live wheel membership overrides heuristicCode
    const emptyWheel = collectHotsWheelSkillCodes([]);
    expect(isSkillOnHotsWheel(hotsOnly, emptyWheel)).toBe(false);
    expect(pickSupportedCurriculum(hotsOnly, CURRICULA, "HOTS_WHEEL", emptyWheel)).toBeNull();
    expect(
      resolveTrainingContext({
        search: { skill: "hots-only-skill" },
        defaultGrade: 1,
        curricula: CURRICULA,
        allSkills: SKILLS,
        hotsWheelSkillCodes: emptyWheel,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "noSupportedCurriculum",
      requestedSkill: "hots-only-skill",
      recoveryTarget: null,
    });
  });

  it("omits null/undefined grade in search builders and skips unnecessary HOTS wheel lookups", () => {
    expect(buildTrainingSearch({ grade: null })).toEqual({});
    expect(buildAcademySearch({ grade: null, lesson: "g3-md-l1" })).toEqual({ lesson: "g3-md-l1" });
    expect(buildTrainingSearch({ grade: undefined, curriculum: null, skill: null })).toEqual({});

    const dualListed = SKILLS[2]!; // wp-sum-difference: HOTS_WHEEL, CHALLENGING_MATHS, SINGAPORE_MOE
    const hotsOnly = SKILLS[1]!; // hots-only-skill: HOTS_WHEEL only

    expect(
      needsHotsWheelLookup({
        skill: dualListed,
        curricula: CURRICULA_WITH_CHALLENGING,
        requestedCurriculum: "SINGAPORE_MOE",
      })
    ).toBe(false);
    expect(
      needsHotsWheelLookup({
        skill: dualListed,
        curricula: CURRICULA_WITH_CHALLENGING,
      })
    ).toBe(false);
    expect(
      needsHotsWheelLookup({
        skill: dualListed,
        curricula: CURRICULA_WITH_CHALLENGING,
        requestedCurriculum: "HOTS_WHEEL",
      })
    ).toBe(true);
    expect(
      needsHotsWheelLookup({
        skill: hotsOnly,
        curricula: CURRICULA_WITH_CHALLENGING,
      })
    ).toBe(true);

    // gradeMismatch without any supported curriculum returns noSupportedCurriculum (no blank actualGrade)
    const orphan: SkillView = { ...dualListed, code: "orphan-skill", curricula: ["RETIRED"] };
    expect(
      resolveTrainingContext({
        search: { grade: 1, skill: "orphan-skill" },
        defaultGrade: 1,
        curricula: CURRICULA_WITH_CHALLENGING,
        allSkills: [orphan],
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "noSupportedCurriculum",
      requestedSkill: "orphan-skill",
      recoveryTarget: null,
    });
    expect(
      resolveTrainingContext({
        search: { grade: 1, skill: "num-div-remainder" },
        defaultGrade: 1,
        curricula: CURRICULA_WITH_CHALLENGING,
        allSkills: SKILLS,
      })
    ).toMatchObject({
      mode: "recovery",
      reason: "gradeMismatch",
      actualGrade: 3,
      recoveryTarget: { curriculum: "KURIKULUM_MERDEKA", grade: 3, skill: "num-div-remainder" },
    });
  });

  it("parses and builds optional difficulty filter without breaking bare URLs", () => {
    expect(parseTrainingSearch({ difficulty: "easy" })).toEqual({ difficulty: "easy" });
    expect(parseTrainingSearch({ difficulty: "HARD" })).toEqual({ difficulty: "hard" });
    expect(parseTrainingSearch({ difficulty: "all" })).toEqual({});
    expect(parseTrainingSearch({ difficulty: "invalid" })).toEqual({});
    expect(buildTrainingSearch({ curriculum: "SINGAPORE_MOE", grade: 2, difficulty: "challenge" })).toEqual({
      curriculum: "SINGAPORE_MOE",
      grade: 2,
      difficulty: "challenge",
    });
    expect(buildTrainingSearch({ curriculum: "SINGAPORE_MOE", grade: 2, difficulty: "all" })).toEqual({
      curriculum: "SINGAPORE_MOE",
      grade: 2,
    });
    expect(parseTrainingSearch({ mode: "mastery-check" })).toEqual({ mode: "mastery-check" });
    expect(parseTrainingSearch({ mode: "guided" })).toEqual({});
    expect(
      buildTrainingSearch({ curriculum: "SINGAPORE_MOE", grade: 2, skill: "s1", mode: "mastery-check" })
    ).toEqual({
      curriculum: "SINGAPORE_MOE",
      grade: 2,
      skill: "s1",
      mode: "mastery-check",
    });
  });

  describe("per-account curriculum storage helpers", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("stores and loads curriculum scoped by userId and ignores guests", () => {
      const store = new Map<string, string>();
      vi.stubGlobal("window", {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
        },
      });

      saveCurriculumPreference(null, "CAMBRIDGE_0096");
      saveCurriculumPreference(undefined, "CAMBRIDGE_0096");
      expect(loadSavedCurriculum(null)).toBeNull();
      expect(store.size).toBe(0);

      saveCurriculumPreference("student-a", "CAMBRIDGE_0096");
      saveCurriculumPreference("student-b", "SINGAPORE_MOE");
      expect(store.get(`${CURRICULUM_STORAGE_PREFIX}student-a`)).toBe("CAMBRIDGE_0096");
      expect(loadSavedCurriculum("student-a")).toBe("CAMBRIDGE_0096");
      expect(loadSavedCurriculum("student-b")).toBe("SINGAPORE_MOE");
      expect(loadSavedCurriculum("student-c")).toBeNull();
    });

    it("returns null for blank stored values and swallows storage errors", () => {
      vi.stubGlobal("window", {
        localStorage: {
          getItem: () => "   ",
          setItem: () => {
            throw new Error("storage blocked");
          },
        },
      });
      expect(loadSavedCurriculum("student-a")).toBeNull();

      vi.stubGlobal("window", {
        localStorage: {
          getItem: () => {
            throw new Error("storage blocked");
          },
          setItem: () => {
            throw new Error("storage blocked");
          },
        },
      });
      expect(loadSavedCurriculum("student-a")).toBeNull();
      expect(() => saveCurriculumPreference("student-a", "HOTS_WHEEL")).not.toThrow();
    });

    it("safely returns null and no-ops when window is unavailable", () => {
      vi.stubGlobal("window", undefined);
      expect(loadSavedCurriculum("student-a")).toBeNull();
      expect(() => saveCurriculumPreference("student-a", "HOTS_WHEEL")).not.toThrow();
    });
  });
});
