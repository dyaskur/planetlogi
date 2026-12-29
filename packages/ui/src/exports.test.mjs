import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

describe("@planetlogi/ui package exports contract", () => {
  it("declares existing export targets, accurate sideEffects, and minimal peerDependencies", () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));

    expect(pkg.sideEffects).toEqual(["./src/tokens.css"]);
    expect(pkg.peerDependencies).toEqual({ react: "^19.0.0" });
    expect(pkg.exports).toBeDefined();

    for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
      expect(subpath).not.toContain("*");
      expect(existsSync(join(pkgRoot, target))).toBe(true);

      const specifier = subpath === "." ? "@planetlogi/ui" : `@planetlogi/ui/${subpath.slice(2)}`;
      expect(require.resolve(specifier)).toBe(join(pkgRoot, target));
    }

    expect(() => require.resolve("@planetlogi/ui/src/components/GalaxyButton.tsx")).toThrow(
      expect.objectContaining({ code: "ERR_PACKAGE_PATH_NOT_EXPORTED" })
    );
  });
});
