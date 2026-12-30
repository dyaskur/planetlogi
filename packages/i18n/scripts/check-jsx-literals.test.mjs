import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveScanTargets, scanDirectory, scanSource } from "./check-jsx-literals.mjs";

const WEB_SRC_ROOT = path.resolve(fileURLToPath(new URL("../../../apps/web/src", import.meta.url)));
const ADMIN_SRC_ROOT = path.resolve(fileURLToPath(new URL("../../../apps/admin/src", import.meta.url)));

describe("check-jsx-literals", () => {
  it("fails on a newly introduced hardcoded JSX text literal", () => {
    const violations = scanSource("<p>Hello galaxy</p>", "Fixture.tsx");
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ file: "Fixture.tsx", kind: "text", text: "Hello galaxy" });
  });

  it("fails on hardcoded user-facing attributes and literal child branches", () => {
    const source = `
      export function Fixture({ ok, t }: { ok: boolean; t: (key: string) => string }) {
        return (
          <div>
            <input placeholder="Type your answer" aria-label="Answer box" />
            <span title={\`Unit \${1}\`} />
            <p>{ok ? "Not yet" : t("done")}</p>
          </div>
        );
      }
    `;
    expect(scanSource(source, "Fixture.tsx").map((v) => v.text)).toEqual([
      "Type your answer",
      "Answer box",
      "Unit {{}}",
      "Not yet",
    ]);
  });

  it("allows intentional kept-English names, symbols/units, and translated calls", () => {
    const source = `
      export function Fixture({ score, t }: { score: number; t: (key: string) => string }) {
        return (
          <div>
            <p>PlanetLogi</p>
            <p>Super Sight</p>
            <p>Super Warp</p>
            <p>Star Crew</p>
            <p>HOTS</p>
            <p>{score} SP</p>
            <p>{t("player:readAloud")}</p>
            <input placeholder="?" aria-label={t("player:hint")} />
            <style>{\`.x { color: red; }\`}</style>
          </div>
        );
      }
    `;
    expect(scanSource(source, "Fixture.tsx")).toEqual([]);
  });

  it("pins an exact legacy literal only in its baseline file", () => {
    const baseline = {
      "Legacy.tsx": [{ kind: "text", text: "Old copy", reason: "tracked elsewhere" }],
    };
    expect(scanSource("<p>Old copy</p>", "Legacy.tsx", { baseline })).toEqual([]);
    expect(scanSource("<p>Old copy</p>", "Other.tsx", { baseline })).toHaveLength(1);
    expect(scanSource("<p>Old copy plus new copy</p>", "Legacy.tsx", { baseline })).toHaveLength(1);
  });

  it("resolves scan targets for whichever app source directories exist", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "planetlogi-jsx-targets-"));
    try {
      const webRoot = path.join(tmp, "apps/web/src");
      const adminRoot = path.join(tmp, "apps/admin/src");
      expect(resolveScanTargets({ webRoot, adminRoot })).toEqual([]);

      fs.mkdirSync(adminRoot, { recursive: true });
      expect(resolveScanTargets({ webRoot, adminRoot }).map((t) => t.label)).toEqual([
        "apps/admin/src",
      ]);

      fs.mkdirSync(webRoot, { recursive: true });
      expect(resolveScanTargets({ webRoot, adminRoot }).map((t) => t.label)).toEqual([
        "apps/web/src",
        "apps/admin/src",
      ]);

      fs.rmSync(adminRoot, { recursive: true, force: true });
      expect(resolveScanTargets({ webRoot, adminRoot }).map((t) => t.label)).toEqual([
        "apps/web/src",
      ]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("finds at least one workspace application source directory", () => {
    expect(resolveScanTargets().length).toBeGreaterThan(0);
  });

  it.runIf(fs.existsSync(WEB_SRC_ROOT))("passes on the current web application sources", () => {
    const result = scanDirectory();
    expect(result.files).toBeGreaterThan(0);
    expect(result.violations).toEqual([]);
  });

  it("passes on the current admin application sources with zero legacy exemptions", () => {
    const result = scanDirectory(ADMIN_SRC_ROOT, { baseline: {} });
    expect(result.files).toBeGreaterThan(0);
    expect(result.violations).toEqual([]);
  });
});
