import { describe, expect, it } from "vitest";
import type { Locale } from "@planetlogi/i18n";
import { MOVIE_LESSONS, type MovieLesson } from "./lessonMovies";
import { collectAllMovies, collectMovieLines } from "./movieLines";
import type { MovieRecordingManifest } from "./movieRecordings";
import { ROCKET_LIFT_RECORDINGS } from "./rocketLiftRecordings";

const committedManifests = import.meta.glob<MovieRecordingManifest>(
  "./lessons/*/recordings.{en,id}.json",
  { eager: true, import: "default" }
);

const rocketLiftFiles = import.meta.glob<string>(
  "../../../../../public/audio/movies/g1-wn-l1/*/*.mp3",
  { query: "?url", eager: true, import: "default" }
);

/**
 * Verifies a committed lesson recording manifest against collected lines.
 * Fails when a movie line changes without a new recording or when an old clip becomes unused.
 */
export function validateRecordingManifest(
  code: MovieLesson,
  locale: Locale,
  manifest: MovieRecordingManifest
): { missing: string[]; unused: string[]; badPaths: string[] } {
  const collection = collectMovieLines(code, locale);
  const expectedTexts = new Set(collection.lines.map((l) => l.text));
  const clipEntries = Object.entries(manifest.clips);
  const manifestTexts = new Set(clipEntries.map(([text]) => text));

  const missing = [...expectedTexts].filter((t) => !manifestTexts.has(t));
  const unused = [...manifestTexts].filter((t) => !expectedTexts.has(t));
  const keyRe = new RegExp(`^movies/v1/${locale}/[a-z0-9-]+-[0-9a-f]{12}\\.mp3$`);
  const badPaths = clipEntries
    .filter(([, clipPath]) => !keyRe.test(clipPath))
    .map(([text, clipPath]) => `${text} -> ${clipPath}`);

  return { missing, unused, badPaths };
}

describe("movie narration collector", () => {
  it("collects lines for every registered movie in both locales with no uninterpolated placeholders", () => {
    const all = collectAllMovies(["id", "en"], MOVIE_LESSONS);
    expect(all).toHaveLength(MOVIE_LESSONS.length * 2);

    for (const col of all) {
      expect(col.lines.length, `${col.code} (${col.locale}) has lines`).toBeGreaterThan(0);
      for (const line of col.lines) {
        expect(line.text.trim().length).toBeGreaterThan(0);
        expect(line.spoken.trim().length).toBeGreaterThan(0);
        expect(
          line.text,
          `${col.code} (${col.locale}) unresolved placeholder in "${line.text}"`
        ).not.toMatch(/\{\{[^}]+\}\}/);
        expect(
          line.spoken,
          `${col.code} (${col.locale}) unresolved placeholder in spoken "${line.spoken}"`
        ).not.toMatch(/\{\{[^}]+\}\}/);
      }
    }
  });

  it("keeps rocket lift legacy repo clips in sync on disk with zero unused files", () => {
    const diskByLocale: Record<Locale, Set<string>> = { en: new Set(), id: new Set() };
    for (const key of Object.keys(rocketLiftFiles)) {
      const m = /\/g1-wn-l1\/(en|id)\/([^/]+\.mp3)$/.exec(key);
      if (m) diskByLocale[m[1] as Locale].add(m[2]!);
    }

    for (const locale of ["en", "id"] as const) {
      const map = ROCKET_LIFT_RECORDINGS[locale]!;
      const referencedFiles = new Set<string>();

      for (const [text, url] of Object.entries(map)) {
        const prefix = `/audio/movies/g1-wn-l1/${locale}/`;
        expect(url.startsWith(prefix), text).toBe(true);
        const filename = url.slice(prefix.length);
        expect(
          diskByLocale[locale].has(filename),
          `missing rocket lift clip on disk: ${url}`
        ).toBe(true);
        referencedFiles.add(filename);
      }

      const unreferenced = [...diskByLocale[locale]].filter((f) => !referencedFiles.has(f));
      expect(unreferenced, `unused rocket lift clips on disk (${locale})`).toEqual([]);
    }
  });

  it("detects changed lines and unused clips in a recording manifest", () => {
    const col = collectMovieLines("g1-n10-l6", "id");
    const validClips: Record<string, string> = {};
    for (const line of col.lines) {
      validClips[line.text] = "movies/v1/id/sample-clip-0123456789ab.mp3";
    }
    const validManifest: MovieRecordingManifest = {
      version: 1,
      lesson: "g1-n10-l6",
      locale: "id",
      configHash: "0123456789ab",
      baseUrl: "https://cdn.example.com",
      clips: validClips,
    };
    expect(validateRecordingManifest("g1-n10-l6", "id", validManifest)).toEqual({
      missing: [],
      unused: [],
      badPaths: [],
    });

    // Simulate editing one line without regenerating its recording
    const firstKey = col.lines[0]!.text;
    const staleClips = { ...validClips };
    delete staleClips[firstKey];
    staleClips[`${firstKey} (edited)`] = "movies/v1/id/sample-clip-0123456789ab.mp3";
    const result = validateRecordingManifest("g1-n10-l6", "id", {
      ...validManifest,
      clips: staleClips,
    });
    expect(result.missing).toEqual([firstKey]);
    expect(result.unused).toEqual([`${firstKey} (edited)`]);
  });

  // Automatically verifies every finished movie+locale manifest committed under lessons/<code>/
  for (const [manifestPath, manifest] of Object.entries(committedManifests)) {
    const match = /^\.\/lessons\/([^/]+)\/recordings\.(en|id)\.json$/.exec(manifestPath);
    if (!match) continue;
    const code = match[1] as MovieLesson;
    const locale = match[2] as Locale;

    it(`verifies committed manifest for ${code} (${locale}) covers every version line with no unused clips`, () => {
      expect(manifest.version).toBe(1);
      expect(manifest.lesson).toBe(code);
      expect(manifest.locale).toBe(locale);
      expect(manifest.configHash).toMatch(/^[0-9a-f]{12}$/);
      expect(manifest.baseUrl).toMatch(/^https:\/\//);

      const { missing, unused, badPaths } = validateRecordingManifest(code, locale, manifest);
      expect(missing, `missing recordings for ${code} (${locale})`).toEqual([]);
      expect(unused, `unused recordings for ${code} (${locale})`).toEqual([]);
      expect(badPaths, `invalid content-hashed clip keys for ${code} (${locale})`).toEqual([]);
    });
  }
});
