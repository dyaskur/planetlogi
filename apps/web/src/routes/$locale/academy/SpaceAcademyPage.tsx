import { useRef, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, PlayCircle, ScrollText } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ApiError } from "@planetlogi/api-client";
import { CurrencyPill, GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, currentSessionGeneration, useAuthStore } from "../../../store/authStore";
import {
  buildAcademySearch,
  buildTrainingSearch,
  collectHotsWheelSkillCodes,
  needsHotsWheelLookup,
  parseAcademySearch,
  parseValidGrade,
  pickSupportedCurriculum,
} from "../training/practiceContext";
import { ConceptWalkthroughPlayer } from "./ConceptWalkthroughPlayer";
import { CONCEPT_WALKTHROUGHS } from "./conceptWalkthroughs";
import { LessonMovieSlot } from "./movie/LessonMovieSlot";
import { isMovieLesson } from "./movie/lessonMovies";

type LessonMutationVars = {
  sessionKey: string;
  generation: number;
  lessonCode: string;
  locale: string;
  questionIndex: number;
  answers: Record<string, string>;
};

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function isAuthRequiredError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.sessionExpired);
}

function LessonVideo({
  title,
  youtubeId,
  url,
  captionsUrl,
  locale,
  placeholder,
}: {
  title: string;
  youtubeId?: string;
  url?: string;
  captionsUrl?: string;
  locale: string;
  placeholder: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-white">{title}</p>
      {youtubeId && YOUTUBE_ID.test(youtubeId) ? (
        // Privacy-enhanced embed (no cookies until playback) with captions in the UI locale.
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&modestbranding=1&playsinline=1&cc_load_policy=1&cc_lang_pref=${locale}&hl=${locale}`}
          title={title}
          className="aspect-video w-full rounded-xl border border-indigo-400/20 bg-black"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          allowFullScreen
        />
      ) : url ? (
        <video
          controls
          preload="metadata"
          className="aspect-video w-full rounded-xl border border-indigo-400/20 bg-black"
          aria-label={title}
        >
          <source src={url} />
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
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-indigo-400/20 bg-[#0B1026] p-4">
          <PlayCircle className="h-10 w-10 shrink-0 text-[#22D3EE]" aria-hidden="true" />
          <p className="text-xs text-slate-400">{placeholder}</p>
        </div>
      )}
    </div>
  );
}

export function SpaceAcademyPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["academy", "common"]);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseAcademySearch(rawSearch);
  const user = useAuthStore((s) => s.user);
  const openLoginModal = useAuthStore((s) => s.openLoginModal);
  // Derive grade and active lesson from URL search params so browser Back/Forward,
  // reloads, and locale switches stay in sync. Auth hydration can also finish after
  // first render, so fall back to user?.grade ?? 1 only when no valid grade is chosen.
  const urlGrade = parseValidGrade(search.grade);
  const grade = urlGrade ?? user?.grade ?? 1;
  const activeLessonCode = search.lesson ?? null;
  const [qState, setQState] = useState<{ lessonCode: string | null; index: number }>({
    lessonCode: activeLessonCode,
    index: 1,
  });
  const qIdx = qState.lessonCode === activeLessonCode ? qState.index : 1;
  const setQIdx = (index: number) => setQState({ lessonCode: activeLessonCode, index });
  const [errorState, setErrorState] = useState<{ lessonCode: string | null; message: string | null }>({
    lessonCode: activeLessonCode,
    message: null,
  });
  const actionError = errorState.lessonCode === activeLessonCode ? errorState.message : null;
  const setActionError = (message: string | null) =>
    setErrorState({ lessonCode: activeLessonCode, message });
  const sessionKey = user?.id ?? "guest";
  const practiceRef = useRef<HTMLDivElement>(null);

  const topicsQuery = useQuery({
    queryKey: ["academy-topics", sessionKey, grade, locale],
    queryFn: () => apiClient.getAcademyTopics(grade, locale),
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const lessonQuery = useQuery({
    queryKey: ["academy-lesson", sessionKey, activeLessonCode, locale],
    queryFn: () => apiClient.getAcademyLesson(activeLessonCode!, locale),
    enabled: Boolean(activeLessonCode),
    retry: (failureCount, err) =>
      !isAuthRequiredError(err) &&
      !(err instanceof ApiError && err.status === 404) &&
      failureCount < 1,
  });

  const trainingCurriculaQuery = useQuery({
    queryKey: ["training-curricula", locale],
    queryFn: () => apiClient.getCurricula(locale),
    enabled: Boolean(activeLessonCode && lessonQuery.data),
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const trainingSkillsQuery = useQuery({
    queryKey: ["training-skills", "ALL", 0, locale],
    queryFn: () => apiClient.getSkills("ALL", 0, locale),
    enabled: Boolean(activeLessonCode && lessonQuery.data),
    retry: (failureCount, err) => !isAuthRequiredError(err) && failureCount < 1,
  });

  const lessonMatchedSkill = lessonQuery.data?.skillCode
    ? trainingSkillsQuery.data?.skills.find((sk) => sk.code === lessonQuery.data.skillCode)
    : undefined;
  const needsHotsWheel = Boolean(
    activeLessonCode &&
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

  const saveMutation = useMutation({
    mutationFn: (vars: LessonMutationVars) =>
      apiClient.saveAcademyDraft(vars.lessonCode, vars.questionIndex, vars.answers, vars.locale),
    onSuccess: (lesson, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], lesson);
      setActionError(null);
    },
    onError: () => setActionError(t("academy:actionError")),
  });

  const checkMutation = useMutation({
    mutationFn: (vars: LessonMutationVars) =>
      apiClient.checkAcademyAnswer(vars.lessonCode, vars.questionIndex, vars.answers, vars.locale),
    onSuccess: (data, vars) => {
      if (currentSessionGeneration() !== vars.generation) return;
      queryClient.setQueryData(["academy-lesson", vars.sessionKey, vars.lessonCode, vars.locale], data.lesson);
      void queryClient.invalidateQueries({ queryKey: ["academy-topics", vars.sessionKey] });
      setActionError(null);
    },
    onError: () => setActionError(t("academy:actionError")),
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
      setActionError(null);
    },
    onError: () => setActionError(t("academy:actionError")),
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
      setActionError(null);
    },
    onError: () => setActionError(t("academy:actionError")),
  });

  function navigateBackToTopics(targetGrade: number) {
    void navigate({
      to: "/$locale/academy",
      params: { locale },
      search: buildAcademySearch({ grade: targetGrade }),
    });
  }

  if (activeLessonCode && lessonQuery.isError) {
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
          <GalaxyButton variant="secondary" onClick={() => navigateBackToTopics(grade)}>
            {t("academy:backToTopics")}
          </GalaxyButton>
        </div>
      </GalaxyCard>
    );
  }

  if (activeLessonCode && !lessonQuery.data) {
    return (
      <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
    );
  }

  // Active Lesson 4-Stage Timeline View
  if (activeLessonCode && lessonQuery.data) {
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
    const contextCorrected = Boolean(
      extraPracticeSearch &&
        ((search.skill && search.skill !== matchedSkill!.code) ||
          (search.grade !== undefined && parseValidGrade(search.grade) !== matchedSkill!.grade) ||
          (search.curriculum && search.curriculum !== targetCurriculum))
    );
    const catalogsPending =
      trainingCurriculaQuery.isPending ||
      trainingSkillsQuery.isPending ||
      (needsHotsWheel && hotsWheelQuery.isPending);
    const catalogsError =
      trainingCurriculaQuery.isError ||
      trainingSkillsQuery.isError ||
      (needsHotsWheel && hotsWheelQuery.isError);
    // The movie tells the story and teaches the concept. It steps in while either real video is missing.
    const hasStory = Boolean(lesson.storyYoutubeId || lesson.storyVideoUrl);
    const hasConcept = Boolean(lesson.conceptYoutubeId || lesson.conceptVideoUrl);
    const movie = !(hasStory && hasConcept) && isMovieLesson(lesson.code) ? lesson.code : null;
    const showStory = hasStory || !movie;
    const showConcept = hasConcept || !movie;

    return (
      <div className="space-y-5">
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase text-cyan-300">
              {t("academy:ageTag", { band: lesson.ageBand })} • {lesson.completionPct}%
            </p>
            <h1 className="text-2xl font-extrabold text-white">{lesson.title}</h1>
          </div>
          <div className="flex items-center gap-2">
            {lesson.scrollEarned ? (
              <CurrencyPill kind="SCROLL" value="+1" label={t("common:currencies.scrolls")} />
            ) : null}
            <GalaxyButton
              variant="secondary"
              onClick={() => navigateBackToTopics(resolvedLessonGrade)}
            >
              {t("academy:backToTopics")}
            </GalaxyButton>
          </div>
        </GalaxyCard>

        {/* Stage 1 & 2: Story Launch & Watch & Learn Videos */}
        {showStory || showConcept ? (
          <div className={`grid grid-cols-1 gap-4 ${showStory && showConcept ? "md:grid-cols-2" : ""}`}>
            {showStory ? (
              <GalaxyCard className="space-y-2.5">
                <p className="text-xs font-bold uppercase text-amber-300">
                  {t("academy:stages.storyLaunch")}
                </p>
                <LessonVideo
                  title={lesson.storyVideoTitle}
                  youtubeId={lesson.storyYoutubeId}
                  url={lesson.storyVideoUrl}
                  captionsUrl={lesson.storyCaptionsUrl}
                  locale={locale}
                  placeholder={t("academy:videoPlaceholder")}
                />
              </GalaxyCard>
            ) : null}

            {showConcept ? (
              <GalaxyCard className="space-y-2.5">
                <p className="text-xs font-bold uppercase text-cyan-300">
                  {t("academy:stages.watchLearn")}
                </p>
                {!lesson.conceptYoutubeId && !lesson.conceptVideoUrl && CONCEPT_WALKTHROUGHS[lesson.code] ? (
                  <ConceptWalkthroughPlayer
                    key={lesson.code}
                    walkthrough={CONCEPT_WALKTHROUGHS[lesson.code]!}
                    locale={locale}
                    title={lesson.conceptVideoTitle}
                  />
                ) : (
                  <LessonVideo
                    title={lesson.conceptVideoTitle}
                    youtubeId={lesson.conceptYoutubeId}
                    url={lesson.conceptVideoUrl}
                    captionsUrl={lesson.conceptCaptionsUrl}
                    locale={locale}
                    placeholder={t("academy:videoPlaceholder")}
                  />
                )}
              </GalaxyCard>
            ) : null}
          </div>
        ) : null}
        {movie ? (
          <div className="space-y-2.5">
            <h2 className="text-lg font-extrabold text-white">{t("academy:stages.watchPlay")}</h2>
            <LessonMovieSlot
              key={`${lesson.code}-${locale}`}
              lessonCode={movie}
              locale={locale}
              title={lesson.storyVideoTitle}
              onFinish={() => practiceRef.current?.scrollIntoView({ behavior: "smooth" })}
            />
          </div>
        ) : null}

        {/* Stage 3: Do & Learn Guided Drills (with Save & Try Again!) */}
        <div ref={practiceRef} className="scroll-mt-24" />
        <GalaxyCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-white">{t("academy:stages.doLearn")}</h2>
            <div className="flex gap-1.5">
              {lesson.doAndLearn.map((item) => (
                <button
                  key={item.index}
                  type="button"
                  onClick={() => setQIdx(item.index)}
                  className={`min-h-11 min-w-11 rounded-xl border text-xs font-bold cursor-pointer ${
                    item.index === activeQ.index
                      ? "border-[#22D3EE] bg-[#6366F1] text-white"
                      : item.solved
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : item.lastWrong
                          ? "border-red-400 bg-red-500/20 text-red-200"
                          : "border-indigo-400/25 bg-[#1E2A55] text-slate-200"
                  }`}
                >
                  Q{item.index}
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

          <QuestionPlayer
            mode="SPACE_ACADEMY"
            locale={locale}
            question={activeQ.question}
            locked={activeQ.solved || activeQ.lastWrong}
            isCorrect={activeQ.solved ? true : activeQ.lastWrong ? false : null}
            submittedAnswer={activeQ.draftAnswer}
            workedSolution={activeQ.workedSolution ?? null}
            submitting={checkMutation.isPending}
            onSaveDraft={(answers) =>
              saveMutation.mutateAsync({
                sessionKey,
                generation: currentSessionGeneration(),
                lessonCode: lesson.code,
                locale,
                questionIndex: activeQ.index,
                answers,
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
              });
            }}
            onNext={activeQ.index < 4 ? () => setQIdx(activeQ.index + 1) : undefined}
          />

          {actionError ? (
            <p role="alert" className="text-sm font-bold text-red-300">
              {actionError}
            </p>
          ) : null}
        </GalaxyCard>

        {/* Stage 4: Mission Self-Check */}
        <GalaxyCard className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-white">{t("academy:stages.selfCheck")}</h2>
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
      </div>
    );
  }

  // Topic Hub View
  return (
    <div className="space-y-6">
      <GalaxyCard className="space-y-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white">🚀 {t("academy:title")}</h1>
          <p className="text-sm text-slate-300">{t("academy:subtitle")}</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6].map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                void navigate({
                  to: "/$locale/academy",
                  params: { locale },
                  search: buildAcademySearch({ grade: g }),
                  replace: true,
                });
              }}
              className={`min-h-11 rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                grade === g ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
              }`}
            >
              {t("common:common.grade", { grade: g })}
            </button>
          ))}
        </div>
      </GalaxyCard>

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
      ) : topicsQuery.isPending ? (
        <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(topicsQuery.data?.topics ?? []).map((topic) => (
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
              {topic.lessons.map((l) => (
                <div
                  key={l.code}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#1E2A55]/80 px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-sm font-bold text-white flex items-center gap-1.5">
                      {l.scrollEarned ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      ) : null}
                      <span>{l.title}</span>
                    </p>
                    <p className="text-xs text-slate-300">{l.completionPct}%</p>
                  </div>
                  <GalaxyButton
                    onClick={() => {
                      void navigate({
                        to: "/$locale/academy",
                        params: { locale },
                        search: buildAcademySearch({ grade, lesson: l.code }),
                      });
                    }}
                  >
                    {t("academy:openLesson")}
                  </GalaxyButton>
                </div>
              ))}
            </div>
          </GalaxyCard>
        ))}
      </div>
    </div>
  );
}
