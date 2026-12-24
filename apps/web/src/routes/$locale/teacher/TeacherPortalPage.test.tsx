// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { GRADE_SKILL_OPTIONS, resolveGradeSkills } from "./curriculumSkills";
import { useAuthStore } from "../../../store/authStore";
import { runSchoolRollover } from "./teacherApi";

afterEach(() => {
  useAuthStore.getState().setUser(null);
  vi.unstubAllGlobals();
});

describe("Teacher portal grade curriculum skill mapping", () => {
  it("defines real grade-specific non-synthetic skill codes for every grade 1-6", () => {
    for (let grade = 1; grade <= 6; grade++) {
      const skills = GRADE_SKILL_OPTIONS[grade] ?? [];
      expect(skills.length).toBeGreaterThanOrEqual(5);
      for (const skill of skills) {
        expect(skill.skillCode).not.toBe("g3_fractions");
        expect(skill.skillCode).not.toBe("g3_fractions_add");
        expect(skill.skillCode).not.toMatch(/^g[1-6]_fractions/);
        expect(skill.en.trim().length).toBeGreaterThan(0);
        expect(skill.id.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("keeps Grade 3 and Grade 6 skills distinct and prefers live server heatmap skills", () => {
    const g3 = resolveGradeSkills(3, "en").map((s) => s.skillCode);
    const g6 = resolveGradeSkills(6, "id").map((s) => s.skillCode);
    expect(g3).toContain("num-mul-6-7-8-9");
    expect(g3).not.toContain("alg-linear-eq");
    expect(g6).toContain("alg-linear-eq");
    expect(g6).not.toContain("num-mul-6-7-8-9");

    const fromCells = resolveGradeSkills(6, "id", [
      {
        skillCode: "rate-speed-dst",
        skillName: "Kecepatan, Jarak & Waktu",
        avgMasteryPct: 45,
        weakCount: 2,
        strongCount: 0,
      },
    ]);
    expect(fromCells).toEqual([
      { skillCode: "rate-speed-dst", label: "Kecepatan, Jarak & Waktu" },
    ]);
  });

  it("provides bilingual teacherPortal keys in both EN and ID portals.json", () => {
    const enKeys = Object.keys(resources.en.portals.teacherPortal).sort();
    const idKeys = Object.keys(resources.id.portals.teacherPortal).sort();
    expect(enKeys).toEqual(idKeys);
    expect(enKeys).toContain("rolloverNotDue");
    expect(enKeys).toContain("rolloverAlreadyRan");
    expect(enKeys).toContain("passwordHiddenNotice");
    expect(enKeys).toContain("noAttemptsYet");
  });

  it("sends schoolId and academicYear on rollover and surfaces 409 not-due errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            schoolId: "school-a",
            schoolName: "School A",
            targetYear: 2027,
            alreadyRan: true,
            promotedCount: 3,
            alumniCount: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ detail: "academic rollover is not yet due for this school calendar" }),
          { status: 409, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const okRes = await runSchoolRollover({ schoolId: "school-a", academicYear: 2027 });
    expect(okRes.alreadyRan).toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/api/v1/teacher/rollover");
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    expect(body).toEqual({ schoolId: "school-a", academicYear: 2027 });

    const err = await runSchoolRollover({ schoolId: "school-a", academicYear: 2028 }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 409,
    });
  });
});

describe("School rollover session handling", () => {
  const admin = {
    id: "admin-a",
    role: "SCHOOL_ADMIN",
    displayName: "Admin",
    preferredLocale: "id",
    timezone: "Asia/Jakarta",
  } as const;
  const payload = { schoolId: "school-a", academicYear: 2027 };

  it.each([401, 403, 503])("handles a %i refresh response", async (status) => {
    useAuthStore.getState().setUser(admin);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(runSchoolRollover(payload)).rejects.toMatchObject({ sessionExpired: status !== 503 });
    expect(useAuthStore.getState().sessionExpired).toBe(status !== 503);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not replay a rollover when refresh changes the account", async () => {
    useAuthStore.getState().setUser(admin);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ user: { ...admin, id: "admin-b" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(runSchoolRollover(payload)).rejects.toMatchObject({ sessionExpired: false });
    expect(useAuthStore.getState().user?.id).toBe("admin-b");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
