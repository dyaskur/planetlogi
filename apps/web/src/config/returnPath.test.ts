import { describe, expect, it } from "vitest";
import {
  PARENT_ALLOWED_RETURN_PREFIXES,
  STUDENT_ALLOWED_RETURN_PREFIXES,
  TEACHER_ALLOWED_RETURN_PREFIXES,
  parseParentAssignChildId,
  parseParentAssignSkill,
  resolveReturnPath,
  rewriteReturnPathLocale,
  sanitizeReturnPath,
} from "./returnPath";

describe("returnPath", () => {
  it("accepts allowed locale-matched parent deep links and strips unknown query params", () => {
    expect(
      sanitizeReturnPath("/en/parent/assignments/new?skill=frac-compare&childId=child-bima&token=secret", {
        locale: "en",
        allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
      })
    ).toBe("/en/parent/assignments/new?skill=frac-compare&childId=child-bima");

    for (const curriculum of [
      "ALL",
      "KURIKULUM_MERDEKA",
      "SINGAPORE_MOE",
      "CAMBRIDGE_0096",
      "CHALLENGING_MATHS",
      "HOTS_WHEEL",
      "EXPLORER_SERIES",
    ]) {
      expect(
        sanitizeReturnPath(`/id/report/print?curriculum=${curriculum}&grade=3&childId=child-1&from=parent&code=999999`, {
          locale: "id",
          allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
        })
      ).toBe(`/id/report/print?curriculum=${curriculum}&grade=3&childId=child-1&from=parent`);
    }

    expect(
      rewriteReturnPathLocale("/en/parent/assignments/new?skill=frac-compare&childId=child-bima", "id")
    ).toBe("/id/parent/assignments/new?skill=frac-compare&childId=child-bima");

    expect(
      sanitizeReturnPath("/en/profile-settings?password=leak", {
        locale: "en",
        allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
      })
    ).toBe("/en/profile-settings");
  });

  it("rejects external URLs, protocol-relative paths, traversal, locale mismatch, and loops", () => {
    for (const bad of [
      "",
      null,
      undefined,
      "https://evil.example/en/parent",
      "//evil.example/en/parent",
      "/id/parent",
      "/en/login",
      "/en/register",
      "/en/forgot-password",
      "/en/admin/schools",
      "/en/dashboard",
      "/en/parent/../admin",
      "/en/parent/%2e%2e/admin",
      "/en/parent\\evil",
      "/en/parent\u0000x",
    ]) {
      expect(
        sanitizeReturnPath(bad, {
          locale: "en",
          allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
        })
      ).toBeNull();
    }
  });

  it("validates parent assign skill and childId codes strictly", () => {
    expect(parseParentAssignSkill("frac-compare")).toBe("frac-compare");
    expect(parseParentAssignSkill("  add_g1.v2 ")).toBe("add_g1.v2");
    expect(parseParentAssignSkill("bad/skill")).toBeUndefined();
    expect(parseParentAssignSkill("a".repeat(65))).toBeUndefined();
    expect(parseParentAssignSkill(123)).toBeUndefined();
    expect(parseParentAssignChildId("child-bima")).toBe("child-bima");
    expect(parseParentAssignChildId("../other")).toBeUndefined();
    expect(parseParentAssignChildId(42)).toBeUndefined();
  });

  it("returns students and teachers to their page in the account's language", () => {
    expect(
      resolveReturnPath("/en/training?curriculum=ALL&grade=3&token=x", "id", STUDENT_ALLOWED_RETURN_PREFIXES)
    ).toBe("/id/training?curriculum=ALL&grade=3");
    expect(resolveReturnPath("/id/astro-quiz/print/ABC-1", "id", STUDENT_ALLOWED_RETURN_PREFIXES)).toBe(
      "/id/astro-quiz/print/ABC-1"
    );
    expect(
      resolveReturnPath("/en/teacher/classes/c1/report/print", "en", TEACHER_ALLOWED_RETURN_PREFIXES)
    ).toBe("/en/teacher/classes/c1/report/print");
    for (const bad of ["/en/parent", "/en/teacher/classes", "//evil.example/en/training", "/en/trainingx", null]) {
      expect(resolveReturnPath(bad, "en", STUDENT_ALLOWED_RETURN_PREFIXES)).toBeNull();
    }
    expect(resolveReturnPath("/en/training", "en", TEACHER_ALLOWED_RETURN_PREFIXES)).toBeNull();
  });
});
