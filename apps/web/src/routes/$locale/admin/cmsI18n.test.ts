import { describe, expect, it } from "vitest";
import { cmsEn, cmsErrorKey, cmsId } from "./cmsI18n";

function flatten(obj: Record<string, unknown>, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [ck, cv] of flatten(v as Record<string, unknown>, full)) {
        out.set(ck, cv);
      }
    } else {
      out.set(full, String(v));
    }
  }
  return out;
}

function placeholders(str: string): string[] {
  return [...new Set((str.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).map((m) => m.replace(/\s+/g, "")))].sort();
}

describe("admin-cms bilingual i18n parity", () => {
  it("keeps exact EN and ID key and placeholder parity with non-empty copy", () => {
    const enMap = flatten(cmsEn as unknown as Record<string, unknown>);
    const idMap = flatten(cmsId as unknown as Record<string, unknown>);

    expect([...enMap.keys()].sort()).toEqual([...idMap.keys()].sort());
    for (const [key, enVal] of enMap) {
      const idVal = idMap.get(key) ?? "";
      expect(enVal.trim().length, `empty EN key: ${key}`).toBeGreaterThan(0);
      expect(idVal.trim().length, `empty ID key: ${key}`).toBeGreaterThan(0);
      expect(placeholders(idVal), `placeholder mismatch on ${key}`).toEqual(placeholders(enVal));
    }
  });

  it("honestly discloses validation and TTS limitations in both locales", () => {
    expect(cmsEn.validationSubtitle.toLowerCase()).toContain("does not verify mathematical correctness");
    expect(cmsEn.validationSubtitle.toLowerCase()).toContain("translation accuracy");
    expect(cmsId.validationSubtitle.toLowerCase()).toContain("tidak memverifikasi kebenaran matematika");
    expect(cmsId.validationSubtitle.toLowerCase()).toContain("akurasi terjemahan");

    expect(cmsEn.ttsCacheMemoryOnly.toLowerCase()).toContain("process-memory");
    expect(cmsId.ttsCacheMemoryOnly.toLowerCase()).toContain("memori proses");
    expect(cmsEn.ttsNoAudioUrl.toLowerCase()).toContain("cdn not configured");
    expect(cmsId.ttsNoAudioUrl.toLowerCase()).toContain("cdn belum dikonfigurasi");
  });

  it("maps distinct CMS conflict details to distinct localized keys with an unknown fallback", () => {
    expect(cmsErrorKey(409, "cms question code already exists")).toBe("duplicateCode");
    expect(
      cmsErrorKey(409, "question content changed since it was opened for review"),
    ).toBe("contentConflict");
    expect(
      cmsErrorKey(
        409,
        "publishing requires an approved editorial review matching the current content hash",
      ),
    ).toBe("editorialReviewRequired");
    expect(
      cmsErrorKey(
        409,
        "question is already published; save edits as a new draft before re-submitting for review",
      ),
    ).toBe("alreadyPublished");
    expect(
      cmsErrorKey(409, "question must be in REVIEW status before recording an editorial review"),
    ).toBe("notInReview");
    expect(cmsErrorKey(409, "unrecognized server conflict")).toBe("contentConflict");
    expect(cmsErrorKey(409)).toBe("contentConflict");
    expect(cmsErrorKey(403, "forbidden detail")).toBe("permissionError");
    expect(cmsErrorKey(404, "missing detail")).toBe("missingError");
    expect(cmsErrorKey(500, "server error")).toBeNull();

    const conflictKeys = [
      "duplicateCode",
      "contentConflict",
      "editorialReviewRequired",
      "alreadyPublished",
      "notInReview",
    ] as const;
    for (const key of conflictKeys) {
      expect(cmsEn[key].trim().length, `missing EN copy for ${key}`).toBeGreaterThan(0);
      expect(cmsId[key].trim().length, `missing ID copy for ${key}`).toBeGreaterThan(0);
    }
  });
});
