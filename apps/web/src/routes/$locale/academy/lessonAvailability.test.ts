import { describe, expect, it } from "vitest";
import type { Locale } from "@planetlogi/i18n";
import academyManifestJson from "../../../../../../content/academy/g1-g6-lessons.json";
import mediaOverlayJson from "../../../../../api/internal/modules/academy/media.json";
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

const ACADEMY_MANIFEST = academyManifestJson as AcademyManifest;
const MEDIA_OVERLAY = mediaOverlayJson as MediaOverlayFile;
const EXAMPLES_MANIFEST = examplesManifestJson as WorkedExampleManifest;
const EXAMPLE_BUNDLES: Record<Locale, WorkedExampleGradeBundle[]> = {
  en: [enG1, enG2, enG3, enG4, enG5, enG6] as WorkedExampleGradeBundle[],
  id: [idG1, idG2, idG3, idG4, idG5, idG6] as WorkedExampleGradeBundle[],
};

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
      lesson: { code: "g5-rv-l1" },
      locale: "en",
    });
    expect(walkthroughRes.storySlot).toBe("hidden");
    expect(walkthroughRes.conceptSlot).toBe("walkthrough");
    expect(walkthroughRes.showMovie).toBe(false);
    expect(walkthroughRes.hasAnyRealVideo).toBe(false);

    const exampleRes = resolveLessonAvailability({
      lesson: { code: "g1-wn-l4" },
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
        code: "g1-wn-l4",
        storyVideoUrl: "https://cdn.example.com/en-story.mp4",
      },
      locale: "en",
    });
    const idRes = resolveLessonAvailability({
      lesson: {
        code: "g1-wn-l4",
      },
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
        code: "g1-wn-l4",
        conceptVideoUrl: "https://cdn.example.com/broken.mp4",
      },
      locale: "en",
      conceptMediaFailed: true,
    });

    expect(res.conceptSlot).toBe("worked_example");
    expect(res.showConceptFailureBanner).toBe(true);
    expect(res.primaryExperience).toBe("worked_example");
  });

  it("keeps real story video failure notice compact when no movie covers it", () => {
    const res = resolveLessonAvailability({
      lesson: {
        code: "g1-wn-l4",
        storyYoutubeId: "dQw4w9WgXcQ",
      },
      locale: "en",
      storyMediaFailed: true,
    });

    expect(res.storySlot).toBe("failure");
    expect(res.conceptSlot).toBe("worked_example");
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

describe("Space Academy manifest coverage & bilingual explanation parity", () => {
  it("covers 100% of shipped lessons in EN and ID while reporting real video separately", () => {
    const manifest = ACADEMY_MANIFEST;
    const overlay = MEDIA_OVERLAY;
    const examplesManifest = EXAMPLES_MANIFEST;

    const bundles: Record<Locale, Record<string, WorkedExampleGradeBundle["examples"][string]>> = {
      en: {},
      id: {},
    };
    for (const locale of ["en", "id"] as const) {
      for (const bundle of EXAMPLE_BUNDLES[locale]) {
        Object.assign(bundles[locale], bundle.examples);
      }
    }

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
        workedExampleReviewed: number;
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
        workedExampleReviewed: 0,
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
        workedExampleReviewed: 0,
        missing: [],
        missingExplanation: [],
      },
    };

    const manifestByCode = new Map(examplesManifest.lessons.map((e) => [e.lessonCode, e]));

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

          // Real video coverage is tracked strictly separately from examples/movies/walkthroughs.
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
            if (exampleMeta?.source === "reviewed") stats.workedExampleReviewed += 1;
            else stats.workedExampleMathengine += 1;
          } else if (availability.primaryExperience === "missing") {
            stats.missing.push(lesson.code);
          }
        }

        // Guard bilingual distinctness for every shipped lesson example.
        const enEx = bundles.en[lesson.code];
        const idEx = bundles.id[lesson.code];
        expect(enEx?.stem, `${lesson.code} EN stem`).toBeTruthy();
        expect(idEx?.stem, `${lesson.code} ID stem`).toBeTruthy();
        expect(enEx?.stem.trim().toLowerCase(), `${lesson.code} untranslated stem`).not.toBe(
          idEx?.stem.trim().toLowerCase()
        );
      }
    }

    // Verify no worked example collides with any live drill hash recorded by examplesgen.
    for (const entry of examplesManifest.lessons) {
      expect(entry.liveKeyHashes).not.toContain(entry.exampleKeyEn);
      expect(entry.liveKeyHashes).not.toContain(entry.exampleKeyId);
    }

    // Emit structured summary so CI logs keep real video coverage separate from examples.
    console.info("ACADEMY_MEDIA_COVERAGE_REPORT", JSON.stringify(report));

    for (const locale of ["en", "id"] as const) {
      expect(report[locale].total).toBeGreaterThanOrEqual(172);
      expect(report[locale].missing, `${locale} missing lessons`).toEqual([]);
      expect(
        report[locale].missingExplanation,
        `${locale} lessons missing meaningful explanations`
      ).toEqual([]);
      expect(report[locale].realVideo).toBe(0); // Honest current media.json state
      expect(
        report[locale].movie +
          report[locale].walkthrough +
          report[locale].workedExampleMathengine +
          report[locale].workedExampleReviewed +
          report[locale].realVideo
      ).toBe(report[locale].total);
    }
  });
});
