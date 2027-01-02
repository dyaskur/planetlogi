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

const EXPECTED_COMMITTED_MANIFESTS = [
  "./lessons/g1-mm-l1/recordings.id.json",
  "./lessons/g1-mm-l2/recordings.id.json",
  "./lessons/g1-mm-l3/recordings.id.json",
  "./lessons/g1-n10-l1/recordings.id.json",
  "./lessons/g1-n10-l2/recordings.id.json",
  "./lessons/g1-n10-l3/recordings.id.json",
  "./lessons/g1-n10-l6/recordings.id.json",
] as const;

function slugifySpoken(spoken: string, maxLen = 28): string {
  const ascii = spoken
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
  return ascii || "clip";
}

/**
 * Verifies a committed lesson recording manifest against collected lines.
 * Fails when a movie line or verbalization changes without a new recording or when an old clip becomes unused.
 */
export function validateRecordingManifest(
  code: MovieLesson,
  locale: Locale,
  manifest: MovieRecordingManifest
): { missing: string[]; unused: string[]; badPaths: string[] } {
  const collection = collectMovieLines(code, locale);
  const expectedByText = new Map(collection.lines.map((l) => [l.text, l]));
  const clipEntries = Object.entries(manifest.clips);
  const manifestTexts = new Set(clipEntries.map(([text]) => text));

  const missing = [...expectedByText.keys()].filter((t) => !manifestTexts.has(t));
  const unused = [...manifestTexts].filter((t) => !expectedByText.has(t));
  const badPaths: string[] = [];
  for (const [text, clipPath] of clipEntries) {
    const line = expectedByText.get(text);
    const keyRe = line
      ? new RegExp(`^movies/v1/${locale}/${slugifySpoken(line.spoken)}-[0-9a-f]{12}\\.mp3$`)
      : new RegExp(`^movies/v1/${locale}/[a-z0-9-]+-[0-9a-f]{12}\\.mp3$`);
    if (!keyRe.test(clipPath)) {
      badPaths.push(`${text} -> ${clipPath}`);
    }
  }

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

      // Verify every RocketLift story cue & counting word has a clip.
      const col = collectMovieLines("g1-wn-l1", locale);
      const missingStory = col.lines
        .filter((l) => (l.sources.includes("cue") || l.sources.includes("word")) && !map[l.text])
        .map((l) => l.text);
      expect(missingStory, `missing rocket lift story clips (${locale})`).toEqual([]);
    }
  });

  it("includes every expected committed manifest so deleted manifests cannot slip through", () => {
    for (const expectedPath of EXPECTED_COMMITTED_MANIFESTS) {
      expect(committedManifests[expectedPath], `missing manifest ${expectedPath}`).toBeDefined();
    }
  });

  it("detects changed lines and unused clips in a recording manifest", () => {
    const col = collectMovieLines("g1-n10-l6", "id");
    const validClips: Record<string, string> = {};
    for (const line of col.lines) {
      validClips[line.text] = `movies/v1/id/${slugifySpoken(line.spoken)}-0123456789ab.mp3`;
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

    // Simulate verbalization drift (slug mismatch and prefix-extended stale slug on an existing screen line)
    const driftedClips = { ...validClips, [firstKey]: "movies/v1/id/wrong-slug-0123456789ab.mp3" };
    const driftResult = validateRecordingManifest("g1-n10-l6", "id", {
      ...validManifest,
      clips: driftedClips,
    });
    expect(driftResult.badPaths).toHaveLength(1);

    const firstSlug = slugifySpoken(col.lines[0]!.spoken);
    const prefixCollisionClips = {
      ...validClips,
      [firstKey]: `movies/v1/id/${firstSlug}-extra-0123456789ab.mp3`,
    };
    const prefixCollisionResult = validateRecordingManifest("g1-n10-l6", "id", {
      ...validManifest,
      clips: prefixCollisionClips,
    });
    expect(prefixCollisionResult.badPaths).toHaveLength(1);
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
