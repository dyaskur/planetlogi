import { describe, expect, it } from "vitest";
import {
  PARENT_ALLOWED_RETURN_PREFIXES,
  parseParentAssignSkill,
  sanitizeReturnPath,
} from "./returnPath";

describe("returnPath", () => {
  it("accepts allowed locale-matched parent deep links and strips unknown query params", () => {
    expect(
      sanitizeReturnPath("/en/parent/assignments/new?skill=frac-compare&token=secret", {
        locale: "en",
        allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
      })
    ).toBe("/en/parent/assignments/new?skill=frac-compare");

    expect(
      sanitizeReturnPath(
        "/id/report/print?curriculum=ALL&grade=3&childId=child-1&from=parent&code=999999",
        { locale: "id", allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES }
      )
    ).toBe("/id/report/print?curriculum=ALL&grade=3&childId=child-1&from=parent");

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

  it("validates parent assign skill codes strictly", () => {
    expect(parseParentAssignSkill("frac-compare")).toBe("frac-compare");
    expect(parseParentAssignSkill("  add_g1.v2 ")).toBe("add_g1.v2");
    expect(parseParentAssignSkill("bad/skill")).toBeUndefined();
    expect(parseParentAssignSkill("a".repeat(65))).toBeUndefined();
    expect(parseParentAssignSkill(123)).toBeUndefined();
  });
});
