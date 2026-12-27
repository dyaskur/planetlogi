// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { parseStudentReportPrintSearch } from "./StudentReportCardPrintPage";
import { formatReportOneDecimal } from "../teacher/ClassReportCardPrintPage";

afterEach(() => {
  useAuthStore.getState().setUser(null);
  vi.unstubAllGlobals();
});

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("Reports i18n namespace & helpers", () => {
  it("provides full EN/ID parity for the dedicated reports namespace without missing or raw labels", () => {
    const enKeys = flattenKeys(resources.en.reports);
    const idKeys = flattenKeys(resources.id.reports);
    expect(enKeys).toEqual(idKeys);
    expect(enKeys.length).toBeGreaterThan(50);

    for (const locale of ["en", "id"] as const) {
      const ns = resources[locale].reports;
      expect(ns.actions.downloadCsv.trim().length).toBeGreaterThan(0);
      expect(ns.actions.printReportCard.trim().length).toBeGreaterThan(0);
      expect(ns.studentCard.weeklyTitle.trim().length).toBeGreaterThan(0);
      expect(ns.studentCard.recommendedTitle.trim().length).toBeGreaterThan(0);
      expect(ns.classCard.privacyNote.trim().length).toBeGreaterThan(0);
      expect(ns.actions.downloadCsv).not.toContain("reports:");
    }
  });

  it("validates print search params safely", () => {
    expect(parseStudentReportPrintSearch({})).toEqual({
      curriculum: "ALL",
      grade: 0,
      childId: undefined,
      from: "report",
    });
    expect(
      parseStudentReportPrintSearch({
        curriculum: "SINGAPORE_MOE",
        grade: "3",
        childId: "child-1",
        from: "parent",
      })
    ).toEqual({
      curriculum: "SINGAPORE_MOE",
      grade: 3,
      childId: "child-1",
      from: "parent",
    });
    expect(parseStudentReportPrintSearch({ grade: "99", from: "evil" })).toEqual({
      curriculum: "ALL",
      grade: 0,
      childId: undefined,
      from: "report",
    });
  });

  it("downloads student CSV with sanitized server filename and falls back when unsafe", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("\uFEFFDate,Student\r\n2026-12-26,Raka P.\r\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="planetlogi-student-progress-g3-id-2026-12-26.csv"',
          },
        })
      )
      .mockResolvedValueOnce(
        new Response("\uFEFFDate,School\r\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="../../raka@evil.csv"',
          },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const res1 = await apiClient.downloadStudentReportCsv({
      curriculum: "SINGAPORE_MOE",
      grade: 3,
      locale: "id",
      childId: "child-1",
    });
    expect(res1.filename).toBe("planetlogi-student-progress-g3-id-2026-12-26.csv");
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/api/v1/reports/export/csv?");
    expect(fetchMock.mock.calls[0]?.[0]).toContain("childId=child-1");

    const res2 = await apiClient.downloadClassReportCsv("cls-3a", "en", 3);
    expect(res2.filename).toBe("planetlogi-class-progress-g3-en.csv");
  });

  it("formats Indonesian decimals with comma grouping", () => {
    expect(formatReportOneDecimal(3.5, "id")).toBe("3,5");
    expect(formatReportOneDecimal(3.5, "en")).toBe("3.5");
  });

  it("rejects CSV downloads with non-csv content type and unsafe filenames", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>not csv</html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        })
      )
      .mockResolvedValueOnce(
        new Response("Date,Student\r\n", {
          status: 200,
          headers: { "Content-Type": "text/csv-malicious" },
        })
      )
      .mockResolvedValueOnce(
        new Response("Date,Student\r\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="planetlogi..csv"',
          },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiClient
      .downloadStudentReportCsv({ curriculum: "ALL", grade: 3, locale: "en" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502 });

    const spoofed = await apiClient
      .downloadStudentReportCsv({ curriculum: "ALL", grade: 3, locale: "en" })
      .catch((e: unknown) => e);
    expect(spoofed).toBeInstanceOf(ApiError);
    expect(spoofed).toMatchObject({ status: 502 });

    const res = await apiClient.downloadClassReportCsv("cls-3a", "en", 3);
    expect(res.filename).toBe("planetlogi-class-progress-g3-en.csv");
  });

  it("refreshes on a 401 and replays the student CSV export", async () => {
    const parentUser = {
      id: "parent-a",
      role: "PARENT" as const,
      displayName: "Parent A",
      preferredLocale: "en" as const,
      timezone: "Asia/Jakarta",
    };
    useAuthStore.getState().setUser(parentUser);
    let csvCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        return new Response(JSON.stringify({ user: parentUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      csvCalls += 1;
      if (csvCalls === 1) {
        return new Response(JSON.stringify({ detail: "expired" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("\uFEFFDate,Student\r\n2026-12-26,Raka P.\r\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="planetlogi-student-progress-g3-en-2026-12-26.csv"',
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await apiClient.downloadStudentReportCsv({
      curriculum: "ALL",
      grade: 3,
      locale: "en",
    });
    expect(res.filename).toBe("planetlogi-student-progress-g3-en-2026-12-26.csv");
    expect(csvCalls).toBe(2);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("/api/v1/auth/refresh"))).toBe(
      true
    );
    expect(useAuthStore.getState().user?.id).toBe("parent-a");
  });

  it("does not replay a CSV download when the session epoch changes during refresh", async () => {
    const userA = {
      id: "parent-a",
      role: "PARENT" as const,
      displayName: "Parent A",
      preferredLocale: "en" as const,
      timezone: "Asia/Jakarta",
    };
    const userB = { ...userA, id: "parent-b", displayName: "Parent B" };
    useAuthStore.getState().setUser(userA);
    let csvCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        useAuthStore.getState().setUser(userB);
        return new Response(JSON.stringify({ user: userB }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      csvCalls += 1;
      return new Response(JSON.stringify({ detail: "expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiClient
      .downloadStudentReportCsv({ curriculum: "ALL", grade: 3, locale: "en" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401 });
    expect(csvCalls).toBe(1);
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes("/api/v1/auth/refresh"))).toHaveLength(
      1
    );
  });

  it("surfaces 403 unauthorized errors from CSV export without refreshing session", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "not authorized to access this report" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const err = await apiClient
      .downloadClassReportCsv("cls-other", "en", 4)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
