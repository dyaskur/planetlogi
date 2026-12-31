import { resources } from "@planetlogi/i18n";
import { describe, expect, it } from "vitest";
import { PAGE_TITLE_KEYS, pageTitleKey } from "./pageTitle";

const ROUTER_FILES = [
  "src/router.tsx",
  ...["student", "parent", "teacher", "public"].map((portal) => `src/portals/${portal}/router.tsx`),
];

function text(locale: "en" | "id", key: string): unknown {
  const [ns, path] = key.split(":") as [string, string];
  return path
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      (resources[locale] as Record<string, unknown>)[ns]
    );
}

describe("page titles", () => {
  it("has a title in both languages for every page", () => {
    for (const key of [...Object.values(PAGE_TITLE_KEYS), "common:notFound.title"]) {
      expect(text("en", key), key).toEqual(expect.any(String));
      expect(text("id", key), key).toEqual(expect.any(String));
    }
  });

  it("covers every route of the portals", async () => {
    const fsName = "node:fs";
    const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as {
      readFileSync: (path: string, encoding: "utf8") => string;
    };
    for (const file of ROUTER_FILES) {
      const source = readFileSync(file, "utf8");
      for (const [, path] of source.matchAll(/path: "(\/[^"]*)"/g)) {
        if (path === "/$" || path === "/$locale") continue;
        expect(pageTitleKey(`/id${path}`), `${file} ${path}`).not.toBe("common:notFound.title");
      }
    }
  });

  it("picks the longest match and leaves the landing page alone", () => {
    expect(pageTitleKey("/id/help/tickets")).toBe("portals:help.tickets.title");
    expect(pageTitleKey("/id/astro-quiz/print/ABC")).toBe("common:apps.astroQuiz");
    expect(pageTitleKey("/id/unknown")).toBe("common:notFound.title");
    expect(pageTitleKey("/id/landing")).toBeNull();
    expect(pageTitleKey("/id")).toBeNull();
  });
});
