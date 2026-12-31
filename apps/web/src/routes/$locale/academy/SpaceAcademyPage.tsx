import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Sparkles, CheckCircle2, ScrollText, Video } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ApiError } from "@planetlogi/api-client";
import { CurrencyPill, GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, currentSessionGeneration, useAuthStore } from "../../../store/authStore";
import {
  HOTS_CURRICULUM_CODE,
  buildAcademySearch,
  buildTrainingSearch,
  collectHotsWheelSkillCodes,
  needsHotsWheelLookup,
  parseAcademySearch,
  parseValidGrade,
  parseValidQuestion,
  pickSupportedCurriculum,
  type AcademySearch,
} from "../training/practiceContext";
import { AcademyProgressPanel, SkillProgressList } from "./AcademyProgressPanel";
import {
  buildLessonRowSearch,
  lessonCompleted,
  lessonStarted,
} from "./academyProgress";
import {
  ACADEMY_ALL_CURRICULA,
  readSavedAcademyCurriculum,
  writeSavedAcademyCurriculum,
} from "./curriculumPreference";
import { ConceptWalkthroughPlayer } from "./ConceptWalkthroughPlayer";
import { HandsOnExploration } from "./HandsOnExploration";
import { CONCEPT_WALKTHROUGHS } from "./conceptWalkthroughs";
import { loadWorkedExample } from "./examples/loadWorkedExample";
import { resolveLessonAvailability, YOUTUBE_ID_RE } from "./lessonAvailability";
import { LessonMovieSlot } from "./movie/LessonMovieSlot";
import { TeachingBodySection } from "./TeachingBodySection";
import { WorkedExamplePlayer } from "./WorkedExamplePlayer";

const SKILL_PREVIEW_COUNT = 3;

type LessonMutationVars = {
  sessionKey: string;
  generation: number;
  lessonCode: string;
  locale: string;
  questionIndex: number;
  answers: Record<string, string>;
  setId?: string;
};

function isAuthRequiredError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.sessionExpired);
}

function LessonVideo({
  title,
  youtubeId,
  url,
  captionsUrl,
  locale,
  realVideoBadge,
  fallbackActionLabel,
  onMediaError,
}: {
  title: string;
  youtubeId?: string;
  url?: string;
  captionsUrl?: string;
  locale: string;
  realVideoBadge: string;
  fallbackActionLabel?: string;
  onMediaError: () => void;
}) {
  if (youtubeId && YOUTUBE_ID_RE.test(youtubeId)) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-white">{title}</p>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
            <Video className="h-3.5 w-3.5" aria-hidden="true" />
            {realVideoBadge}
          </span>
        </div>
        {/* Privacy-enhanced embed (no cookies until playback) with captions in the UI locale. */}
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&modestbranding=1&playsinline=1&cc_load_policy=1&cc_lang_pref=${locale}&hl=${locale}`}
          title={title}
          className="aspect-video w-full rounded-xl border border-indigo-400/20 bg-black"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          allowFullScreen
          onError={onMediaError}
        />
        {fallbackActionLabel ? (
          <button
            type="button"
            onClick={onMediaError}
            className="min-h-[44px] w-full rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            {fallbackActionLabel}
          </button>
        ) : null}
      </div>
    );
  }
  if (!url) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">{title}</p>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
          <Video className="h-3.5 w-3.5" aria-hidden="true" />
          {realVideoBadge}
        </span>
      </div>
      <video
        controls
        preload="metadata"
        className="aspect-video w-full rounded-xl border border-indigo-400/20 bg-black"
        aria-label={title}
        onError={onMediaError}
      >
        <source src={url} onError={onMediaError} />
        {captionsUrl ? (
          <track
            kind="captions"
            src={captionsUrl}
            srcLang={locale}
            label={locale === "id" ? "Bahasa Indonesia" : "English"}
            default
          />
        ) : null}
      </video>
    </div>
  );
}

function MediaFailureNotice({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5"
    >
      <p className="text-xs font-semibold text-amber-100">{message}</p>
      <GalaxyButton variant="secondary" onClick={onRetry}>
        {retryLabel}
      </GalaxyButton>
    </div>
  );
}

/**
 * Keyed by `${lesson.code}-${locale}-${resolvedLessonGrade}` so switching locales,
 * lessons, or grades structurally resets media failure, retry, worked-example
 * availability, and missing-example flags (no stale carry-over).
 */
function LessonMediaSection({
  lesson,
  locale,
  resolvedLessonGrade,
  onPractice,
  onStepCount,
}: {
  lesson: {
    code: string;
    storyVideoTitle: string;
    conceptVideoTitle: string;
    storyYoutubeId?: string;
    storyVideoUrl?: string;
    storyCaptionsUrl?: string;
    conceptYoutubeId?: string;
    conceptVideoUrl?: string;
    conceptCaptionsUrl?: string;
  };
  locale: Locale;
  resolvedLessonGrade: number;
  onPractice: () => void;
  /** Number of steps shown here, so that the steps below continue the count. */
  onStepCount: (count: number) => void;
}) {
  const { t } = useTranslation(["academy"]);
  const [storyMediaFailed, setStoryMediaFailed] = useState(false);
  const [conceptMediaFailed, setConceptMediaFailed] = useState(false);
  const [movieFailed, setMovieFailed] = useState(false);
  const [storyRetryKey, setStoryRetryKey] = useState(0);
  const [conceptRetryKey, setConceptRetryKey] = useState(0);
  const [exampleMissing, setExampleMissing] = useState(false);
  const [workedExampleAvailability, setWorkedExampleAvailability] = useState<
    "unknown" | "available" | "missing"
  >("unknown");

  const conceptHasWalkthrough = Boolean(CONCEPT_WALKTHROUGHS[lesson.code]);
  const hasValidConceptYouTube = Boolean(
    lesson.conceptYoutubeId && YOUTUBE_ID_RE.test(lesson.conceptYoutubeId)
  );
  const conceptFallbackProbeApplies = hasValidConceptYouTube && !conceptHasWalkthrough;

  const availability = resolveLessonAvailability({
    lesson,
    locale,
    hasWorkedExample: conceptFallbackProbeApplies
      ? workedExampleAvailability === "available"
      : !exampleMissing,
    storyMediaFailed,
    conceptMediaFailed,
    movieFailed,
  });

  useEffect(() => {
    if (!conceptFallbackProbeApplies) return;
    let cancelled = false;
    loadWorkedExample(lesson.code, locale, resolvedLessonGrade)
      .then((example) => {
        if (cancelled) return;
        if (example) {
          setWorkedExampleAvailability("available");
          setExampleMissing(false);
        } else {
          setWorkedExampleAvailability("missing");
          setExampleMissing(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setWorkedExampleAvailability("missing");
        setExampleMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [conceptFallbackProbeApplies, lesson.code, locale, resolvedLessonGrade]);

  const showStoryCard = availability.storySlot !== "hidden";
  const showConceptCard = availability.conceptSlot !== "hidden" || availability.showConceptFailureBanner;
  const stepCount = [showStoryCard, showConceptCard, availability.showMovie].filter(Boolean).length;
  useEffect(() => onStepCount(stepCount), [onStepCount, stepCount]);
  const hasConfirmedConceptFallback =
    conceptHasWalkthrough || workedExampleAvailability === "available";

  return (
    <>
      {showStoryCard || showConceptCard ? (
        <div className={`grid grid-cols-1 gap-4 ${showStoryCard && showConceptCard ? "md:grid-cols-2" : ""}`}>
          {showStoryCard ? (
            <GalaxyCard className="space-y-2.5">
              <p className="text-xs font-bold uppercase text-amber-300">
                {t("academy:stages.storyLaunch", { num: 1 })}
              </p>
              {availability.storySlot === "video" ? (
                <LessonVideo
                  key={`story-${storyRetryKey}-${locale}`}
                  title={lesson.storyVideoTitle}
                  youtubeId={lesson.storyYoutubeId}
                  url={lesson.storyVideoUrl}
                  captionsUrl={lesson.storyCaptionsUrl}
                  locale={locale}
                  realVideoBadge={t("academy:media.realVideoBadge")}
                  fallbackActionLabel={t("academy:videoReloadFallbackAction")}
                  onMediaError={() => setStoryMediaFailed(true)}
                />
              ) : (
                <MediaFailureNotice
                  message={t("academy:media.loadFailed")}
                  retryLabel={t("academy:media.retryVideo")}
                  onRetry={() => {
                    setStoryMediaFailed(false);
                    setStoryRetryKey((k) => k + 1);
                  }}
                />
              )}
            </GalaxyCard>
          ) : null}

          {showConceptCard ? (
            <GalaxyCard className="space-y-2.5">
              <p className="text-xs font-bold uppercase text-cyan-300">
                {t("academy:stages.watchLearn", { num: showStoryCard ? 2 : 1 })}
              </p>
              {availability.showConceptFailureBanner ? (
                <MediaFailureNotice
                  message={
                    hasConfirmedConceptFallback
                      ? t("academy:media.loadFailedWithFallback")
                      : t("academy:media.loadFailed")
                  }
                  retryLabel={t("academy:media.retryVideo")}
                  onRetry={() => {
                    setConceptMediaFailed(false);
                    setConceptRetryKey((k) => k + 1);
                  }}
                />
              ) : null}
              {availability.conceptSlot === "video" ? (
                <LessonVideo
                  key={`concept-${conceptRetryKey}-${locale}`}
                  title={lesson.conceptVideoTitle}
                  youtubeId={lesson.conceptYoutubeId}
                  url={lesson.conceptVideoUrl}
                  captionsUrl={lesson.conceptCaptionsUrl}
                  locale={locale}
                  realVideoBadge={t("academy:media.realVideoBadge")}
                  fallbackActionLabel={
                    hasConfirmedConceptFallback
                      ? t("academy:videoFallbackAction")
                      : t("academy:videoReloadFallbackAction")
                  }
                  onMediaError={() => setConceptMediaFailed(true)}
                />
              ) : availability.conceptSlot === "walkthrough" ? (
                <ConceptWalkthroughPlayer
                  key={`${lesson.code}-${locale}`}
                  walkthrough={CONCEPT_WALKTHROUGHS[lesson.code]!}
                  locale={locale}
                  title={lesson.conceptVideoTitle}
                />
              ) : availability.conceptSlot === "worked_example" ? (
                <WorkedExamplePlayer
                  key={`${lesson.code}-${locale}`}
                  lessonCode={lesson.code}
                  locale={locale}
                  title={lesson.conceptVideoTitle}
                  gradeHint={resolvedLessonGrade}
                  onPractice={onPractice}
                  onMissingChange={(missing) => {
                    setExampleMissing(missing);
                    setWorkedExampleAvailability(missing ? "missing" : "available");
                  }}
                />
              ) : null}
            </GalaxyCard>
          ) : null}
        </div>
      ) : null}
      {availability.showMovie ? (
        <div className="space-y-2.5">
          <h2 className="text-lg font-extrabold text-white">{t("academy:stages.watchPlay", { num: stepCount })}</h2>
          <LessonMovieSlot
            key={`${lesson.code}-${locale}`}
            lessonCode={lesson.code as Parameters<typeof LessonMovieSlot>[0]["lessonCode"]}
            locale={locale}
            title={lesson.storyVideoTitle}
            onFailureChange={setMovieFailed}
            onFinish={onPractice}
          />
        </div>
      ) : null}
    </>
  );
}

/**
 * Keyed by activeLessonCode so closing/reopening via UI or browser Back, or
 * switching to another lesson, structurally resets qIdx and actionError and
 * prevents stale mutation errors from returning while keeping saved drafts in cache.
 */
function SpaceAcademyLessonView({
  locale,
  activeLessonCode,
  search,
  grade,
  sessionKey,
  onBackToTopics,
  onQuestionChange,
}: {
  locale: Locale;
  activeLessonCode: string;
  search: AcademySearch;
  grade: number;
  sessionKey: string;
  onBackToTopics: (targetGrade: number, validatedCurriculum?: string) => void;
  /** Puts the visible question in the address, so that reload and back return to it. */
  onQuestionChange: (question: number, replace: boolean) => void;
}) {
  const { t } = useTranslation(["academy", "common"]);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const openLoginModal = useAuthStore((s) => s.openLoginModal);
  const explicitQuestion = parseValidQuestion(search.question);
  const [selectedQIdx, setSelectedQIdx] = useState<number | null>(explicitQuestion);
  const [mediaSteps, setMediaSteps] = useState(1);
  const initializedQRef = useRef(explicitQuestion !== null);
  const [actionError, setActionError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const practiceRef = useRef<HTMLHeadingElement>(null);
  const selfCheckRef = useRef<HTMLHeadingElement>(null);
  const stepFocusedRef = useRef(false);

  const goToGuidedPractice = () => {
    practiceRef.current?.scrollIntoView?.({ behavior: "smooth" });
    practiceRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const requestedStep = search.step?.trim().toUpperCase();

  const lessonQuery = useQuery({
    queryKey: ["academy-lesson", sessionKey, activeLessonCode, locale],
    queryFn: () => apiClient.getAcademyLesson(activeLessonCode, locale),
    retry: (failureCount, err) =>
      !isAuthRequiredError(err) &&
      !(err instanceof ApiError && err.status === 404) &&
      failureCount < 1,
  });

  useEffect(() => {
    if (requestedStep !== "SELF_CHECK") {
      stepFocusedRef.current = false; // Going back to the step focuses it again.
      return;
    }
    if (!lessonQuery.data || stepFocusedRef.current) return;
    stepFocusedRef.current = true;
    selfCheckRef.current?.scrollIntoView?.({ behavior: "smooth" });
    selfCheckRef.current?.focus({ preventScroll: true });
  }, [lessonQuery.data, requestedStep]);

  // Direct lesson links resume at the first unsolved Do & Learn question unless
  // the learner or the saved link chose a specific step. Capture that default
  // once when lesson data first arrives so answering a question does not jump
  // away from its feedback or worked solution.
  const firstUnsolvedQuestion = lessonQuery.data?.doAndLearn.find((item) => !item.solved);
  const qIdx = selectedQIdx ?? firstUnsolvedQuestion?.index ?? 1;

  useEffect(() => {
    if (initializedQRef.current || !lessonQuery.data) return;
    initializedQRef.current = true;
    const firstUnsolved = lessonQuery.data.doAndLearn.find((item) => !item.solved);
    // Back or forward may have chosen a question while the lesson was loading.
    const question = explicitQuestion ?? firstUnsolved?.index ?? 1;
    setSelectedQIdx(question);
    // A link to the self-check keeps its own address.
    if (explicitQuestion === null && !search.step) onQuestionChange(question, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonQuery.data]);

  // Browser back and forward change only the address.
  const [addressQuestion, setAddressQuestion] = useState(explicitQuestion);
  if (explicitQuestion !== addressQuestion) {
    setAddressQuestion(explicitQuestion);
    if (explicitQuestion !== null) {
      setSelectedQIdx(explicitQuestion);
      setActionError(null);
    }
  }

  const selectQuestion = (question: number, replace = false) => {
    setSelectedQIdx(question);
    if (question !== explicitQuestion) onQuestionChange(question, replace);
  };

  const trainingCurriculaQuery = useQuery({
    queryKey: ["training-curricula", locale],
    queryFn: () => apiClient.getCurricula(locale),
    enabled: Boolean(lessonQuery.data),
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const trainingSkillsQuery = useQuery({
    queryKey: ["training-skills", sessionKey, "ALL", 0, locale],
    queryFn: () => apiClient.getSkills("ALL", 0, locale),
    enabled: Boolean(lessonQuery.data),
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const lessonMatchedSkill = lessonQuery.data?.skillCode
    ? trainingSkillsQuery.data?.skills.find((sk) => sk.code === lessonQuery.data.skillCode)
    : undefined;
  const needsHotsWheel = Boolean(
    lessonQuery.data &&
      trainingCurriculaQuery.data &&
      needsHotsWheelLookup({
        skill: lessonMatchedSkill,
        curricula: trainingCurriculaQuery.data.curricula,
        requestedCurriculum: search.curriculum,
      })
  );
  const hotsWheelQuery = useQuery({
    queryKey: ["training-hots", "ALL", locale],
    queryFn: () => apiClient.getHotsWheel("ALL", locale),
    enabled: needsHotsWheel,
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  // Keep the requested track during loading. Extra Practice validates it against the lesson separately.
  const navigationCurriculum =
    search.curriculum === ACADEMY_ALL_CURRICULA
      ? ACADEMY_ALL_CURRICULA
      : search.curriculum &&
          (trainingCurriculaQuery.isPending ||
            trainingCurriculaQuery.data?.curricula.some((c) => c.code === search.curriculum))
        ? search.curriculum
        : undefined;

  const handleLessonMutationError = (
    err: unknown,
    vars: { sessionKey: string; generation: number; lessonCode: string; locale: string },
    fallbackKey: string
  ) => {
    if (!mountedRef.current || currentSessionGeneration() !== vars.generation) return;
    if (err instanceof ApiError && err.status === 409) {
      setActionError(t("academy:freshSet.stale"));
      void queryClient.invalidateQueries({
        queryKey: ["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale],
      });
      return;
    }
    setActionError(t(fallbackKey));
  };

  const saveMutation = useMutation({
    mutationFn: (vars: LessonMutationVars) =>
      vars.setId
        ? apiClient.saveAcademyDraft(
            vars.lessonCode,
            vars.questionIndex,
            vars.answers,
            vars.locale,
            vars.setId
          )
        : apiClient.saveAcademyDraft(vars.lessonCode, vars.questionIndex, vars.answers, vars.locale),
    onSuccess: (lesson, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], lesson);
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      if (mountedRef.current) setActionError(null);
    },
    onError: (err, vars) => {
      handleLessonMutationError(err, vars, "academy:actionError");
    },
  });

  const checkMutation = useMutation({
    mutationFn: (vars: LessonMutationVars) =>
      vars.setId
        ? apiClient.checkAcademyAnswer(
            vars.lessonCode,
            vars.questionIndex,
            vars.answers,
            vars.locale,
            vars.setId
          )
        : apiClient.checkAcademyAnswer(vars.lessonCode, vars.questionIndex, vars.answers, vars.locale),
    onSuccess: (data, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], data.lesson);
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      if (mountedRef.current) setActionError(null);
    },
    onError: (err, vars) => {
      handleLessonMutationError(err, vars, "academy:actionError");
    },
  });

  const hintMutation = useMutation({
    mutationFn: (vars: {
      sessionKey: string;
      generation: number;
      lessonCode: string;
      locale: string;
      questionIndex: number;
      expectedStage: number;
      setId?: string;
    }) =>
      vars.setId
        ? apiClient.revealAcademyHint(
            vars.lessonCode,
            vars.questionIndex,
            vars.expectedStage,
            vars.locale,
            vars.setId
          )
        : apiClient.revealAcademyHint(
            vars.lessonCode,
            vars.questionIndex,
            vars.expectedStage,
            vars.locale
          ),
    onSuccess: (result, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      const queryKey = ["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale];
      queryClient.setQueryData<typeof lessonQuery.data>(queryKey, (current) => {
        if (!current) return current;
        if (vars.setId && current.setId && current.setId !== vars.setId) return current;
        return {
          ...current,
          doAndLearn: current.doAndLearn.map((item) =>
            item.index === result.questionIndex
              ? { ...item, hintStage: result.hintStage, assisted: result.assisted }
              : item
          ),
        };
      });
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      if (mountedRef.current) setActionError(null);
    },
    onError: (err, vars) => {
      handleLessonMutationError(err, vars, "academy:actionError");
    },
  });

  const freshSetMutation = useMutation({
    mutationFn: (vars: {
      sessionKey: string;
      generation: number;
      lessonCode: string;
      locale: string;
      setId?: string;
    }) =>
      vars.setId
        ? apiClient.freshAcademySet(vars.lessonCode, vars.locale, vars.setId)
        : apiClient.freshAcademySet(vars.lessonCode, vars.locale),
    onSuccess: (lesson, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], lesson);
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      if (mountedRef.current) {
        setActionError(null);
        selectQuestion(1, true);
      }
    },
    onError: (err, vars) => {
      handleLessonMutationError(err, vars, "academy:freshSet.error");
    },
  });

  const selfCheckMutation = useMutation({
    mutationFn: (vars: {
      sessionKey: string;
      generation: number;
      lessonCode: string;
      locale: string;
      itemKey: string;
      checked: boolean;
    }) => apiClient.toggleAcademySelfCheck(vars.lessonCode, vars.itemKey, vars.checked, vars.locale),
    onSuccess: (lesson, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], lesson);
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      if (mountedRef.current) setActionError(null);
    },
    onError: (_err, vars) => {
      if (!mountedRef.current || currentSessionGeneration() !== vars.generation) return;
      setActionError(t("academy:actionError"));
    },
  });

  const retryMutation = useMutation({
    mutationFn: (vars: {
      sessionKey: string;
      generation: number;
      lessonCode: string;
      locale: string;
    }) => apiClient.retryAcademyScroll(vars.lessonCode, vars.locale),
    onSuccess: (lesson, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], lesson);
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      if (mountedRef.current) setActionError(null);
    },
    onError: (_err, vars) => {
      if (!mountedRef.current || currentSessionGeneration() !== vars.generation) return;
      setActionError(t("academy:actionError"));
    },
  });

  if (lessonQuery.isError) {
    const authRequired = isAuthRequiredError(lessonQuery.error);
    const notFound = lessonQuery.error instanceof ApiError && lessonQuery.error.status === 404;
    return (
      <GalaxyCard className="space-y-3 text-center">
        <p role="alert" className="text-sm font-bold text-red-300">
          {authRequired
            ? t("academy:signInRequired")
            : notFound
              ? t("academy:lessonNotFound")
              : t("academy:loadError")}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {authRequired ? (
            user ? (
              <GalaxyButton onClick={() => openLoginModal()}>
                {t("academy:signInAction")}
              </GalaxyButton>
            ) : (
              <Link
                to="/$locale/login"
                params={{ locale }}
                className={galaxyButtonClass("primary", "md")}
              >
                {t("academy:signInAction")}
              </Link>
            )
          ) : notFound ? null : (
            <GalaxyButton variant="secondary" onClick={() => void lessonQuery.refetch()}>
              {t("common:common.retry")}
            </GalaxyButton>
          )}
          <GalaxyButton
            variant="secondary"
            onClick={() => onBackToTopics(grade, navigationCurriculum)}
          >
            {t("academy:backToTopics")}
          </GalaxyButton>
        </div>
      </GalaxyCard>
    );
  }

  if (!lessonQuery.data) {
    return (
      <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
    );
  }

  // Active Lesson 4-Stage Timeline View
  {
    const lesson = lessonQuery.data;
    const activeQ = lesson.doAndLearn[qIdx - 1] ?? lesson.doAndLearn[0]!;
    // Resolve Extra Practice strictly from the actual loaded lesson skill,
    // Training catalog, and live HOTS wheel membership when applicable.
    const matchedSkill = lessonMatchedSkill;
    const hotsWheelSkillCodes = hotsWheelQuery.data
      ? collectHotsWheelSkillCodes(hotsWheelQuery.data.quadrants)
      : undefined;
    const targetCurriculum =
      matchedSkill && trainingCurriculaQuery.data && (!needsHotsWheel || hotsWheelQuery.data)
        ? pickSupportedCurriculum(
            matchedSkill,
            trainingCurriculaQuery.data.curricula,
            search.curriculum,
            hotsWheelSkillCodes
          )
        : null;
    const questionGrade = lesson.doAndLearn[0]?.question?.grade;
    const resolvedLessonGrade =
      matchedSkill?.grade ??
      (Number.isInteger(questionGrade) && questionGrade! >= 1 && questionGrade! <= 6
        ? questionGrade!
        : grade);
    const extraPracticeSearch =
      matchedSkill && targetCurriculum
        ? buildTrainingSearch({
            grade: matchedSkill.grade,
            curriculum: targetCurriculum,
            skill: matchedSkill.code,
          })
        : null;
    const masteryCheckSearch =
      matchedSkill && targetCurriculum
        ? buildTrainingSearch({
            grade: matchedSkill.grade,
            curriculum: targetCurriculum,
            skill: matchedSkill.code,
            mode: "mastery-check",
          })
        : null;
    const contextCorrected = Boolean(
      extraPracticeSearch &&
        ((search.skill && search.skill !== matchedSkill!.code) ||
          (search.grade !== undefined && parseValidGrade(search.grade) !== matchedSkill!.grade) ||
          (search.curriculum &&
            search.curriculum !== ACADEMY_ALL_CURRICULA &&
            search.curriculum !== targetCurriculum))
    );
    const catalogsPending =
      trainingCurriculaQuery.isPending ||
      trainingSkillsQuery.isPending ||
      (needsHotsWheel && hotsWheelQuery.isPending);
    const catalogsError =
      trainingCurriculaQuery.isError ||
      trainingSkillsQuery.isError ||
      (needsHotsWheel && hotsWheelQuery.isError);
    return (
      <div className="space-y-5">
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase text-cyan-300">
              {t("academy:ageTag", { band: lesson.ageBand })} •{" "}
              {t("academy:skillProgress.completionPct", { pct: lesson.completionPct })}
            </p>
            <h1 className="text-2xl font-extrabold text-white">{lesson.title}</h1>
          </div>
          <div className="flex items-center gap-2">
            {lesson.scrollEarned ? (
              <CurrencyPill kind="SCROLL" value="+1" label={t("common:currencies.scrolls")} />
            ) : null}
            <GalaxyButton
              variant="secondary"
              onClick={() => onBackToTopics(resolvedLessonGrade, navigationCurriculum)}
            >
              {t("academy:backToTopics")}
            </GalaxyButton>
          </div>
        </GalaxyCard>

        {/* Stage 1 & 2: Real Media, Authored Walkthroughs, or Read-Only Worked Examples (no empty placeholders) */}
        <LessonMediaSection
          key={`${lesson.code}-${locale}-${resolvedLessonGrade}`}
          lesson={lesson}
          locale={locale}
          resolvedLessonGrade={resolvedLessonGrade}
          onPractice={goToGuidedPractice}
          onStepCount={setMediaSteps}
        />

        {/* Hands-on exploration before guided practice; falls through when the skill has no config. */}
        <HandsOnExploration
          key={`exploration-${lesson.code}-${locale}-${resolvedLessonGrade}`}
          skillCode={lesson.skillCode}
          lessonCode={lesson.code}
          locale={locale}
          onSkip={goToGuidedPractice}
        />

        {/* Teaching body: authored concept teaching before practice, when present. */}
        {lesson.teachingBody ? <TeachingBodySection body={lesson.teachingBody} /> : null}

        {/* Stage 3: Do & Learn Guided Drills (with Save & Try Again!) */}
        <GalaxyCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              ref={practiceRef}
              tabIndex={-1}
              className="scroll-mt-24 text-lg font-extrabold text-white outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] rounded-md"
            >
              {t("academy:stages.doLearn", { num: mediaSteps + 1 })}
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {lesson.doAndLearn.map((item) => (
                <button
                  key={item.index}
                  type="button"
                  onClick={() => selectQuestion(item.index)}
                  className={`min-h-11 min-w-11 rounded-xl border px-3 text-xs font-bold cursor-pointer ${
                    item.index === activeQ.index
                      ? "border-[#22D3EE] bg-[#6366F1] text-white"
                      : item.solved
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : item.lastWrong
                          ? "border-red-400 bg-red-500/20 text-red-200"
                          : "border-indigo-400/25 bg-[#1E2A55] text-slate-200"
                  }`}
                >
                  {t("academy:questionTab", { index: item.index })}
                </button>
              ))}
            </div>
          </div>

          {lesson.scrollEarned ? (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2 text-sm font-bold text-emerald-200">
              ✦ {t("academy:scrollEarnedBanner")}
            </div>
          ) : lesson.doAndLearn.every((item) => item.solved) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2">
              <p className="text-sm font-bold text-amber-200">{t("academy:scrollRetryHint")}</p>
              <GalaxyButton
                variant="gold"
                disabled={retryMutation.isPending}
                onClick={() =>
                  retryMutation.mutate({
                    sessionKey,
                    generation: currentSessionGeneration(),
                    lessonCode: lesson.code,
                    locale,
                  })
                }
              >
                {t("academy:retryScroll")}
              </GalaxyButton>
            </div>
          ) : null}

          {lesson.scrollEarned && lesson.doAndLearn.every((item) => item.solved) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-4 py-2.5">
              <p className="text-xs font-semibold text-cyan-100">{t("academy:freshSet.hint")}</p>
              <GalaxyButton
                variant="secondary"
                disabled={freshSetMutation.isPending}
                aria-busy={freshSetMutation.isPending}
                onClick={() =>
                  freshSetMutation.mutate({
                    sessionKey,
                    generation: currentSessionGeneration(),
                    lessonCode: lesson.code,
                    locale,
                    setId: lesson.setId,
                  })
                }
              >
                {freshSetMutation.isPending
                  ? t("academy:freshSet.loading")
                  : t("academy:freshSet.action")}
              </GalaxyButton>
            </div>
          ) : null}

          <QuestionPlayer
            mode="SPACE_ACADEMY"
            locale={locale}
            question={activeQ.question}
            locked={activeQ.solved || activeQ.lastWrong}
            isCorrect={activeQ.solved ? true : activeQ.lastWrong ? false : null}
            initialRetryUnlocked={activeQ.lastWrong}
            submittedAnswer={activeQ.draftAnswer}
            workedSolution={activeQ.workedSolution ?? null}
            submitting={checkMutation.isPending}
            initialHintStage={activeQ.hintStage ?? 0}
            assisted={activeQ.assisted}
            onRevealHint={async (expectedStage) => {
              const result = await hintMutation.mutateAsync({
                sessionKey,
                generation: currentSessionGeneration(),
                lessonCode: lesson.code,
                locale,
                questionIndex: activeQ.index,
                expectedStage,
                setId: lesson.setId,
              });
              return result.hintStage;
            }}
            onSaveDraft={(answers) =>
              saveMutation.mutateAsync({
                sessionKey,
                generation: currentSessionGeneration(),
                lessonCode: lesson.code,
                locale,
                questionIndex: activeQ.index,
                answers,
                setId: lesson.setId,
              })
            }
            onSubmit={async (answers) => {
              await checkMutation.mutateAsync({
                sessionKey,
                generation: currentSessionGeneration(),
                lessonCode: lesson.code,
                locale,
                questionIndex: activeQ.index,
                answers,
                setId: lesson.setId,
              });
            }}
            onNext={activeQ.index < 4 ? () => selectQuestion(activeQ.index + 1) : undefined}
          />

          {activeQ.assisted ? (
            <p
              data-testid="academy-assisted-note"
              role="status"
              className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-100"
            >
              {t("academy:masteryCheck.assistedQuestionNote")}
            </p>
          ) : null}

          {actionError ? (
            <p role="alert" className="text-sm font-bold text-red-300">
              {actionError}
            </p>
          ) : null}
        </GalaxyCard>

        {/* Stage 4: Mission Self-Check */}
        <GalaxyCard className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              ref={selfCheckRef}
              tabIndex={-1}
              className="scroll-mt-24 rounded-md text-lg font-extrabold text-white outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
            >
              {t("academy:stages.selfCheck", { num: mediaSteps + 2 })}
            </h2>
            {catalogsPending ? (
              <span className="inline-flex min-h-11 items-center text-xs font-semibold text-slate-300">
                {t("academy:extraPracticeLoading")}
              </span>
            ) : catalogsError ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void trainingCurriculaQuery.refetch();
                    void trainingSkillsQuery.refetch();
                    if (needsHotsWheel) void hotsWheelQuery.refetch();
                  }}
                  className="inline-flex min-h-11 items-center rounded-xl border border-amber-400/40 px-3 text-xs font-bold text-amber-200 hover:bg-amber-500/15 cursor-pointer"
                >
                  {t("common:common.retry")}
                </button>
                <Link
                  to="/$locale/training"
                  params={{ locale }}
                  className="inline-flex min-h-11 items-center px-2 text-xs font-bold text-cyan-300 hover:underline"
                >
                  {t("academy:openTrainingCatalog")}
                </Link>
              </div>
            ) : extraPracticeSearch ? (
              <Link
                to="/$locale/training"
                params={{ locale }}
                search={extraPracticeSearch}
                className="inline-flex min-h-11 items-center rounded-xl px-2 text-xs font-bold text-cyan-300 hover:underline"
              >
                {t("academy:extraPractice")}
              </Link>
            ) : (
              <Link
                to="/$locale/training"
                params={{ locale }}
                className="inline-flex min-h-11 items-center rounded-xl px-2 text-xs font-bold text-cyan-300 hover:underline"
              >
                {t("academy:openTrainingCatalog")}
              </Link>
            )}
          </div>
          {catalogsError ? (
            <p role="alert" className="text-xs font-semibold text-amber-200">
              {t("academy:extraPracticeLoadError")}
            </p>
          ) : !catalogsPending && !extraPracticeSearch ? (
            <p role="status" className="text-xs font-semibold text-amber-200">
              {t("academy:extraPracticeUnavailable")}
            </p>
          ) : contextCorrected ? (
            <p role="status" className="text-xs font-semibold text-amber-200">
              {t("academy:contextCorrectedNotice")}
            </p>
          ) : null}
          <div className="space-y-2">
            {lesson.selfCheck.map((item) => (
              <label
                key={item.key}
                className="flex min-h-11 items-center gap-3 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/70 px-3.5 py-2 text-sm text-slate-100 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) =>
                    selfCheckMutation.mutate({
                      sessionKey,
                      generation: currentSessionGeneration(),
                      lessonCode: lesson.code,
                      locale,
                      itemKey: item.key,
                      checked: e.target.checked,
                    })
                  }
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </GalaxyCard>

        {/* Independent Mastery Check: separate from guided Academy completion. */}
        <GalaxyCard className="space-y-3">
          <div data-testid="academy-mastery-check" className="space-y-3">
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-white">
                {t("academy:masteryCheck.title")}
              </h2>
              <p className="text-sm text-slate-300">
                {t("academy:masteryCheck.description")}
              </p>
            </div>
            <div className="space-y-1 rounded-xl border border-indigo-400/25 bg-[#1E2A55]/70 px-3.5 py-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-cyan-300">
                {t("academy:masteryCheck.trainingMasteryLabel")}
              </p>
              {trainingSkillsQuery.isPending ? (
                <p role="status" className="text-sm font-semibold text-slate-300">
                  {t("academy:masteryCheck.loading")}
                </p>
              ) : trainingSkillsQuery.isError ? (
                <p
                  role="status"
                  data-testid="academy-training-mastery-unavailable"
                  className="text-sm font-semibold text-amber-200"
                >
                  {t("academy:masteryCheck.loadError")}
                </p>
              ) : matchedSkill && matchedSkill.attemptsCount > 0 ? (
                <p
                  data-testid="academy-training-mastery"
                  className="text-sm font-bold text-cyan-100"
                >
                  {t("academy:masteryCheck.value", {
                    tier: t(
                      `common:proficiency.${matchedSkill.proficiencyTier.toLowerCase()}`
                    ),
                    pct: matchedSkill.proficiencyPct,
                    correct: matchedSkill.correctCount,
                    attempts: matchedSkill.attemptsCount,
                  })}
                </p>
              ) : (
                <div className="space-y-0.5">
                  <p
                    data-testid="academy-training-mastery-unassessed"
                    className="text-sm font-bold text-slate-200"
                  >
                    {t("academy:masteryCheck.unassessed")}
                  </p>
                  <p className="text-xs text-slate-300">
                    {t("academy:masteryCheck.unassessedHint")}
                  </p>
                </div>
              )}
            </div>
            {lesson.doAndLearn.some((item) => item.assisted) ? (
              <p
                data-testid="academy-assisted-summary"
                role="status"
                className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-100"
              >
                {t("academy:masteryCheck.assistedNotice")}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-300">
                {t("academy:masteryCheck.actionHint")}
              </p>
              {catalogsPending ? (
                <span className="inline-flex min-h-11 items-center text-xs font-semibold text-slate-300">
                  {t("academy:extraPracticeLoading")}
                </span>
              ) : masteryCheckSearch ? (
                <Link
                  to="/$locale/training"
                  params={{ locale }}
                  search={masteryCheckSearch}
                  className={`${galaxyButtonClass("primary", "md")} min-h-11`}
                >
                  {t("academy:masteryCheck.action")}
                </Link>
              ) : (
                <p role="status" className="text-xs font-semibold text-amber-200">
                  {t("academy:masteryCheck.unavailable")}
                </p>
              )}
            </div>
          </div>
        </GalaxyCard>
      </div>
    );
  }

  // Topic Hub View
}

export function SpaceAcademyPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["academy", "common"]);
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseAcademySearch(rawSearch);
  const user = useAuthStore((s) => s.user);
  const openLoginModal = useAuthStore((s) => s.openLoginModal);
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const skillListRef = useRef<HTMLDivElement>(null);
  const urlGrade = parseValidGrade(search.grade);
  const hasInvalidUrlGrade = search.grade !== undefined && urlGrade === null;
  const grade = urlGrade ?? user?.grade ?? 1;
  const activeLessonCode = search.lesson ?? null;
  const sessionKey = user?.id ?? "guest";
  const rawUrlCurriculum = search.curriculum?.trim() || undefined;
  const hasExplicitUrlCurriculum = Boolean(rawUrlCurriculum);
  const savedCurriculum = readSavedAcademyCurriculum(user?.id);

  const hubCurriculaQuery = useQuery({
    queryKey: ["training-curricula", locale],
    queryFn: () => apiClient.getCurricula(locale),
    enabled: !activeLessonCode,
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const curricula = hubCurriculaQuery.data?.curricula;
  const isKnownCurriculum = (code: string | undefined) =>
    Boolean(code && curricula?.some((c) => c.code === code));

  let effectiveCurriculum: string | undefined;
  let hasInvalidUrlCurriculum = false;
  let preserveAllOverrideInUrl = false;
  let waitingForSavedPrefValidation = false;

  if (hasExplicitUrlCurriculum) {
    if (rawUrlCurriculum === ACADEMY_ALL_CURRICULA) {
      effectiveCurriculum = undefined;
      preserveAllOverrideInUrl = true;
    } else if (hubCurriculaQuery.isPending) {
      effectiveCurriculum = rawUrlCurriculum;
    } else if (hubCurriculaQuery.isError) {
      effectiveCurriculum = undefined;
    } else if (isKnownCurriculum(rawUrlCurriculum)) {
      effectiveCurriculum = rawUrlCurriculum;
    } else {
      effectiveCurriculum = undefined;
      hasInvalidUrlCurriculum = true;
    }
  } else if (savedCurriculum) {
    if (hubCurriculaQuery.isPending) {
      waitingForSavedPrefValidation = true;
    } else if (hubCurriculaQuery.isError) {
      effectiveCurriculum = undefined;
    } else if (isKnownCurriculum(savedCurriculum)) {
      effectiveCurriculum = savedCurriculum;
    }
  }

  const visibleCurricula = hubCurriculaQuery.isError ? [] : (curricula ?? []);
  const activeCurriculumKey = effectiveCurriculum ?? ACADEMY_ALL_CURRICULA;
  const activeCurriculumName = effectiveCurriculum
    ? (curricula?.find((c) => c.code === effectiveCurriculum)?.name ?? effectiveCurriculum)
    : t("academy:curriculumFilter.allTracks");
  const waitingForUrlCurriculumValidation =
    hasExplicitUrlCurriculum &&
    rawUrlCurriculum !== ACADEMY_ALL_CURRICULA &&
    hubCurriculaQuery.isPending;
  const preservedUrlCurriculum =
    hubCurriculaQuery.isError && hasExplicitUrlCurriculum ? rawUrlCurriculum : undefined;
  const urlCurriculumForNav =
    effectiveCurriculum ??
    (preserveAllOverrideInUrl ? ACADEMY_ALL_CURRICULA : preservedUrlCurriculum);
  const urlCurriculumForGradeNav =
    effectiveCurriculum ??
    (preserveAllOverrideInUrl ? ACADEMY_ALL_CURRICULA : preservedUrlCurriculum);

  const topicsQuery = useQuery({
    queryKey: ["academy-topics", sessionKey, grade, activeCurriculumKey, locale],
    queryFn: () =>
      effectiveCurriculum
        ? apiClient.getAcademyTopics(grade, locale, effectiveCurriculum)
        : apiClient.getAcademyTopics(grade, locale),
    enabled: !waitingForSavedPrefValidation,
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const trainingSkillsQuery = useQuery({
    queryKey: ["training-skills", sessionKey, "ALL", 0, locale],
    queryFn: () => apiClient.getSkills("ALL", 0, locale),
    enabled: !activeLessonCode,
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const handleSelectCurriculum = (nextCurriculum: string | undefined) => {
    writeSavedAcademyCurriculum(user?.id, nextCurriculum);
    const navCurriculum =
      nextCurriculum ??
      (readSavedAcademyCurriculum(user?.id) ? ACADEMY_ALL_CURRICULA : undefined);
    void navigate({
      to: "/$locale/academy",
      params: { locale },
      search: buildAcademySearch({
        grade,
        curriculum: navCurriculum,
      }),
      replace: true,
    });
  };

  if (activeLessonCode) {
    return (
      <SpaceAcademyLessonView
        key={activeLessonCode}
        locale={locale}
        activeLessonCode={activeLessonCode}
        search={search}
        grade={grade}
        sessionKey={sessionKey}
        onBackToTopics={(targetGrade, validatedCurriculum) => {
          void navigate({
            to: "/$locale/academy",
            params: { locale },
            search: buildAcademySearch({
              grade: targetGrade,
              curriculum: validatedCurriculum,
            }),
          });
        }}
        onQuestionChange={(question, replace) => {
          void navigate({
            to: "/$locale/academy",
            params: { locale },
            search: buildAcademySearch({ ...search, step: undefined, question }),
            replace,
            resetScroll: false,
          });
        }}
      />
    );
  }

  const topicsList = topicsQuery.data?.topics ?? [];
  const skillCount = topicsQuery.data?.skillProgress?.length ?? 0;
  const showAllSkills = () => {
    flushSync(() => setSkillsExpanded(true));
    skillListRef.current?.scrollIntoView?.({ behavior: "smooth" });
    skillListRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="space-y-6">
      <GalaxyCard className="space-y-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white">🚀 {t("academy:title")}</h1>
          <p className="text-sm text-slate-300">{t("academy:subtitle")}</p>
        </div>

        {hasInvalidUrlGrade ? (
          <p
            role="alert"
            className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-sm font-semibold text-amber-100"
          >
            {t("academy:invalidGradeNotice", {
              requestedGrade: String(search.grade),
              grade,
            })}
          </p>
        ) : null}

        {hasInvalidUrlCurriculum ? (
          <p
            role="alert"
            className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-sm font-semibold text-amber-100"
          >
            {t("academy:invalidCurriculumNotice", {
              requestedCurriculum: rawUrlCurriculum,
              grade,
            })}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6].map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={grade === g}
              onClick={() => {
                void navigate({
                  to: "/$locale/academy",
                  params: { locale },
                  search: buildAcademySearch({
                    grade: g,
                    curriculum: urlCurriculumForGradeNav,
                  }),
                  replace: true,
                });
              }}
              className={`min-h-11 rounded-xl px-3.5 text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${
                grade === g ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
              }`}
            >
              {t("common:common.grade", { grade: g })}
            </button>
          ))}
        </div>

        <fieldset className="space-y-2 border-t border-indigo-400/20 pt-3">
          <legend className="text-xs font-bold uppercase tracking-wide text-cyan-300">
            {t("academy:curriculumFilter.label")}
          </legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={!effectiveCurriculum}
              onClick={() => handleSelectCurriculum(undefined)}
              className={`min-h-11 rounded-xl border px-3.5 py-2 text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${
                !effectiveCurriculum
                  ? "border-[#22D3EE] bg-[#6366F1] text-white"
                  : "border-indigo-400/25 bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
              }`}
            >
              {t("academy:curriculumFilter.allTracks")}
            </button>
            {visibleCurricula.map((cur) => {
              const selected = effectiveCurriculum === cur.code;
              return (
                <button
                  key={cur.code}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleSelectCurriculum(cur.code)}
                  className={`min-h-11 rounded-xl border px-3.5 py-2 text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${
                    selected
                      ? "border-[#22D3EE] bg-[#6366F1] text-white"
                      : "border-indigo-400/25 bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
                  }`}
                >
                  {cur.name}
                </button>
              );
            })}
          </div>
          {hubCurriculaQuery.isError ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <p role="status" className="text-xs font-semibold text-amber-200">
                {t("academy:curriculumFilter.loadError", { grade })}
              </p>
              <GalaxyButton
                variant="secondary"
                onClick={() => void hubCurriculaQuery.refetch()}
              >
                {t("common:common.retry")}
              </GalaxyButton>
            </div>
          ) : null}
        </fieldset>
      </GalaxyCard>

      {effectiveCurriculum === HOTS_CURRICULUM_CODE ? (
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3 border-cyan-400/35 bg-[#1A2550]/90">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
              <Sparkles className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <span>{t("academy:hotsBanner.title")}</span>
            </h2>
            <p className="text-xs text-slate-200">
              {t("academy:hotsBanner.description", { grade })}
            </p>
          </div>
          <Link
            to="/$locale/training"
            params={{ locale }}
            search={buildTrainingSearch({ curriculum: HOTS_CURRICULUM_CODE, grade })}
            className={galaxyButtonClass("gold", "md")}
          >
            {t("academy:hotsBanner.cta")}
          </Link>
        </GalaxyCard>
      ) : null}

      {topicsQuery.data &&
      !topicsQuery.isError &&
      !waitingForSavedPrefValidation &&
      !waitingForUrlCurriculumValidation ? (
        <GalaxyCard className="space-y-4">
          <AcademyProgressPanel
            locale={locale}
            grade={grade}
            curriculum={effectiveCurriculum}
            data={topicsQuery.data}
            isLoading={topicsQuery.isPending}
            trainingSkills={trainingSkillsQuery.data?.skills}
            trainingSkillsLoading={trainingSkillsQuery.isPending}
            trainingSkillsError={trainingSkillsQuery.isError}
          />
          {skillCount > SKILL_PREVIEW_COUNT ? (
            <button
              type="button"
              onClick={showAllSkills}
              className="inline-flex min-h-11 items-center text-sm font-bold text-cyan-300 hover:underline cursor-pointer"
            >
              {t("academy:skillProgress.showAll", { count: skillCount })}
            </button>
          ) : null}
        </GalaxyCard>
      ) : null}

      {topicsQuery.isError ? (
        (() => {
          const authRequired = isAuthRequiredError(topicsQuery.error);
          return (
            <GalaxyCard className="space-y-3 text-center">
              <p role="alert" className="text-sm font-bold text-red-300">
                {authRequired ? t("academy:signInRequired") : t("academy:loadError")}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {authRequired ? (
                  user ? (
                    <GalaxyButton onClick={() => openLoginModal()}>
                      {t("academy:signInAction")}
                    </GalaxyButton>
                  ) : (
                    <Link
                      to="/$locale/login"
                      params={{ locale }}
                      className={galaxyButtonClass("primary", "md")}
                    >
                      {t("academy:signInAction")}
                    </Link>
                  )
                ) : (
                  <GalaxyButton variant="secondary" onClick={() => void topicsQuery.refetch()}>
                    {t("common:common.retry")}
                  </GalaxyButton>
                )}
              </div>
            </GalaxyCard>
          );
        })()
      ) : waitingForSavedPrefValidation ||
        waitingForUrlCurriculumValidation ||
        topicsQuery.isPending ? (
        <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
      ) : topicsList.length === 0 && effectiveCurriculum ? (
        <GalaxyCard className="space-y-3 text-center">
          <h2 className="text-lg font-extrabold text-white">
            {t("academy:curriculumFilter.emptyTitle")}
          </h2>
          <p className="text-sm text-slate-300">
            {t("academy:curriculumFilter.emptyDescription", {
              curriculum: activeCurriculumName,
              grade,
            })}
          </p>
          <div>
            <GalaxyButton variant="secondary" onClick={() => handleSelectCurriculum(undefined)}>
              {t("academy:curriculumFilter.showAllAction", { grade })}
            </GalaxyButton>
          </div>
        </GalaxyCard>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {topicsList.map((topic) => (
          <GalaxyCard key={topic.code} className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-white">{topic.title}</h2>
                <p className="text-xs text-slate-300">
                  {t("academy:ageTag", { band: topic.ageBand })}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-1 text-xs font-bold text-emerald-200">
                <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                {t("academy:scrollsProgress", {
                  earned: topic.scrollsEarned,
                  total: topic.totalScrolls,
                })}
              </span>
            </div>

            <div className="space-y-2">
              {topic.lessons.map((l) => {
                const started = lessonStarted(l);
                const completed = lessonCompleted(l);
                return (
                  <div
                    key={l.code}
                    data-lesson-row={l.code}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#1E2A55]/80 px-3.5 py-2.5"
                  >
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-bold text-white">
                        {l.scrollEarned || completed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                        ) : null}
                        <span>{l.title}</span>
                      </p>
                      <p className="text-xs text-slate-300">
                        {!started
                          ? t("academy:resume.notStarted")
                          : l.completionPct > 0
                            ? t("academy:resume.lessonProgress", { pct: l.completionPct })
                            : t("academy:resume.inProgress")}
                      </p>
                    </div>
                    <GalaxyButton
                      onClick={() => {
                        void navigate({
                          to: "/$locale/academy",
                          params: { locale },
                          search: buildLessonRowSearch(
                            { ...l, started, completed },
                            grade,
                            urlCurriculumForNav
                          ),
                        });
                      }}
                    >
                      {t("academy:openLesson")}
                    </GalaxyButton>
                  </div>
                );
              })}
            </div>
          </GalaxyCard>
        ))}
      </div>

      {skillCount > 0 && !topicsQuery.isError ? (
        <div ref={skillListRef} tabIndex={-1} className="scroll-mt-24 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]">
          <GalaxyCard>
            <SkillProgressList
              locale={locale}
              curriculum={effectiveCurriculum}
              skills={topicsQuery.data?.skillProgress}
              trainingSkills={trainingSkillsQuery.data?.skills}
              trainingSkillsLoading={trainingSkillsQuery.isPending}
              trainingSkillsError={trainingSkillsQuery.isError}
              limit={SKILL_PREVIEW_COUNT}
              expanded={skillsExpanded}
              onToggle={() => setSkillsExpanded((open) => !open)}
            />
          </GalaxyCard>
        </div>
      ) : null}
    </div>
  );
}
