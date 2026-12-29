import { describe, expect, it } from "vitest";
import { adminAppEn, adminAppId } from "./adminAppI18n";

function flatten(obj: Record<string, unknown>, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [ck, cv] of flatten(value as Record<string, unknown>, fullKey)) {
        out.set(ck, cv);
      }
    } else {
      out.set(fullKey, String(value));
    }
  }
  return out;
}

function placeholders(str: string): string[] {
  return [...new Set((str.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).map((m) => m.replace(/\s+/g, "")))].sort();
}

describe("admin-app bilingual i18n parity", () => {
  it("keeps exact EN and ID key and placeholder parity with non-empty values", () => {
    const enMap = flatten(adminAppEn as unknown as Record<string, unknown>);
    const idMap = flatten(adminAppId as unknown as Record<string, unknown>);

    expect([...enMap.keys()].sort()).toEqual([...idMap.keys()].sort());
    for (const [key, enVal] of enMap) {
      const idVal = idMap.get(key) ?? "";
      expect(enVal.trim().length, `empty EN key: ${key}`).toBeGreaterThan(0);
      expect(idVal.trim().length, `empty ID key: ${key}`).toBeGreaterThan(0);
      expect(placeholders(idVal), `placeholder mismatch on ${key}`).toEqual(placeholders(enVal));
    }
  });
});
