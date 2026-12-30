import { describe, expect, it } from "vitest";
import {
  PARENT_RETURN_ROUTES,
  STUDENT_RETURN_ROUTES,
  TEACHER_RETURN_ROUTES,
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
        allowedRoutes: PARENT_RETURN_ROUTES,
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
          allowedRoutes: PARENT_RETURN_ROUTES,
        })
      ).toBe(`/id/report/print?curriculum=${curriculum}&grade=3&childId=child-1&from=parent`);
    }

    expect(
      rewriteReturnPathLocale("/en/parent/assignments/new?skill=frac-compare&childId=child-bima", "id")
    ).toBe("/id/parent/assignments/new?skill=frac-compare&childId=child-bima");

    expect(
      sanitizeReturnPath("/en/profile-settings?password=leak", {
        locale: "en",
        allowedRoutes: PARENT_RETURN_ROUTES,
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
          allowedRoutes: PARENT_RETURN_ROUTES,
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
      resolveReturnPath("/en/training?curriculum=ALL&grade=3&token=x", "id", STUDENT_RETURN_ROUTES)
    ).toBe("/id/training?curriculum=ALL&grade=3");
    expect(resolveReturnPath("/en/leaderboard", "en", STUDENT_RETURN_ROUTES)).toBe("/en/leaderboard");
    expect(resolveReturnPath("/id/astro-quiz/print/ABC-1", "id", STUDENT_RETURN_ROUTES)).toBe(
      "/id/astro-quiz/print/ABC-1"
    );
    expect(
      resolveReturnPath("/en/teacher/classes/c1/report/print", "en", TEACHER_RETURN_ROUTES)
    ).toBe("/en/teacher/classes/c1/report/print");
    for (const bad of ["/en/parent", "/en/teacher/classes", "//evil.example/en/training", "/en/trainingx", null]) {
      expect(resolveReturnPath(bad, "en", STUDENT_RETURN_ROUTES)).toBeNull();
    }
    expect(resolveReturnPath("/en/training", "en", TEACHER_RETURN_ROUTES)).toBeNull();
    // Each page keeps only its own parameters.
    expect(
      resolveReturnPath("/en/star-duels?tab=incoming&childId=c1&lesson=l1&from=parent", "en", STUDENT_RETURN_ROUTES)
    ).toBe("/en/star-duels?tab=incoming");
    // Only the parent portal has the subscription page.
    expect(resolveReturnPath("/en/profile-settings/subscription", "en", TEACHER_RETURN_ROUTES)).toBeNull();
    expect(resolveReturnPath("/en/profile-settings/subscription", "en", PARENT_RETURN_ROUTES)).toBe(
      "/en/profile-settings/subscription"
    );
    expect(resolveReturnPath("/en/teacher/classes//report/print", "en", TEACHER_RETURN_ROUTES)).toBeNull();
  });
});
