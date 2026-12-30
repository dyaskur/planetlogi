// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { GRADE_SKILL_CODES, resolveGradeSkills } from "./curriculumSkills";
import { useAuthStore } from "../../../store/authStore";
import { reissueStudentCredential, runSchoolRollover } from "./teacherApi";

afterEach(() => {
  useAuthStore.getState().setUser(null);
  vi.unstubAllGlobals();
});

function skillTranslator(locale: "en" | "id") {
  const names = resources[locale]["teacher-admin"].teacher.skillNames;
  return (key: string) => {
    const code = key.split(".").pop() ?? "";
    return names[code as keyof typeof names] ?? key;
  };
}

describe("Teacher portal grade curriculum skill mapping", () => {
  it("defines real grade-specific non-synthetic skill codes with EN/ID i18n labels for every grade 1-6", () => {
    for (let grade = 1; grade <= 6; grade++) {
      const codes = GRADE_SKILL_CODES[grade] ?? [];
      expect(codes.length).toBeGreaterThanOrEqual(5);
      for (const code of codes) {
        expect(code).not.toBe("g3_fractions");
        expect(code).not.toBe("g3_fractions_add");
        expect(code).not.toMatch(/^g[1-6]_fractions/);
        for (const locale of ["en", "id"] as const) {
          const names = resources[locale]["teacher-admin"].teacher.skillNames;
          const label = names[code as keyof typeof names];
          expect(label?.trim().length ?? 0).toBeGreaterThan(0);
        }
      }
    }
  });

  it("keeps Grade 3 and Grade 6 skills distinct, resolves fallback labels via i18n, and prefers live server heatmap skills", () => {
    const en = skillTranslator("en");
    const id = skillTranslator("id");
    const g3 = resolveGradeSkills(3, undefined, en).map((s) => s.skillCode);
    const g6 = resolveGradeSkills(6, undefined, id).map((s) => s.skillCode);
    expect(g3).toContain("num-mul-6-7-8-9");
    expect(g3).not.toContain("alg-linear-eq");
    expect(g6).toContain("alg-linear-eq");
    expect(g6).not.toContain("num-mul-6-7-8-9");

    const fallbackId = resolveGradeSkills(1, undefined, id);
    expect(fallbackId[0]).toEqual({
      skillCode: "num-add-within-20",
      label: "Penjumlahan sampai 20",
    });
    const fallbackEn = resolveGradeSkills(1, undefined, en);
    expect(fallbackEn[0]).toEqual({
      skillCode: "num-add-within-20",
      label: "Addition within 20",
    });

    const fromCells = resolveGradeSkills(
      6,
      [
        {
          skillCode: "rate-speed-dst",
          skillName: "Kecepatan, Jarak & Waktu",
          avgMasteryPct: 45,
          weakCount: 2,
          strongCount: 0,
          attemptedCount: 2,
          studentCount: 4,
        },
      ],
      id
    );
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
    expect(enKeys).toContain("reissueCredentialBtn");
    expect(enKeys).toContain("reissueCredentialSuccess");
    expect(enKeys).toContain("credentialsCol");
    expect(resources.en.portals.teacherPortal.credentialsCol).toBe("Credentials");
    expect(resources.id.portals.teacherPortal.credentialsCol).toBe("Kredensial");
    for (const key of ["studentCol", "usernameCol", "spCol", "masteryCol"] as const) {
      expect(resources.en["teacher-admin"].teacher[key].trim().length).toBeGreaterThan(0);
      expect(resources.id["teacher-admin"].teacher[key].trim().length).toBeGreaterThan(0);
    }
    for (const label of [
      resources.en.portals.teacherPortal.credentialsCol,
      resources.id.portals.teacherPortal.credentialsCol,
    ]) {
      expect(label).not.toContain("credentialsCol");
      expect(label).not.toContain("portals:");
    }
    const enNames = resources.en["teacher-admin"].teacher.skillNames;
    const idNames = resources.id["teacher-admin"].teacher.skillNames;
    expect(Object.keys(enNames).sort()).toEqual(Object.keys(idNames).sort());
  });

  it("reissues a student credential through the scoped classroom endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          studentId: "stu-1",
          username: "raka1234",
          tempPassword: "star-fresh9",
          displayName: "Raka Pratama",
          maskedName: "Raka P.",
          grade: 3,
          alumni: false,
          accountProvisioned: true,
          credentialVersion: 2,
          credentialRotatedAt: "2027-07-01T08:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await reissueStudentCredential("cls-3a", "stu-1");
    expect(result.tempPassword).toBe("star-fresh9");
    expect(result.credentialVersion).toBe(2);
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      "/api/v1/teacher/classes/cls-3a/students/stu-1/reissue-credentials"
    );
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).method).toBe("POST");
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
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(runSchoolRollover(payload)).rejects.toMatchObject({ sessionExpired: status !== 503 });
    expect(useAuthStore.getState().sessionExpired).toBe(status !== 503);
    expect(fetchMock).toHaveBeenCalledTimes(status === 503 ? 2 : 3);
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
