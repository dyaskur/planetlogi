// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import { resources } from "@planetlogi/i18n";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { parseStudentReportPrintSearch } from "./StudentReportCardPrintPage";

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
