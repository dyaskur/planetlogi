import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { I18N_NAMESPACES, resources } from "./index.ts";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("@planetlogi/i18n package exports", () => {
  it("declares sideEffects false and independent subpath exports", () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toMatchObject({
      ".": "./src/index.ts",
      "./config": "./src/config.ts",
      "./format": "./src/format.ts",
      "./locales/en/*.json": "./locales/en/*.json",
      "./locales/id/*.json": "./locales/id/*.json",
      "./namespaces/*": "./src/namespaces/*.ts",
    });
  });

  it("provides matching bilingual namespace modules for every declared namespace", async () => {
    for (const ns of I18N_NAMESPACES) {
      expect(existsSync(join(pkgRoot, `locales/en/${ns}.json`))).toBe(true);
      expect(existsSync(join(pkgRoot, `locales/id/${ns}.json`))).toBe(true);
      expect(existsSync(join(pkgRoot, `src/namespaces/${ns}.ts`))).toBe(true);

      const mod = await import(`./namespaces/${ns}.ts`);
      expect(mod.en).toEqual(resources.en[ns]);
      expect(mod.id).toEqual(resources.id[ns]);
      expect(mod.resources).toEqual({ en: mod.en, id: mod.id });
    }
  });
});
