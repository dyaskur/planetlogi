import type { Locale } from "@planetlogi/i18n";
import { CONCEPT_WALKTHROUGHS } from "./conceptWalkthroughs";
import { isMovieLesson } from "./movie/lessonMovies";

export const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export type RealMediaKind = "youtube" | "clip" | "none";

export type LessonMediaSource =
  | "video"
  | "movie"
  | "walkthrough"
  | "worked_example"
  | "missing";

export interface LessonMediaFields {
  code: string;
  storyYoutubeId?: string;
  storyVideoUrl?: string;
  storyCaptionsUrl?: string;
  conceptYoutubeId?: string;
  conceptVideoUrl?: string;
  conceptCaptionsUrl?: string;
}

export interface LessonAvailabilityInput {
  lesson: LessonMediaFields;
  locale: Locale;
  hasWalkthrough?: boolean;
  hasMovie?: boolean;
  hasWorkedExample?: boolean;
  storyMediaFailed?: boolean;
  conceptMediaFailed?: boolean;
  movieFailed?: boolean;
}

export interface LessonAvailability {
  locale: Locale;
  lessonCode: string;
  storyRealMedia: RealMediaKind;
  conceptRealMedia: RealMediaKind;
  hasAnyRealVideo: boolean;
  hasCompleteRealVideo: boolean;
  /** Whether Story Launch renders a live video, a failure notice, or stays hidden. */
  storySlot: "video" | "failure" | "hidden";
  /** Whether the interactive story movie renders (covers Stages 1–2 when real media is missing/failed). */
  showMovie: boolean;
  /** Whether Watch & Learn renders a real video, walkthrough, worked example, or stays hidden. */
  conceptSlot: "video" | "walkthrough" | "worked_example" | "hidden";
  /** Whether a runtime concept media failure banner (with retry) should accompany the fallback. */
  showConceptFailureBanner: boolean;
  /** Primary learning experience classification for coverage reporting (keeps real video separate). */
  primaryExperience: LessonMediaSource;
  /** Whether any real video or playable alternative exists for the learner. */
  hasPlayableLearning: boolean;
}

export function classifyRealMedia(youtubeId?: string, videoUrl?: string): RealMediaKind {
  if (youtubeId && YOUTUBE_ID_RE.test(youtubeId)) return "youtube";
  if (videoUrl && videoUrl.trim().length > 0) return "clip";
  return "none";
}

/**
 * Centralizes per-locale Space Academy media availability and runtime failure fallbacks.
 * Rules:
 * 1. Real YouTube embeds and captioned clips always take precedence over fallbacks.
 * 2. Empty Story Launch slots are hidden — never rendered as blank frames or placeholders.
 * 3. Story movies cover Stages 1–2 when either real video is absent (or failed).
 * 4. If concept media is missing or fails (or if a movie fails), fall back to an authored
 *    walkthrough first, then to a separate read-only worked example.
 */
export function resolveLessonAvailability(input: LessonAvailabilityInput): LessonAvailability {
  const {
    lesson,
    locale,
    hasWalkthrough = Boolean(CONCEPT_WALKTHROUGHS[lesson.code]),
    hasMovie = isMovieLesson(lesson.code),
    hasWorkedExample = true,
    storyMediaFailed = false,
    conceptMediaFailed = false,
    movieFailed = false,
  } = input;

  const storyRealMedia = classifyRealMedia(lesson.storyYoutubeId, lesson.storyVideoUrl);
  const conceptRealMedia = classifyRealMedia(lesson.conceptYoutubeId, lesson.conceptVideoUrl);

  const hasHealthyStory = storyRealMedia !== "none" && !storyMediaFailed;
  const hasHealthyConcept = conceptRealMedia !== "none" && !conceptMediaFailed;
  const hasAnyRealVideo = storyRealMedia !== "none" || conceptRealMedia !== "none";
  const hasCompleteRealVideo = storyRealMedia !== "none" && conceptRealMedia !== "none";

  // Story movies cover Stages 1 & 2 together whenever at least one real video is missing or failed.
  const showMovie = hasMovie && !(hasHealthyStory && hasHealthyConcept);

  // Story slot: show healthy real video, or compact failure alert when real story failed (and no active movie covers it).
  // When no real story video exists, always hide the empty slot (zero blank frames/placeholders).
  let storySlot: LessonAvailability["storySlot"] = "hidden";
  if (hasHealthyStory) {
    storySlot = "video";
  } else if (storyRealMedia !== "none" && storyMediaFailed && (!showMovie || movieFailed)) {
    storySlot = "failure";
  }

  // Fallback experience when Watch & Learn has no healthy real video.
  const fallbackKind: "walkthrough" | "worked_example" | "hidden" = hasWalkthrough
    ? "walkthrough"
    : hasWorkedExample
      ? "worked_example"
      : "hidden";

  // Concept slot:
  // - Healthy real video always renders in Stage 2.
  // - If an active movie is healthy and covers Stages 1–2, hide Stage 2 to avoid duplicating the concept.
  // - Otherwise (no movie, or movie failed, or real concept video failed), render the fallback experience.
  let conceptSlot: LessonAvailability["conceptSlot"];
  if (hasHealthyConcept) {
    conceptSlot = "video";
  } else if (showMovie && !movieFailed) {
    conceptSlot = "hidden";
  } else {
    conceptSlot = fallbackKind;
  }

  const showConceptFailureBanner =
    conceptRealMedia !== "none" && conceptMediaFailed && (!showMovie || movieFailed);

  let primaryExperience: LessonMediaSource = "missing";
  if (hasHealthyConcept || hasHealthyStory) {
    primaryExperience = "video";
  } else if (showMovie && !movieFailed) {
    primaryExperience = "movie";
  } else if (fallbackKind === "walkthrough") {
    primaryExperience = "walkthrough";
  } else if (fallbackKind === "worked_example") {
    primaryExperience = "worked_example";
  }

  return {
    locale,
    lessonCode: lesson.code,
    storyRealMedia,
    conceptRealMedia,
    hasAnyRealVideo,
    hasCompleteRealVideo,
    storySlot,
    showMovie,
    conceptSlot,
    showConceptFailureBanner,
    primaryExperience,
    hasPlayableLearning: primaryExperience !== "missing",
  };
}
