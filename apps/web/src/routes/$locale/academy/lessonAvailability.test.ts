import { describe, expect, it } from "vitest";
import type { Locale } from "@planetlogi/i18n";
import enG1 from "./examples/data/en/g1.json";
import enG2 from "./examples/data/en/g2.json";
import enG3 from "./examples/data/en/g3.json";
import enG4 from "./examples/data/en/g4.json";
import enG5 from "./examples/data/en/g5.json";
import enG6 from "./examples/data/en/g6.json";
import idG1 from "./examples/data/id/g1.json";
import idG2 from "./examples/data/id/g2.json";
import idG3 from "./examples/data/id/g3.json";
import idG4 from "./examples/data/id/g4.json";
import idG5 from "./examples/data/id/g5.json";
import idG6 from "./examples/data/id/g6.json";
import examplesManifestJson from "./examples/data/manifest.json";
import { CONCEPT_WALKTHROUGHS } from "./conceptWalkthroughs";
import { MOVIE_LESSONS } from "./movie/lessonMovies";
import { resolveLessonAvailability } from "./lessonAvailability";
import type { WorkedExampleGradeBundle, WorkedExampleManifest } from "./examples/types";

interface AcademyManifest {
  topics: Array<{
    code: string;
    grade: number;
    lessons: Array<{
      code: string;
      templateCode: string;
      skillCode: string;
      storyVideo: { en: string; id: string };
      conceptVideo: { en: string; id: string };
    }>;
  }>;
}

interface MediaOverlayFile {
  lessons: Record<
    string,
    {
      storyVideoUrls?: Partial<Record<Locale, string>>;
      conceptVideoUrls?: Partial<Record<Locale, string>>;
      storyCaptionUrls?: Partial<Record<Locale, string>>;
      conceptCaptionUrls?: Partial<Record<Locale, string>>;
      storyYoutubeIds?: Partial<Record<Locale, string>>;
      conceptYoutubeIds?: Partial<Record<Locale, string>>;
    }
  >;
}

const EXAMPLES_MANIFEST = examplesManifestJson as WorkedExampleManifest;
const EXAMPLE_BUNDLES: Record<Locale, WorkedExampleGradeBundle[]> = {
  en: [enG1, enG2, enG3, enG4, enG5, enG6] as WorkedExampleGradeBundle[],
  id: [idG1, idG2, idG3, idG4, idG5, idG6] as WorkedExampleGradeBundle[],
};

// Matches 1-2 digit decimals (e.g. 4.9, 0.93) while allowing 3-digit ID thousands separators (e.g. 1.386).
const ID_DOT_DECIMAL_RE = /\d+\.\d{1,2}\b/;
const ID_EN_LEAK_RE =
  /\b(If all|were|Extra wheels|rovers|Diff =|years|no remainder|LCM\(|Area =|Perimeter =|liters|units?)\b|km\/h|\d R \d/i;
// Missing map keys or wrong fmt verbs leak as "<nil>" / "%!d(...)" from the Go generator.
const BROKEN_FORMAT_RE = /<nil>|%!|undefined|NaN/;
const DEGREE_SPACE_RE = /\d+\s+°/;

async function loadNodeCrossRepoFiles(): Promise<{
  manifest: AcademyManifest;
  overlay: MediaOverlayFile;
} | null> {
  const fsName = "node:fs";
  const pathName = "node:path";
  const fs = (await import(/* @vite-ignore */ fsName)) as {
    existsSync: (p: string) => boolean;
    readFileSync: (p: string, enc: "utf8") => string;
  };
  const path = (await import(/* @vite-ignore */ pathName)) as {
    resolve: (...segments: string[]) => string;
  };
  const globalProc = (globalThis as unknown as { process?: { cwd: () => string; env: Record<string, string | undefined> } }).process;
  if (!globalProc) return null;

  const repoRoot = path.resolve(globalProc.cwd(), "../..");
  const isCI = globalProc.env.CI === "true";
  const hasContentDir = fs.existsSync(path.resolve(repoRoot, "content"));
  const hasApiDir = fs.existsSync(path.resolve(repoRoot, "apps/api"));

  // Skip only when running truly standalone outside CI without sibling repo trees.
  if (!isCI && (!hasContentDir || !hasApiDir)) {
    return null;
  }

  const manifestPath = path.resolve(repoRoot, "content/academy/g1-g6-lessons.json");
  const overlayPath = path.resolve(repoRoot, "apps/api/internal/modules/academy/media.json");
  return {
    manifest: JSON.parse(fs.readFileSync(manifestPath, "utf8")) as AcademyManifest,
    overlay: JSON.parse(fs.readFileSync(overlayPath, "utf8")) as MediaOverlayFile,
  };
}

describe("resolveLessonAvailability", () => {
  it("keeps both real videos when both YouTube/clip sources are healthy and skips movie/fallback", () => {
    const res = resolveLessonAvailability({
      lesson: {
        code: "g1-wn-l1",
        storyYoutubeId: "dQw4w9WgXcQ",
        conceptVideoUrl: "https://cdn.example.com/concept.mp4",
        conceptCaptionsUrl: "https://cdn.example.com/concept.vtt",
      },
      locale: "en",
    });

    expect(res.storyRealMedia).toBe("youtube");
    expect(res.conceptRealMedia).toBe("clip");
    expect(res.hasCompleteRealVideo).toBe(true);
    expect(res.storySlot).toBe("video");
    expect(res.conceptSlot).toBe("video");
    expect(res.showMovie).toBe(false);
    expect(res.primaryExperience).toBe("video");
  });

  it("handles movie-only lessons by hiding empty story and concept slots", () => {
    const res = resolveLessonAvailability({
      lesson: { code: "g1-wn-l2" },
      locale: "id",
    });

    expect(res.hasAnyRealVideo).toBe(false);
    expect(res.storySlot).toBe("hidden");
    expect(res.conceptSlot).toBe("hidden");
    expect(res.showMovie).toBe(true);
    expect(res.primaryExperience).toBe("movie");
  });

  it("falls back to walkthrough then worked example if a movie fails", () => {
    const walkthroughMovie = resolveLessonAvailability({
      lesson: { code: "g1-wn-l1" },
      locale: "en",
      movieFailed: true,
    });
    expect(walkthroughMovie.conceptSlot).toBe("walkthrough");
    expect(walkthroughMovie.primaryExperience).toBe("walkthrough");

    const exampleMovie = resolveLessonAvailability({
      lesson: { code: "g1-wn-l2" },
      locale: "en",
      movieFailed: true,
    });
    expect(exampleMovie.conceptSlot).toBe("worked_example");
    expect(exampleMovie.primaryExperience).toBe("worked_example");
  });

  it("hides empty story slot and renders walkthrough or worked example when no media exists", () => {
    const walkthroughRes = resolveLessonAvailability({
      lesson: { code: "g5-pct-l1" },
      hasMovie: false,
      locale: "en",
    });
    expect(walkthroughRes.storySlot).toBe("hidden");
    expect(walkthroughRes.conceptSlot).toBe("walkthrough");
    expect(walkthroughRes.showMovie).toBe(false);
    expect(walkthroughRes.hasAnyRealVideo).toBe(false);

    const exampleRes = resolveLessonAvailability({
      lesson: { code: "example-without-movie" },
      locale: "id",
    });
    expect(exampleRes.storySlot).toBe("hidden");
    expect(exampleRes.conceptSlot).toBe("worked_example");
    expect(exampleRes.showMovie).toBe(false);
    expect(exampleRes.hasAnyRealVideo).toBe(false);
  });

  it("supports partial locale coverage independently for EN and ID", () => {
    const enRes = resolveLessonAvailability({
      lesson: {
        code: "example-without-movie",
        storyVideoUrl: "https://cdn.example.com/en-story.mp4",
      },
      locale: "en",
    });
    const idRes = resolveLessonAvailability({
      lesson: { code: "example-without-movie" },
      locale: "id",
    });

    expect(enRes.storySlot).toBe("video");
    expect(enRes.conceptSlot).toBe("worked_example");
    expect(idRes.storySlot).toBe("hidden");
    expect(idRes.conceptSlot).toBe("worked_example");
  });

  it("replaces failed concept video with failure banner + fallback experience", () => {
    const res = resolveLessonAvailability({
      lesson: {
        code: "example-without-movie",
        conceptVideoUrl: "https://cdn.example.com/broken.mp4",
      },
      locale: "en",
      conceptMediaFailed: true,
    });

    expect(res.conceptSlot).toBe("worked_example");
    expect(res.showConceptFailureBanner).toBe(true);
    expect(res.primaryExperience).toBe("worked_example");
  });

  it("reports missing when neither real media, movie, walkthrough, nor worked example exists", () => {
    const res = resolveLessonAvailability({
      lesson: { code: "custom-no-media" },
      locale: "en",
      hasWalkthrough: false,
      hasMovie: false,
      hasWorkedExample: false,
    });

    expect(res.primaryExperience).toBe("missing");
    expect(res.hasPlayableLearning).toBe(false);
  });
});

describe("Space Academy worked example quality & manifest coverage", () => {
  it("enforces localization, formatting, distinctness, and non-review metadata across all generated bundles", () => {
    const bundles: Record<Locale, Record<string, WorkedExampleGradeBundle["examples"][string]>> = {
      en: {},
      id: {},
    };
    for (const locale of ["en", "id"] as const) {
      for (const bundle of EXAMPLE_BUNDLES[locale]) {
        Object.assign(bundles[locale], bundle.examples);
      }
    }

    // Never ship unearned human-review source labels or live drill hashes in manifest metadata.
    expect(JSON.stringify(EXAMPLES_MANIFEST)).not.toContain('"liveKeyHashes"');
    expect(EXAMPLES_MANIFEST.bySource.supplemental).toBe(4);

    const allCodes = Object.keys(bundles.en).sort();
    expect(allCodes.length).toBeGreaterThanOrEqual(172);

    for (const code of allCodes) {
      const enEx = bundles.en[code]!;
      const idEx = bundles.id[code]!;
      expect(idEx, `missing ID bundle for ${code}`).toBeDefined();
      expect(enEx.source).not.toBe("reviewed");
      expect(idEx.source).not.toBe("reviewed");
      expect(enEx.stem.trim().toLowerCase(), `${code} untranslated stem`).not.toBe(
        idEx.stem.trim().toLowerCase()
      );

      expect(JSON.stringify(enEx), `${code} EN broken formatting`).not.toMatch(BROKEN_FORMAT_RE);
      expect(JSON.stringify(idEx), `${code} ID broken formatting`).not.toMatch(BROKEN_FORMAT_RE);

      // No degree symbol spacing bugs (e.g. "124 °").
      expect(enEx.answer, `${code} EN degree space`).not.toMatch(DEGREE_SPACE_RE);
      expect(idEx.answer, `${code} ID degree space`).not.toMatch(DEGREE_SPACE_RE);

      // Indonesian notation and translation hygiene.
      expect(idEx.stem, `${code} ID stem dot decimal`).not.toMatch(ID_DOT_DECIMAL_RE);
      expect(idEx.answer, `${code} ID answer dot decimal`).not.toMatch(ID_DOT_DECIMAL_RE);
      expect(idEx.answer, `${code} ID answer EN leak`).not.toMatch(ID_EN_LEAK_RE);
      for (const st of idEx.steps) {
        expect(st.text, `${code} ID step dot decimal: ${st.text}`).not.toMatch(ID_DOT_DECIMAL_RE);
        expect(st.text, `${code} ID step EN leak: ${st.text}`).not.toMatch(ID_EN_LEAK_RE);
      }

      // Reject single bare-answer steps lacking math operations or explanation prose.
      for (const [loc, ex] of [
        ["en", enEx],
        ["id", idEx],
      ] as const) {
        expect(ex.steps.length, `${code} (${loc}) empty steps`).toBeGreaterThanOrEqual(1);
        if (ex.steps.length === 1) {
          const text = ex.steps[0]!.text.trim();
          const hasMathOp = /[=÷×+−]/.test(text);
          expect(
            hasMathOp || text.length >= 25,
            `${code} (${loc}) bare-answer step: ${JSON.stringify(text)}`
          ).toBe(true);
        }
      }
    }

    // Specific regression checks from review.
    expect(bundles.en["g3-fr-l4"]?.source).toBe("supplemental");
    expect(bundles.en["g3-fr-l4"]?.answer).toBe("C. 5/6");
    expect(bundles.id["g3-fr-l4"]?.answer).toBe("C. 5/6");
    expect(bundles.en["g4-ga-l2"]?.source).toBe("mathengine");
    expect(bundles.en["g4-ga-l2"]?.answer).toBe("D. 1");
    expect(bundles.id["g5-rv-l4"]?.answer).toBe("2.744 m³");
    expect(bundles.en["g5-rv-l4"]?.answer).toBe("2,744 m³");
    expect(bundles.id["g4-fm-l1"]?.steps[0]?.text).toContain("Kelipatan");
    expect(bundles.id["g3-mt-l1"]?.steps[0]?.text).toBe("13:15 − 11:00 = 2 jam 15 menit");
  });

  it("covers 100% of shipped lessons in EN and ID while reporting real video separately", async (ctx) => {
    const files = await loadNodeCrossRepoFiles();
    if (!files) {
      ctx.skip();
      return;
    }

    const { manifest, overlay } = files;
    const bundles: Record<Locale, Record<string, WorkedExampleGradeBundle["examples"][string]>> = {
      en: {},
      id: {},
    };
    for (const locale of ["en", "id"] as const) {
      for (const bundle of EXAMPLE_BUNDLES[locale]) {
        Object.assign(bundles[locale], bundle.examples);
      }
    }

    const manifestByCode = new Map(EXAMPLES_MANIFEST.lessons.map((e) => [e.lessonCode, e]));
    const report: Record<
      Locale,
      {
        total: number;
        realVideo: number;
        realClip: number;
        realYoutube: number;
        movie: number;
        walkthrough: number;
        workedExampleMathengine: number;
        workedExampleSupplemental: number;
        missing: string[];
        missingExplanation: string[];
      }
    > = {
      en: {
        total: 0,
        realVideo: 0,
        realClip: 0,
        realYoutube: 0,
        movie: 0,
        walkthrough: 0,
        workedExampleMathengine: 0,
        workedExampleSupplemental: 0,
        missing: [],
        missingExplanation: [],
      },
      id: {
        total: 0,
        realVideo: 0,
        realClip: 0,
        realYoutube: 0,
        movie: 0,
        walkthrough: 0,
        workedExampleMathengine: 0,
        workedExampleSupplemental: 0,
        missing: [],
        missingExplanation: [],
      },
    };

    for (const topic of manifest.topics) {
      for (const lesson of topic.lessons) {
        const media = overlay.lessons[lesson.code];
        const exampleMeta = manifestByCode.get(lesson.code);

        for (const locale of ["en", "id"] as const) {
          const stats = report[locale];
          stats.total += 1;

          const ex = bundles[locale][lesson.code];
          const hasMeaningfulExplanation = Boolean(
            ex &&
              ex.stem.trim().length >= 8 &&
              ex.conceptSummary.trim().length >= 5 &&
              ex.answer.trim().length > 0 &&
              ex.steps.length >= 1 &&
              ex.steps.every((st) => st.text.trim().length > 0)
          );
          if (!hasMeaningfulExplanation) {
            stats.missingExplanation.push(lesson.code);
          }

          const availability = resolveLessonAvailability({
            lesson: {
              code: lesson.code,
              storyYoutubeId: media?.storyYoutubeIds?.[locale],
              storyVideoUrl: media?.storyVideoUrls?.[locale],
              storyCaptionsUrl: media?.storyCaptionUrls?.[locale],
              conceptYoutubeId: media?.conceptYoutubeIds?.[locale],
              conceptVideoUrl: media?.conceptVideoUrls?.[locale],
              conceptCaptionsUrl: media?.conceptCaptionUrls?.[locale],
            },
            locale,
            hasWalkthrough: Boolean(CONCEPT_WALKTHROUGHS[lesson.code]),
            hasMovie: (MOVIE_LESSONS as readonly string[]).includes(lesson.code),
            hasWorkedExample: Boolean(ex),
          });

          if (availability.hasAnyRealVideo) {
            stats.realVideo += 1;
            if (
              availability.storyRealMedia === "youtube" ||
              availability.conceptRealMedia === "youtube"
            ) {
              stats.realYoutube += 1;
            }
            if (
              availability.storyRealMedia === "clip" ||
              availability.conceptRealMedia === "clip"
            ) {
              stats.realClip += 1;
            }
          }

          if (availability.primaryExperience === "movie") {
            stats.movie += 1;
          } else if (availability.primaryExperience === "walkthrough") {
            stats.walkthrough += 1;
          } else if (availability.primaryExperience === "worked_example") {
            if (exampleMeta?.source === "supplemental") stats.workedExampleSupplemental += 1;
            else stats.workedExampleMathengine += 1;
          } else if (availability.primaryExperience === "missing") {
            stats.missing.push(lesson.code);
          }
        }
      }
    }

    console.info("ACADEMY_MEDIA_COVERAGE_REPORT", JSON.stringify(report));

    for (const locale of ["en", "id"] as const) {
      expect(report[locale].total).toBeGreaterThanOrEqual(172);
      expect(report[locale].missing, `${locale} missing lessons`).toEqual([]);
      expect(
        report[locale].missingExplanation,
        `${locale} lessons missing meaningful explanations`
      ).toEqual([]);
      // Non-fragile invariants so adding real videos to media.json never breaks this test.
      expect(report[locale].realVideo).toBeGreaterThanOrEqual(0);
      expect(report[locale].realVideo).toBeLessThanOrEqual(report[locale].total);
      expect(
        report[locale].movie +
          report[locale].walkthrough +
          report[locale].workedExampleMathengine +
          report[locale].workedExampleSupplemental +
          report[locale].realVideo
      ).toBe(report[locale].total);
    }
  });
});
