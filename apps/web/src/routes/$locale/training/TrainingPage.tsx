import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, ChevronDown, PlayCircle, Target, Timer } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import type {
  DifficultyFilter,
  GradeResult,
  PracticeSession,
  SkillView,
} from "@planetlogi/api-client";
import {
  DifficultyMeter,
  GalaxyButton,
  GalaxyCard,
  ProficiencyPill,
  StarRating,
} from "@planetlogi/ui";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import { registerLocaleSwitchGuard } from "../../../store/navigationGuard";
import { WeeklyGoalCard } from "../dashboard/WeeklyGoalCard";
import { PracticeReviewView } from "./PracticeReviewView";
import { MistakeBank } from "./MistakeBank";
import { ReviewQueueCard } from "./ReviewQueueCard";
import { SpeedDrillView } from "./SpeedDrillView";
import { closeDrillTab, isDrillTabOpen } from "./drillSession";
import {
  DIFFICULTY_FILTERS,
  HOTS_CURRICULUM_CODE,
  buildAcademySearch,
  buildTrainingSearch,
  collectHotsWheelSkillCodes,
  loadSavedCurriculum,
  loadSavedDifficulty,
  needsHotsWheelLookup,
  parseTrainingSearch,
  pickSupportedCurriculum,
  resolveTrainingContext,
  saveCurriculumPreference,
  saveDifficultyPreference,
  type TrainingSearch,
} from "./practiceContext";

const QUADRANT_COLORS = ["#6366F1", "#10B981", "#F59E0B", "#0EA5E9"] as const;

interface TopicGroup {
  code: string;
  name: string;
  skills: SkillView[];
  mastered: number;
  starsEarned: number;
}

/**
 * Keyed by sessionId so exiting or starting a new session structurally discards
 * any pending submitMutation and prevents stale answers or spinners from leaking.
 */
function ActivePracticeSession({
  locale,
  initialSession,
  initialQuestionIndex = 0,
  isMasteryCheck = false,
  guidedLessonCode,
  onBookmarksChange,
  onSessionUpdate,
  onExit,
  onReview,
}: {
  locale: Locale;
  initialSession: PracticeSession;
  initialQuestionIndex?: number;
  isMasteryCheck?: boolean;
  guidedLessonCode?: string;
  onBookmarksChange?: (indexes: number[]) => void;
  onSessionUpdate?: (
    totals: Pick<PracticeSession, "sessionId" | "answered" | "correct" | "starsEarned"> & {
      answeredIndexes: number[];
    }
  ) => void;
  onExit: () => void;
  onReview: (sessionId: string) => void;
}) {
  const { t } = useTranslation(["training", "common"]);
  const queryClient = useQueryClient();
  const [session, setSession] = useState<PracticeSession>(initialSession);
  const [qIdx, setQIdx] = useState(initialQuestionIndex);
  const [lastGrade, setLastGrade] = useState<GradeResult | null>(null);
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, string>>({});
  const [alreadyAnswered, setAlreadyAnswered] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);
  const [bookmarkedIndexes, setBookmarkedIndexes] = useState<number[]>(
    initialSession.bookmarkedIndexes ?? []
  );
  const mountedRef = useRef(true);
  const activeQuestionIdxRef = useRef(initialQuestionIndex + 1);
  const isUnfinishedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    activeQuestionIdxRef.current = qIdx + 1;
    isUnfinishedRef.current = session.questions.some(
      (_, index) => !session.answeredIndexes?.includes(index + 1)
    );
  }, [qIdx, session.questions, session.answeredIndexes]);

  useEffect(() => {
    return registerLocaleSwitchGuard(() => {
      if (!isUnfinishedRef.current) return true;
      return window.confirm(t("training:leavePracticeConfirm"));
    });
  }, [t]);

  const submitMutation = useMutation({
    mutationFn: (vars: {
      sessionId: string;
      questionIndex: number;
      answers: Record<string, string>;
    }) =>
      apiClient.submitPracticeAnswer(
        vars.sessionId,
        vars.questionIndex,
        vars.answers,
        locale
      ),
    onSuccess: (data, vars) => {
      // Reset, not invalidate: an old copy would list this question as not answered
      // until the new one arrives, with a button to answer it again.
      void queryClient.resetQueries({ queryKey: ["training-session-review", vars.sessionId] });
      void queryClient.invalidateQueries({ queryKey: ["training-active-session"] });
      void queryClient.invalidateQueries({ queryKey: ["training-skills"] });
      void queryClient.invalidateQueries({ queryKey: ["training-hots"] });
      void queryClient.invalidateQueries({ queryKey: ["training-review-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["weekly-goal"] });
      if (!mountedRef.current) return;
      if (activeQuestionIdxRef.current !== vars.questionIndex) return;
      setSubmitError(null);
      // The question may have been answered in another tab or on another device.
      // The first answer counts, so that one is shown.
      const firstAnswer = data.alreadyAnswered ? data.submittedAnswer : undefined;
      const answeredIndexes = [...(data.session.answeredIndexes ?? []), vars.questionIndex];
      setSubmittedAnswers(firstAnswer ?? vars.answers);
      setAlreadyAnswered(
        firstAnswer !== undefined &&
          Object.entries(firstAnswer).some(([key, value]) => vars.answers[key]?.trim() !== value.trim())
      );
      setLastGrade(data.result);
      setSession((prev) => {
        if (prev.sessionId !== vars.sessionId) return prev;
        return {
          ...prev,
          answered: data.session.answered,
          correct: data.session.correct,
          starsEarned: data.session.starsEarned,
          answeredIndexes: Array.from(new Set([...(prev.answeredIndexes ?? []), ...answeredIndexes])),
        };
      });
      onSessionUpdate?.({
        sessionId: data.session.sessionId,
        answered: data.session.answered,
        correct: data.session.correct,
        starsEarned: data.session.starsEarned,
        answeredIndexes,
      });
      if (data.session.bookmarkedIndexes) {
        setBookmarkedIndexes(data.session.bookmarkedIndexes);
        onBookmarksChange?.(data.session.bookmarkedIndexes);
      }
    },
    onError: () => {
      if (!mountedRef.current) return;
      setSubmitError(t("training:submitError"));
    },
  });

  const bookmarkMutation = useMutation({
    mutationFn: (vars: { questionIndex: number; bookmarked: boolean }) =>
      apiClient.bookmarkPracticeQuestion(session.sessionId, vars.questionIndex, vars.bookmarked),
    onSuccess: (res) => {
      void queryClient.resetQueries({ queryKey: ["training-session-review", res.sessionId] });
      if (!mountedRef.current) return;
      setBookmarkError(null);
      setBookmarkedIndexes(res.bookmarkedIndexes);
      onBookmarksChange?.(res.bookmarkedIndexes);
    },
    onError: () => {
      if (!mountedRef.current) return;
      setBookmarkError(t("training:bookmark.toggleError"));
    },
  });

  const currentQuestion = session.questions[qIdx]!;
  const isCurrentBookmarked = bookmarkedIndexes.includes(qIdx + 1);

  return (
    <div className="space-y-4">
      <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase text-cyan-300">{session.skillName}</p>
          <p className="text-sm font-semibold text-white">
            {t("training:sessionProgress", {
              current: qIdx + 1,
              total: session.questions.length,
            })}
          </p>
          {session.recommendation ? (
            <div
              data-testid="practice-recommendation"
              className="space-y-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2"
            >
              <p
                role="status"
                className="text-xs font-semibold text-cyan-100"
              >
                <span className="font-extrabold uppercase tracking-wide text-cyan-300">
                  {t("training:recommendation.label")}:
                </span>{" "}
                {t(`training:recommendation.reason.${session.recommendation.reason}`)}
              </p>
              {session.recommendation.tutorialHint &&
              session.recommendation.tutorialLessonCode ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-100">
                  <span>{t("training:recommendation.tutorialHint")}</span>
                  <Link
                    to="/$locale/academy"
                    params={{ locale }}
                    search={buildAcademySearch({
                      grade: currentQuestion.grade,
                      curriculum: currentQuestion.curriculumCode,
                      lesson: session.recommendation.tutorialLessonCode,
                      skill: session.skillCode,
                    })}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-cyan-400/40 bg-[#0B1026]/80 px-2.5 font-bold text-cyan-200 hover:bg-cyan-500/15"
                  >
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{t("training:tutorialBtn")}</span>
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}
          {isMasteryCheck ? (
            <div
              data-testid="mastery-check-active"
              className="space-y-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-2"
            >
              <p className="text-xs font-bold uppercase tracking-wide text-cyan-200">
                {t("training:masteryCheck.title")}
              </p>
              <p className="text-xs font-semibold text-cyan-100">
                {t("training:masteryCheck.activeNote")}
              </p>
              {session.answered > 0 ? (
                <p className="text-xs font-semibold text-slate-200">
                  {t("training:masteryCheck.result", {
                    correct: session.correct,
                    answered: session.answered,
                  })}
                </p>
              ) : null}
              {guidedLessonCode ? (
                <Link
                  to="/$locale/academy"
                  params={{ locale }}
                  search={buildAcademySearch({
                    grade: currentQuestion.grade,
                    curriculum: currentQuestion.curriculumCode,
                    lesson: guidedLessonCode,
                    skill: session.skillCode,
                  })}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-[#0B1026]/80 px-2.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
                >
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{t("training:masteryCheck.backToGuided")}</span>
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StarRating
            stars={session.starsEarned as 0 | 1 | 2 | 3}
            label={t("common:a11y.stars", { stars: session.starsEarned })}
          />
          <GalaxyButton
            variant="secondary"
            className="min-h-11"
            onClick={() => onReview(session.sessionId)}
            disabled={submitMutation.isPending}
          >
            <Bookmark className="h-4 w-4" aria-hidden="true" />
            <span>{t("training:bookmark.reviewBtn", { count: bookmarkedIndexes.length })}</span>
          </GalaxyButton>
          <GalaxyButton variant="secondary" className="min-h-11" onClick={onExit} disabled={submitMutation.isPending}>
            {t("training:backToSkills")}
          </GalaxyButton>
        </div>
      </GalaxyCard>

      {submitError ? (
        <GalaxyCard>
          <p role="alert" className="text-sm font-bold text-red-300">
            {submitError}
          </p>
        </GalaxyCard>
      ) : null}

      {bookmarkError ? (
        <GalaxyCard>
          <p role="alert" className="text-sm font-bold text-red-300">
            {bookmarkError}
          </p>
        </GalaxyCard>
      ) : null}

      <QuestionPlayer
        mode="GALAXY_TRAINING"
        locale={locale}
        question={currentQuestion}
        hintsEnabled={!isMasteryCheck}
        locked={lastGrade !== null}
        isCorrect={lastGrade ? lastGrade.isCorrect : null}
        submittedAnswer={submittedAnswers}
        resultNote={alreadyAnswered ? t("training:alreadyAnswered") : undefined}
        workedSolution={lastGrade?.workedSolution ?? null}
        submitting={submitMutation.isPending}
        extraHeaderActions={
          <button
            type="button"
            disabled={bookmarkMutation.isPending}
            aria-pressed={isCurrentBookmarked}
            onClick={() =>
              bookmarkMutation.mutate({
                questionIndex: qIdx + 1,
                bookmarked: !isCurrentBookmarked,
              })
            }
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold cursor-pointer disabled:opacity-60 ${
              isCurrentBookmarked
                ? "border-amber-500 bg-amber-100 text-amber-900"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Bookmark
              className={`h-4 w-4 ${isCurrentBookmarked ? "fill-amber-500" : ""}`}
              aria-hidden="true"
            />
            <span>
              {isCurrentBookmarked
                ? t("training:bookmark.flaggedBtn")
                : t("training:bookmark.flagBtn")}
            </span>
          </button>
        }
        onSubmit={async (answers) => {
          await submitMutation.mutateAsync({
            sessionId: session.sessionId,
            questionIndex: qIdx + 1,
            answers,
          });
        }}
        onNext={() => {
          // The next question without an answer; after the last one, back to any
          // that were jumped over from the review.
          const open = session.questions
            .map((_, index) => index)
            .filter((index) => index !== qIdx && !session.answeredIndexes?.includes(index + 1));
          const nextIndex = open.find((index) => index > qIdx) ?? open[0];
          if (nextIndex !== undefined) {
            activeQuestionIdxRef.current = nextIndex + 1;
            setQIdx(nextIndex);
            setLastGrade(null);
            setSubmittedAnswers({});
            setAlreadyAnswered(false);
            setSubmitError(null);
          } else {
            onReview(session.sessionId);
          }
        }}
      />
    </div>
  );
}

type PracticeTab = "SKILLS" | "SPEED_DRILL" | "MISTAKES";

/**
 * Keyed by routeContextKey so curriculum, grade, skill, and locale changes
 * structurally reset sticky filters, abandon in-flight startMutation/isPending
 * lockouts, close any open practice session, and prevent stale callbacks.
 */
function TrainingPageContent({
  locale,
  search,
}: {
  locale: Locale;
  search: TrainingSearch;
}) {
  const { t } = useTranslation(["training", "common"]);
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const defaultGrade = user?.grade ?? 1;
  const isMasteryCheck = search.mode === "mastery-check";
  const hasContextParams = Boolean(
    search.curriculum || search.grade !== undefined || search.skill
  );

  const [selectedTopic, setSelectedTopic] = useState<string>("ALL");
  const [topicCurriculum, setTopicCurriculum] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"HIGH_SCORE" | "PROFICIENCY">("PROFICIENCY");
  const account = useAccountScope();
  const [practiceTab, setPracticeTab] = useState<PracticeTab>(() =>
    // After a reload in the middle of a drill, go straight back to it.
    !search.skill && !isMasteryCheck && isDrillTabOpen(account) ? "SPEED_DRILL" : "SKILLS"
  );
  function selectPracticeTab(next: PracticeTab) {
    if (next !== "SPEED_DRILL") closeDrillTab(account);
    setPracticeTab(next);
  }
  const [localDifficulty, setLocalDifficulty] = useState<DifficultyFilter>(() =>
    search.difficulty ? search.difficulty : search.skill ? "all" : loadSavedDifficulty()
  );
  const [ageBand, setAgeBand] = useState("ALL");
  const [showMobileGoal, setShowMobileGoal] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<PracticeSession | null>(null);
  const [activeStartIdx, setActiveStartIdx] = useState(0);
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null);

  const difficulty: DifficultyFilter = search.difficulty
    ? search.difficulty
    : search.skill
      ? "all"
      : localDifficulty;

  const mountedRef = useRef(true);
  const startingSkillRef = useRef(false);
  const autoStartHandledRef = useRef(false);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const focusedTargetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const curriculaQuery = useQuery({
    queryKey: ["training-curricula", locale],
    queryFn: () => apiClient.getCurricula(locale),
  });

  const profileQuery = useQuery({
    queryKey: ["profile-training", user?.id],
    queryFn: () => apiClient.getProfileBundle(),
    enabled: Boolean(user?.id),
    retry: false,
  });
  const resumeQuery = useQuery({
    queryKey: ["training-active-session", user?.id, locale],
    queryFn: () => apiClient.getActivePracticeSession(locale),
    enabled: Boolean(user?.id) && !isMasteryCheck,
    retry: false,
    staleTime: 0,
  });
  const curricula = curriculaQuery.data?.curricula;
  const needsAllSkills = Boolean(search.skill);

  const allSkillsQuery = useQuery({
    queryKey: ["training-skills", user?.id ?? "guest", "ALL", 0, locale],
    queryFn: () => apiClient.getSkills("ALL", 0, locale),
    enabled: needsAllSkills,
  });

  const matchedSearchSkill = search.skill
    ? allSkillsQuery.data?.skills.find((s) => s.code === search.skill)
    : undefined;
  const needsHotsWheel = Boolean(
    search.skill &&
      curricula &&
      matchedSearchSkill &&
      needsHotsWheelLookup({
        skill: matchedSearchSkill,
        curricula,
        requestedCurriculum: search.curriculum,
      })
  );

  const hotsAllQuery = useQuery({
    queryKey: ["training-hots", "ALL", locale],
    queryFn: () => apiClient.getHotsWheel("ALL", locale),
    enabled: needsHotsWheel && !curriculaQuery.isError && !allSkillsQuery.isError,
  });

  const hotsWheelSkillCodes = useMemo(
    () =>
      hotsAllQuery.data ? collectHotsWheelSkillCodes(hotsAllQuery.data.quadrants) : undefined,
    [hotsAllQuery.data]
  );

  const isResolvingContext =
    hasContextParams &&
    (curriculaQuery.isPending ||
      (needsAllSkills && allSkillsQuery.isPending) ||
      (needsHotsWheel &&
        !curriculaQuery.isError &&
        !allSkillsQuery.isError &&
        hotsAllQuery.isPending));

  const resolution = useMemo(() => {
    return resolveTrainingContext({
      search,
      defaultGrade,
      locale,
      profileCurriculum: profileQuery.data?.settings.dailyOrbitCurricula?.length === 1
        ? profileQuery.data.settings.dailyOrbitCurricula[0] : undefined,
      savedCurriculum: loadSavedCurriculum(user?.id),
      curricula: curricula ?? [],
      allSkills: allSkillsQuery.data?.skills,
      hotsWheelSkillCodes,
    });
  }, [defaultGrade, search, curricula, allSkillsQuery.data?.skills, hotsWheelSkillCodes, locale, user, profileQuery.data]);

  const activeCurriculum = resolution.curriculum;
  if (topicCurriculum !== activeCurriculum) {
    setTopicCurriculum(activeCurriculum);
    setSelectedTopic("ALL");
  }
  const grade = hasContextParams ? resolution.grade : defaultGrade;
  const focusedSkillCode =
    !isResolvingContext && resolution.mode === "ready"
      ? resolution.focusedSkillCode
      : null;
  const showSkillCatalog =
    !isResolvingContext &&
    !curriculaQuery.isPending &&
    !curriculaQuery.isError &&
    !(needsAllSkills && allSkillsQuery.isError) &&
    !(needsHotsWheel && hotsAllQuery.isError) &&
    !(
      resolution.mode === "recovery" &&
      (resolution.reason === "invalidCurriculum" || resolution.reason === "invalidGrade")
    );

  const skillsQuery = useQuery({
    queryKey: [
      "training-skills",
      user?.id ?? "guest",
      activeCurriculum,
      grade,
      locale,
      difficulty,
    ],
    queryFn: () =>
      difficulty === "all"
        ? apiClient.getSkills(activeCurriculum, grade, locale)
        : apiClient.getSkills(activeCurriculum, grade, locale, undefined, difficulty),
    enabled: showSkillCatalog && activeCurriculum !== HOTS_CURRICULUM_CODE,
  });

  const hotsQuery = useQuery({
    queryKey: ["training-hots", ageBand, locale, difficulty],
    queryFn: () =>
      difficulty === "all"
        ? apiClient.getHotsWheel(ageBand, locale)
        : apiClient.getHotsWheel(ageBand, locale, difficulty),
    enabled: showSkillCatalog && activeCurriculum === HOTS_CURRICULUM_CODE,
  });

  const academyLinksGrade = activeCurriculum === HOTS_CURRICULUM_CODE ? 0 : grade;
  const academyLinksQuery = useQuery({
    queryKey: ["training-academy-links", academyLinksGrade, locale],
    queryFn: () => apiClient.getAcademyTopics(academyLinksGrade, locale),
    enabled: showSkillCatalog,
  });

  const isCatalogError =
    curriculaQuery.isError ||
    (needsAllSkills && allSkillsQuery.isError) ||
    (needsHotsWheel && hotsAllQuery.isError) ||
    (showSkillCatalog && activeCurriculum !== HOTS_CURRICULUM_CODE && skillsQuery.isError) ||
    (showSkillCatalog && activeCurriculum === HOTS_CURRICULUM_CODE && hotsQuery.isError);

  const lessonBySkill = useMemo(() => {
    const map = new Map<string, string>();
    for (const topic of academyLinksQuery.data?.topics ?? []) {
      for (const lesson of topic.lessons ?? []) {
        if (lesson.skillCode && !map.has(lesson.skillCode)) {
          map.set(lesson.skillCode, lesson.code);
        }
      }
    }
    return map;
  }, [academyLinksQuery.data]);

  const skillsList = skillsQuery.data?.skills;
  const topicGroups = useMemo<TopicGroup[]>(() => {
    const groups = new Map<string, TopicGroup>();
    const list = skillsList ?? [];
    for (const sk of list) {
      const code = sk.topicCode || "general";
      const name = sk.topicName || t("training:generalTopic");
      let group = groups.get(code);
      if (!group) {
        group = { code, name, skills: [], mastered: 0, starsEarned: 0 };
        groups.set(code, group);
      }
      group.skills.push(sk);
      if (sk.proficiencyTier === "MASTERY") group.mastered += 1;
      group.starsEarned += sk.bestStars;
    }
    return Array.from(groups.values());
  }, [skillsList, t]);

  const visibleGroups =
    selectedTopic === "ALL"
      ? topicGroups
      : topicGroups.filter((g) => g.code === selectedTopic);
  const totalSkillsCount = skillsList?.length ?? 0;

  const targetKey = focusedSkillCode
    ? `${activeCurriculum}|${grade}|${focusedSkillCode}`
    : null;
  const isTargetListReady =
    activeCurriculum === HOTS_CURRICULUM_CODE
      ? Boolean(hotsQuery.data)
      : Boolean(skillsQuery.data);
  const targetRowVisible = useMemo(() => {
    if (!focusedSkillCode || !isTargetListReady) return false;
    if (activeCurriculum === HOTS_CURRICULUM_CODE) {
      return (hotsQuery.data?.quadrants ?? []).some((q) =>
        q.heuristics.some((h) => h.skills.some((sk) => sk.code === focusedSkillCode))
      );
    }
    return visibleGroups.some((g) => g.skills.some((sk) => sk.code === focusedSkillCode));
  }, [focusedSkillCode, isTargetListReady, activeCurriculum, hotsQuery.data, visibleGroups]);

  const isUnfiltered =
    activeCurriculum === HOTS_CURRICULUM_CODE
      ? ageBand === "ALL"
      : selectedTopic === "ALL";
  const targetMissingAfterLoad =
    !isCatalogError &&
    !isResolvingContext &&
    showSkillCatalog &&
    resolution.mode === "ready" &&
    Boolean(focusedSkillCode) &&
    isTargetListReady &&
    isUnfiltered &&
    !targetRowVisible;
  const missingInTrackRecoveryTarget = useMemo(() => {
    if (!targetMissingAfterLoad || !focusedSkillCode || !curricula || !matchedSearchSkill) {
      return null;
    }
    const filteredCurricula = curricula.filter((c) => c.code !== activeCurriculum);
    const fallbackCode = pickSupportedCurriculum(
      matchedSearchSkill,
      filteredCurricula,
      undefined,
      hotsWheelSkillCodes
    );
    if (!fallbackCode) return null;
    const fallbackCur = curricula.find((c) => c.code === fallbackCode);
    return {
      curriculum: fallbackCode,
      curriculumName: fallbackCur?.name ?? fallbackCode,
      grade: matchedSearchSkill.grade,
      skill: matchedSearchSkill.code,
      skillName: matchedSearchSkill.name,
    };
  }, [
    targetMissingAfterLoad,
    focusedSkillCode,
    curricula,
    matchedSearchSkill,
    activeCurriculum,
    hotsWheelSkillCodes,
  ]);
  const activeCurriculumName =
    curricula?.find((c) => c.code === activeCurriculum)?.name ?? activeCurriculum;

  useEffect(() => {
    if (!targetKey || !focusedSkillCode) {
      focusedTargetKeyRef.current = null;
      return;
    }
    if (focusedTargetKeyRef.current === targetKey) return;
    if (!targetRowVisible || activeSession) return;
    const rowEl = rowRefs.current.get(focusedSkillCode);
    if (!rowEl) return;
    focusedTargetKeyRef.current = targetKey;
    rowEl.focus({ preventScroll: true });
    rowEl.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [targetKey, focusedSkillCode, targetRowVisible, activeSession]);

  const startMutation = useMutation({
    mutationFn: (vars: { skillCode: string; difficulty?: DifficultyFilter; heuristicCode?: string }) => {
      const difficulty =
        vars.difficulty && vars.difficulty !== "all" ? vars.difficulty : undefined;
      return apiClient.startPracticeSession(
        vars.skillCode,
        locale,
        difficulty,
        activeCurriculum,
        !isMasteryCheck,
        ...(vars.heuristicCode ? [vars.heuristicCode] : [])
      );
    },
    onSuccess: (sess) => {
      if (!mountedRef.current) return;
      setStartError(null);
      setActiveStartIdx(0);
      setReviewSessionId(null);
      setActiveSession(sess);
    },
    onError: () => {
      if (!mountedRef.current) return;
      setStartError(t("training:startError"));
    },
    onSettled: () => {
      if (mountedRef.current) {
        startingSkillRef.current = false;
      }
    },
  });

  function startPracticeSkill(skillCode: string, difficulty?: DifficultyFilter) {
    if (startingSkillRef.current || startMutation.isPending) return;
    startingSkillRef.current = true;
    setStartError(null);
    startMutation.mutate({ skillCode, difficulty });
  }

  useEffect(() => {
    if (!isMasteryCheck || autoStartHandledRef.current) return;
    if (isResolvingContext || !showSkillCatalog || !focusedSkillCode) return;
    if (activeSession || reviewSessionId || startMutation.isPending || startingSkillRef.current) {
      return;
    }
    autoStartHandledRef.current = true;
    startingSkillRef.current = true;
    setStartError(null);
    startMutation.mutate({ skillCode: focusedSkillCode, difficulty: "all" });
  }, [
    isMasteryCheck,
    isResolvingContext,
    showSkillCatalog,
    focusedSkillCode,
    activeSession,
    reviewSessionId,
    startMutation,
    difficulty,
  ]);

  function setRowRef(code: string) {
    return (el: HTMLDivElement | null) => {
      if (el) rowRefs.current.set(code, el);
      else rowRefs.current.delete(code);
    };
  }

  function handleSelectCurriculum(curCode: string) {
    saveCurriculumPreference(user?.id, curCode);
    void navigate({
      to: "/$locale/training",
      params: { locale },
      search: buildTrainingSearch({
        curriculum: curCode,
        grade,
        difficulty,
      }),
      replace: true,
    });
  }

  function handleSelectGrade(nextGrade: number) {
    void navigate({
      to: "/$locale/training",
      params: { locale },
      search: buildTrainingSearch({
        curriculum: activeCurriculum,
        grade: nextGrade,
        difficulty,
      }),
      replace: true,
    });
  }

  function handleSelectDifficulty(nextDiff: DifficultyFilter) {
    setLocalDifficulty(nextDiff);
    saveDifficultyPreference(nextDiff);
    setSelectedTopic("ALL");
    void navigate({
      to: "/$locale/training",
      params: { locale },
      search: buildTrainingSearch({
        curriculum: activeCurriculum,
        grade,
        difficulty: nextDiff,
      }),
      replace: true,
    });
  }

  if (reviewSessionId) {
    return (
      <PracticeReviewView
        locale={locale}
        sessionId={reviewSessionId}
        onBackToSkills={() => {
          setReviewSessionId(null);
          setActiveSession(null);
          setStartError(null);
          void resumeQuery.refetch();
        }}
        onResumeQuestion={
          activeSession && activeSession.sessionId === reviewSessionId
            ? (idx) => {
                setActiveStartIdx(idx);
                setReviewSessionId(null);
              }
            : undefined
        }
      />
    );
  }

  if (activeSession) {
    return (
      <ActivePracticeSession
        key={`${activeSession.sessionId}-${activeStartIdx}`}
        locale={locale}
        initialSession={activeSession}
        initialQuestionIndex={activeStartIdx}
        isMasteryCheck={isMasteryCheck}
        guidedLessonCode={lessonBySkill.get(activeSession.skillCode)}
        onBookmarksChange={(indexes) =>
          setActiveSession((prev) =>
            prev ? { ...prev, bookmarkedIndexes: indexes } : prev
          )
        }
        onSessionUpdate={(totals) =>
          setActiveSession((prev) =>
            prev && prev.sessionId === totals.sessionId
              ? {
                  ...prev,
                  answered: totals.answered,
                  correct: totals.correct,
                  starsEarned: totals.starsEarned,
                  answeredIndexes: Array.from(
                    new Set([...(prev.answeredIndexes ?? []), ...totals.answeredIndexes])
                  ),
                }
              : prev
          )
        }
        onReview={(sessId) => setReviewSessionId(sessId)}
        onExit={() => {
          setActiveSession(null);
          setActiveStartIdx(0);
          setReviewSessionId(null);
          setStartError(null);
          void resumeQuery.refetch();
        }}
      />
    );
  }

  const emptyDifficultyNotice = (
    <div
      role="status"
      className="space-y-3 rounded-2xl border border-indigo-400/20 bg-[#1E2A55]/40 p-6 text-center text-sm text-slate-300"
    >
      <p>{t("training:emptyDifficulty", { level: t(`training:difficulty.${difficulty}`) })}</p>
      <GalaxyButton className="min-h-12" variant="secondary" onClick={() => handleSelectDifficulty("all")}>
        {t("training:showAllLevels")}
      </GalaxyButton>
    </div>
  );

  return (
    <div className="space-y-6">
      {resumeQuery.data && !resumeQuery.isFetching && !resumeQuery.isError && !isMasteryCheck ? (
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-bold text-white">{t("training:continuePractice", {
            skill: resumeQuery.data.skillName,
            step: Math.max(0, resumeQuery.data.questions.findIndex((_, index) => !resumeQuery.data.answeredIndexes?.includes(index + 1))) + 1,
          })}</p>
          <GalaxyButton className="min-h-11" disabled={startMutation.isPending} onClick={() => {
            const session = resumeQuery.data;
            if (!session || startingSkillRef.current || startMutation.isPending) return;
            const next = session.questions.findIndex((_, index) => !session.answeredIndexes?.includes(index + 1));
            setActiveStartIdx(Math.max(0, next));
            setActiveSession(session);
          }}>{t("training:continueAction")}</GalaxyButton>
        </GalaxyCard>
      ) : null}
      <GalaxyCard className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-white">🌌 {t("training:title")}</h1>
            <p className="text-sm text-slate-300">{t("training:subtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#0B1026] p-1">
            <button
              type="button"
              onClick={() => selectPracticeTab("SKILLS")}
              className={`min-h-11 rounded-lg px-3.5 text-xs font-bold cursor-pointer ${
                practiceTab === "SKILLS"
                  ? "bg-[#6366F1] text-white"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              {t("training:modeSkills")}
            </button>
            <button
              type="button"
              onClick={() => selectPracticeTab("SPEED_DRILL")}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold cursor-pointer ${
                practiceTab === "SPEED_DRILL"
                  ? "bg-[#22D3EE] text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <Timer className="h-4 w-4" aria-hidden="true" />
              <span>{t("training:modeSpeedDrill")}</span>
            </button>
            <button
              type="button"
              aria-pressed={practiceTab === "MISTAKES"}
              onClick={() => selectPracticeTab("MISTAKES")}
              className="min-h-11 rounded-lg px-3.5 text-xs font-bold text-slate-200 aria-pressed:bg-cyan-300 aria-pressed:text-slate-950"
            >
              {t("training:mistakes.title")}
            </button>
          </div>
        </div>

        {/* Difficulty Tier Filter (Combined with curriculum & grade, persisted safely) */}
        <div className={practiceTab === "MISTAKES" ? "hidden" : "flex flex-wrap items-center gap-2"}>
          <span className="text-xs font-bold uppercase tracking-wider text-cyan-200">
            {t("training:difficulty.label")}:
          </span>
          {DIFFICULTY_FILTERS.map((tier) => (
            <button
              key={tier}
              type="button"
              aria-pressed={difficulty === tier}
              onClick={() => handleSelectDifficulty(tier)}
              className={`min-h-11 rounded-xl px-3 text-xs font-bold cursor-pointer ${
                difficulty === tier
                  ? "bg-[#22D3EE] text-slate-950"
                  : "border border-indigo-400/20 bg-[#1E2A55]/70 text-slate-200 hover:border-indigo-400/50"
              }`}
            >
              {t(`training:difficulty.${tier}`)}
            </button>
          ))}
        </div>

        {practiceTab === "SKILLS" ? (
          /* 6 Curriculum Track Selector */
          <div className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:pb-0 lg:grid-cols-3">
            {(curriculaQuery.data?.curricula ?? []).map((cur) => {
              const active =
                !isResolvingContext &&
                resolution.mode !== "recovery" &&
                activeCurriculum === cur.code;
              const activeInValidRecovery =
                !isResolvingContext &&
                resolution.mode === "recovery" &&
                resolution.reason !== "invalidCurriculum" &&
                resolution.reason !== "invalidGrade" &&
                activeCurriculum === cur.code;
              return (
                <button
                  key={cur.code}
                  type="button"
                  onClick={() => handleSelectCurriculum(cur.code)}
                  className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl border-2 px-3 py-2 text-left transition-all cursor-pointer sm:min-w-0 sm:whitespace-normal sm:rounded-2xl sm:p-4 ${
                    active || activeInValidRecovery
                      ? "border-[#22D3EE] bg-[#6366F1]/25 shadow-lg"
                      : "border-indigo-400/20 bg-[#1E2A55]/70 hover:border-indigo-400/50"
                  }`}
                >
                  <p className="text-sm font-extrabold text-white sm:text-base">{cur.name}</p>
                  <p className="mt-1 hidden text-xs text-slate-300 sm:block">{cur.description}</p>
                </button>
              );
            })}
          </div>
        ) : null}
      </GalaxyCard>

      {practiceTab === "MISTAKES" ? (
        <MistakeBank key={JSON.stringify([user?.id, locale])} locale={locale} />
      ) : practiceTab === "SPEED_DRILL" ? (
        <SpeedDrillView
          locale={locale}
          grade={grade}
          curriculum={activeCurriculum}
          difficulty={difficulty}
          onBackToSkills={() => selectPracticeTab("SKILLS")}
        />
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex min-h-11 w-full items-center justify-between rounded-xl border border-indigo-400/20 bg-[#131B3A]/80 px-3.5 sm:hidden">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-200">
                <Target className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <span>{t("training:weeklyGoal.title")}</span>
              </span>
              <button
                type="button"
                aria-expanded={showMobileGoal}
                onClick={() => setShowMobileGoal((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1 px-2 text-xs font-bold text-cyan-200 cursor-pointer"
              >
                <span>
                  {showMobileGoal
                    ? t("training:weeklyGoal.hideBtn")
                    : t("training:weeklyGoal.showBtn")}
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${showMobileGoal ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
            </div>
            <div className={showMobileGoal ? "block" : "hidden sm:block"}>
              <WeeklyGoalCard locale={locale} compact />
            </div>
          </div>
          <ReviewQueueCard
            locale={locale}
            onPractice={startPracticeSkill}
            practicePending={startMutation.isPending}
          />

      {isMasteryCheck && focusedSkillCode ? (
        <GalaxyCard className="space-y-2 border-cyan-400/35 bg-[#1A2550]/90">
          <div data-testid="mastery-check-banner" className="space-y-2">
            <h2 className="text-base font-extrabold text-white">
              {t("training:masteryCheck.title")}
            </h2>
            <p className="text-xs font-semibold text-cyan-100">
              {t("training:masteryCheck.description")}
            </p>
            {lessonBySkill.get(focusedSkillCode) ? (
              <Link
                to="/$locale/academy"
                params={{ locale }}
                search={buildAcademySearch({
                  grade,
                  curriculum: activeCurriculum,
                  lesson: lessonBySkill.get(focusedSkillCode),
                  skill: focusedSkillCode,
                })}
                className="inline-flex min-h-11 items-center rounded-lg border border-cyan-400/40 bg-[#0B1026]/80 px-3 text-xs font-bold text-cyan-200 hover:bg-cyan-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
              >
                {t("training:masteryCheck.backToGuided")}
              </Link>
            ) : null}
          </div>
        </GalaxyCard>
      ) : null}

      {startError ? (
        <GalaxyCard className="space-y-3">
          <p role="alert" className="text-sm font-bold text-red-300">
            {startError}
          </p>
          {isMasteryCheck && focusedSkillCode ? (
            <GalaxyButton
              variant="secondary"
              className="min-h-11"
              disabled={startMutation.isPending}
              onClick={() => startPracticeSkill(focusedSkillCode, "all")}
            >
              {t("common:common.retry")}
            </GalaxyButton>
          ) : null}
        </GalaxyCard>
      ) : null}

      {isCatalogError ? (
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("training:loadError")}
          </p>
          <GalaxyButton
            variant="secondary"
            className="min-h-11"
            onClick={() => {
              void curriculaQuery.refetch();
              if (needsAllSkills) void allSkillsQuery.refetch();
              if (needsHotsWheel) void hotsAllQuery.refetch();
              if (showSkillCatalog && activeCurriculum !== HOTS_CURRICULUM_CODE) {
                void skillsQuery.refetch();
              }
              if (showSkillCatalog && activeCurriculum === HOTS_CURRICULUM_CODE) {
                void hotsQuery.refetch();
              }
            }}
          >
            {t("common:common.retry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : isResolvingContext ? (
        <GalaxyCard className="text-center text-slate-300">
          {t("common:common.loading")}
        </GalaxyCard>
      ) : null}

      {!isCatalogError && !isResolvingContext && resolution.mode === "recovery" ? (
        <GalaxyCard className="space-y-3 border border-amber-400/40 bg-amber-500/10">
          <p role="alert" className="text-sm font-bold text-amber-100">
            {resolution.reason === "invalidCurriculum"
              ? t("training:recovery.invalidCurriculum", {
                  curriculum: resolution.requestedCurriculum ?? "",
                })
              : resolution.reason === "invalidGrade"
                ? t("training:recovery.invalidGrade", {
                    grade: resolution.requestedGrade ?? "",
                  })
                : resolution.reason === "missingSkill"
                  ? t("training:recovery.missingSkill", {
                      skill: resolution.requestedSkill ?? "",
                    })
                  : resolution.reason === "noSupportedCurriculum"
                    ? t("training:recovery.noSupportedCurriculum", {
                        skill: resolution.requestedSkill ?? "",
                      })
                    : resolution.reason === "gradeMismatch"
                      ? t("training:recovery.gradeMismatch", {
                          actualGrade:
                            resolution.actualGrade ?? resolution.recoveryTarget?.grade ?? "",
                          requestedGrade: resolution.requestedGrade ?? "",
                        })
                      : t("training:recovery.curriculumMismatch", {
                          curriculum:
                            resolution.requestedCurriculumName ??
                            resolution.requestedCurriculum ??
                            "",
                        })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {resolution.recoveryTarget ? (
              <GalaxyButton
                className="min-h-11"
                onClick={() => {
                  const target = resolution.recoveryTarget!;
                  void navigate({
                    to: "/$locale/training",
                    params: { locale },
                    search: buildTrainingSearch({
                      curriculum: target.curriculum,
                      grade: target.grade,
                      skill: target.skill,
                    }),
                    replace: true,
                  });
                }}
              >
                {resolution.reason === "gradeMismatch"
                  ? t("training:recovery.openActualSkill", {
                      skill: resolution.recoveryTarget.skillName,
                      grade: resolution.recoveryTarget.grade,
                    })
                  : t("training:recovery.openActualSkillInCurriculum", {
                      skill: resolution.recoveryTarget.skillName,
                      grade: resolution.recoveryTarget.grade,
                      curriculum: resolution.recoveryTarget.curriculumName,
                    })}
              </GalaxyButton>
            ) : null}
            <GalaxyButton
              variant="secondary"
              className="min-h-11"
              onClick={() => {
                void navigate({
                  to: "/$locale/training",
                  params: { locale },
                  search: {},
                  replace: true,
                });
              }}
            >
              {t("training:recovery.browseDefault")}
            </GalaxyButton>
          </div>
        </GalaxyCard>
      ) : targetMissingAfterLoad ? (
        <GalaxyCard className="space-y-3 border border-amber-400/40 bg-amber-500/10">
          <p role="alert" className="text-sm font-bold text-amber-100">
            {t("training:recovery.missingSkillInTrack", {
              skill: matchedSearchSkill?.name ?? focusedSkillCode ?? "",
              curriculum: activeCurriculumName,
            })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {missingInTrackRecoveryTarget ? (
              <GalaxyButton
                className="min-h-11"
                onClick={() => {
                  const target = missingInTrackRecoveryTarget;
                  void navigate({
                    to: "/$locale/training",
                    params: { locale },
                    search: buildTrainingSearch({
                      curriculum: target.curriculum,
                      grade: target.grade,
                      skill: target.skill,
                    }),
                    replace: true,
                  });
                }}
              >
                {t("training:recovery.openActualSkillInCurriculum", {
                  skill: missingInTrackRecoveryTarget.skillName,
                  grade: missingInTrackRecoveryTarget.grade,
                  curriculum: missingInTrackRecoveryTarget.curriculumName,
                })}
              </GalaxyButton>
            ) : null}
            <GalaxyButton
              variant="secondary"
              className="min-h-11"
              onClick={() => {
                void navigate({
                  to: "/$locale/training",
                  params: { locale },
                  search: {},
                  replace: true,
                });
              }}
            >
              {t("training:recovery.browseDefault")}
            </GalaxyButton>
          </div>
        </GalaxyCard>
      ) : null}

      {/* HOTS 4-Quadrant Constellation Wheel OR Standard Grade Skill List */}
      {!showSkillCatalog || isCatalogError ? null : activeCurriculum === HOTS_CURRICULUM_CODE ? (
        <GalaxyCard className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-white">✨ {t("training:hotsTitle")}</h2>
              <p className="text-xs text-slate-300">{t("training:hotsSubtitle")}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["ALL", "6-9", "8-11", "10-13"] as const).map((band) => (
                <button
                  key={band}
                  type="button"
                  onClick={() => setAgeBand(band)}
                  className={`min-h-11 rounded-xl px-3 text-xs font-bold cursor-pointer ${
                    ageBand === band
                      ? "bg-[#6366F1] text-white"
                      : "bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
                  }`}
                >
                  {band === "ALL" ? t("training:ageBandAll") : t("training:ageBand", { band })}
                </button>
              ))}
            </div>
          </div>

          {hotsQuery.isPending ? (
            <p className="py-6 text-center text-sm text-slate-300">{t("common:common.loading")}</p>
          ) : (
            /* Interactive 4-Quadrant SVG Wheel + Strategy Grid */
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-center">
              <div className="lg:col-span-5 flex justify-center">
                <svg viewBox="0 0 260 260" className="w-64 h-64" role="img" aria-label={t("hotsWheelAria")}>
                  <path d="M130,130 L130,12 A118,118 0 0,1 248,130 Z" fill={QUADRANT_COLORS[0]} opacity="0.85" />
                  <path d="M130,130 L248,130 A118,118 0 0,1 130,248 Z" fill={QUADRANT_COLORS[1]} opacity="0.85" />
                  <path d="M130,130 L130,248 A118,118 0 0,1 12,130 Z" fill={QUADRANT_COLORS[2]} opacity="0.85" />
                  <path d="M130,130 L12,130 A118,118 0 0,1 130,12 Z" fill={QUADRANT_COLORS[3]} opacity="0.85" />
                  <circle cx="130" cy="130" r="42" fill="#0B1026" stroke="#FBBF24" strokeWidth="3" />
                  <text x="130" y="135" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="800">
                    HOTS
                  </text>
                </svg>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {difficulty !== "all" &&
                hotsQuery.data &&
                hotsQuery.data.quadrants.every((q) => q.heuristics.every((h) => h.skills.length === 0)) ? (
                  <div className="sm:col-span-2">{emptyDifficultyNotice}</div>
                ) : null}
                {(hotsQuery.data?.quadrants ?? []).map((q, idx) => (
                  <div
                    key={q.code}
                    className="rounded-2xl border border-indigo-400/20 bg-[#1E2A55]/75 p-4 space-y-2.5"
                  >
                    <p
                      className="text-xs font-extrabold uppercase tracking-wider"
                      style={{ color: QUADRANT_COLORS[idx % QUADRANT_COLORS.length] }}
                    >
                      {q.name}
                    </p>
                    {q.heuristics.map((h) => (
                      <div
                        key={h.code}
                        className="space-y-2 rounded-xl bg-[#0B1026]/60 px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">{h.name}</span>
                          <span className="rounded-full bg-indigo-500/25 px-2 py-0.5 text-[11px] font-bold text-cyan-200 planetlogi-tabular">
                            {h.skillCount}
                          </span>
                        </div>
                        {h.skills.length > 0 ? (
                          <div className="space-y-1.5">
                            {h.skills.map((sk) => {
                              const isFocused = focusedSkillCode === sk.code;
                              const lessonCode = lessonBySkill.get(sk.code);
                              return (
                                <div
                                  key={sk.code}
                                  ref={setRowRef(sk.code)}
                                  tabIndex={isFocused ? -1 : undefined}
                                  data-skill-row={sk.code}
                                  data-focused-skill={isFocused ? "true" : undefined}
                                  className={`space-y-2 rounded-lg bg-[#131B3A]/80 px-2.5 py-2 outline-none ${
                                    isFocused
                                      ? "ring-2 ring-[#22D3EE] ring-offset-2 ring-offset-[#0B1026]"
                                      : ""
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-100">{sk.name}</span>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {lessonCode ? (
                                        <Link
                                          to="/$locale/academy"
                                          params={{ locale }}
                                          search={buildAcademySearch({
                                            grade: sk.grade,
                                            curriculum: activeCurriculum,
                                            lesson: lessonCode,
                                            skill: sk.code,
                                          })}
                                          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-cyan-400/40 bg-[#0B1026]/80 px-2.5 font-bold text-cyan-200 hover:bg-cyan-500/15"
                                        >
                                          <PlayCircle className="h-4 w-4" aria-hidden="true" />
                                          <span>{t("training:tutorialBtn")}</span>
                                        </Link>
                                      ) : null}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (startingSkillRef.current || startMutation.isPending) return;
                                          startingSkillRef.current = true;
                                          setStartError(null);
                                          startMutation.mutate({ skillCode: sk.code, difficulty, heuristicCode: h.code });
                                        }}
                                        disabled={startMutation.isPending}
                                        className="min-h-11 shrink-0 rounded-lg bg-[#6366F1] px-3 py-1 font-bold text-white hover:bg-[#5558E6] cursor-pointer disabled:opacity-60"
                                      >
                                        {t("training:practiceBtn")}
                                      </button>
                                    </div>
                                  </div>
                                  {isFocused ? (
                                    <p role="status" className="text-[11px] font-semibold text-cyan-200">
                                      {t("training:focusedSkillNotice")}
                                    </p>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </GalaxyCard>
      ) : (
        <GalaxyCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Grade 1-6 Switcher */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => handleSelectGrade(g)}
                  className={`min-h-11 rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                    grade === g
                      ? "bg-[#6366F1] text-white"
                      : "bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
                  }`}
                >
                  {t("training:gradeSelector", { grade: g })}
                </button>
              ))}
              <span className="ml-1 rounded-full bg-indigo-500/20 px-3 py-1 text-xs font-bold text-cyan-200 planetlogi-tabular">
                {t("training:totalSkills", { count: totalSkillsCount })}
              </span>
            </div>

            {/* High Score Mode vs Proficiency % Mode Toggle */}
            <div className="flex rounded-xl bg-[#0B1026] p-1">
              {(["PROFICIENCY", "HIGH_SCORE"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`min-h-11 rounded-lg px-3 text-xs font-bold cursor-pointer ${
                    viewMode === m ? "bg-[#22D3EE] text-slate-950" : "text-slate-300"
                  }`}
                >
                  {m === "PROFICIENCY" ? t("training:modeProficiency") : t("training:modeHighScore")}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Topic Sidebar (horizontal scroll on mobile, vertical rail on desktop) */}
            <aside className="lg:col-span-4">
              <div className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-x-visible lg:pb-0">
                <button
                  type="button"
                  onClick={() => setSelectedTopic("ALL")}
                  className={`min-h-11 shrink-0 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition-colors cursor-pointer ${
                    selectedTopic === "ALL"
                      ? "border-[#22D3EE] bg-[#6366F1]/30 text-white"
                      : "border-indigo-400/20 bg-[#1E2A55]/60 text-slate-200 hover:bg-[#2A3A73]"
                  }`}
                >
                  <span>{t("training:allTopics")}</span>
                  <span className="ml-2 text-cyan-300 planetlogi-tabular">({totalSkillsCount})</span>
                </button>
                {topicGroups.map((group) => {
                  const active = selectedTopic === group.code;
                  return (
                    <button
                      key={group.code}
                      type="button"
                      onClick={() => setSelectedTopic(group.code)}
                      className={`min-h-11 shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? "border-[#22D3EE] bg-[#6366F1]/30 text-white"
                          : "border-indigo-400/20 bg-[#1E2A55]/60 text-slate-200 hover:bg-[#2A3A73]"
                      }`}
                    >
                      <p className="text-xs font-extrabold">{group.name}</p>
                      <p className="mt-0.5 text-[11px] font-semibold text-cyan-200 planetlogi-tabular">
                        {viewMode === "PROFICIENCY"
                          ? t("training:topicMastery", { mastered: group.mastered, total: group.skills.length })
                          : t("training:topicStars", { earned: group.starsEarned, total: group.skills.length * 3 })}
                      </p>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Numbered Skill Rows Grouped by Topic */}
            <div className="space-y-4 lg:col-span-8">
              {skillsQuery.isPending ? (
                <p className="rounded-2xl border border-indigo-400/20 bg-[#1E2A55]/40 p-6 text-center text-sm text-slate-300">
                  {t("common:common.loading")}
                </p>
              ) : visibleGroups.length === 0 && difficulty !== "all" ? (
                emptyDifficultyNotice
              ) : visibleGroups.length === 0 ? (
                <p className="rounded-2xl border border-indigo-400/20 bg-[#1E2A55]/40 p-6 text-center text-sm text-slate-300">
                  {t("training:emptySkills")}
                </p>
              ) : (
                visibleGroups.map((group) => (
                  <div key={group.code} className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-400/20 pb-1.5">
                      <h3 className="text-sm font-extrabold uppercase tracking-wide text-cyan-300">
                        {group.name}
                      </h3>
                      <span className="text-xs font-semibold text-slate-300 planetlogi-tabular">
                        {viewMode === "PROFICIENCY"
                          ? t("training:topicMastery", { mastered: group.mastered, total: group.skills.length })
                          : t("training:topicStars", { earned: group.starsEarned, total: group.skills.length * 3 })}
                      </span>
                    </div>

                    {group.skills.map((sk, idx) => {
                      const isFocused = focusedSkillCode === sk.code;
                      const lessonCode = lessonBySkill.get(sk.code);
                      const remainingToMastery = Math.max(0, 10 - sk.attemptsCount);
                      return (
                        <div
                          key={sk.code}
                          ref={setRowRef(sk.code)}
                          tabIndex={isFocused ? -1 : undefined}
                          data-skill-row={sk.code}
                          data-focused-skill={isFocused ? "true" : undefined}
                          className={`space-y-2 rounded-2xl border p-4 outline-none ${
                            isFocused
                              ? "border-[#22D3EE] bg-[#6366F1]/20 ring-2 ring-[#22D3EE] ring-offset-2 ring-offset-[#0B1026]"
                              : "border-indigo-400/20 bg-[#1E2A55]/70"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B1026] text-xs font-extrabold text-cyan-300 planetlogi-tabular">
                                {idx + 1}
                              </span>
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h4 className="text-base font-bold text-white">{sk.name}</h4>
                                  <DifficultyMeter
                                    level={Math.min(5, Math.max(1, sk.difficulty)) as 1 | 2 | 3 | 4 | 5}
                                    label={t("common:a11y.difficulty", {
                                      level: Math.min(5, Math.max(1, sk.difficulty)),
                                    })}
                                  />
                                </div>
                                {viewMode === "PROFICIENCY" ? (
                                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                                    <span className="font-semibold text-cyan-200">
                                      {t("training:masteryLabel")}:
                                    </span>
                                    <ProficiencyPill
                                      tier={sk.proficiencyTier}
                                      label={t(`common:proficiency.${sk.proficiencyTier.toLowerCase()}`)}
                                      pct={sk.proficiencyPct}
                                      attemptedCount={sk.attemptsCount}
                                      countLabel={t("training:questionsOfTarget", {
                                        count: sk.attemptsCount,
                                        target: 10,
                                      })}
                                    />
                                    {sk.nationalAvgPct != null ? (
                                      <>
                                        <span>{t("training:nationalAvg", { pct: sk.nationalAvgPct })}</span>
                                        <span aria-hidden="true">•</span>
                                      </>
                                    ) : null}
                                    {sk.attemptsCount === 0 ? (
                                      <>
                                        <span
                                          data-testid="training-mastery-unassessed"
                                          className="font-semibold text-slate-200"
                                        >
                                          {t("training:unassessed")}
                                        </span>
                                        {remainingToMastery > 0 ? (
                                          <>
                                            <span aria-hidden="true">•</span>
                                            <span className="font-semibold text-amber-200">
                                              {t("training:masteryRemaining", {
                                                count: remainingToMastery,
                                              })}
                                            </span>
                                          </>
                                        ) : null}
                                      </>
                                    ) : (
                                      <>
                                        <span>
                                          {t("training:yourProficiency", {
                                            pct: sk.proficiencyPct,
                                            correct: sk.correctCount,
                                            attempts: sk.attemptsCount,
                                          })}
                                        </span>
                                        {sk.proficiencyTier === "INCOMPLETE" && remainingToMastery > 0 ? (
                                          <>
                                            <span aria-hidden="true">•</span>
                                            <span className="font-semibold text-amber-200">
                                              {t("training:masteryRemaining", {
                                                count: remainingToMastery,
                                              })}
                                            </span>
                                          </>
                                        ) : null}
                                      </>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-3 text-xs text-slate-300">
                                    <StarRating
                                      stars={sk.bestStars as 0 | 1 | 2 | 3}
                                      label={t("common:a11y.stars", { stars: sk.bestStars })}
                                    />
                                    <span className="planetlogi-tabular">{sk.bestSessionScore} / 10</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {lessonCode ? (
                                <Link
                                  to="/$locale/academy"
                                  params={{ locale }}
                                  search={buildAcademySearch({
                                    grade: sk.grade,
                                    curriculum: activeCurriculum,
                                    lesson: lessonCode,
                                    skill: sk.code,
                                  })}
                                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-[#0B1026]/80 px-3.5 text-sm font-bold text-cyan-200 hover:bg-cyan-500/15"
                                >
                                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                                  <span>{t("training:tutorialBtn")}</span>
                                </Link>
                              ) : null}
                              <GalaxyButton
                                onClick={() => {
                                  if (startingSkillRef.current || startMutation.isPending) return;
                                  startingSkillRef.current = true;
                                  setStartError(null);
                                  startMutation.mutate({ skillCode: sk.code, difficulty });
                                }}
                                disabled={startMutation.isPending}
                                className="min-h-11"
                              >
                                {t("training:practiceBtn")} →
                              </GalaxyButton>
                            </div>
                          </div>
                          {isFocused ? (
                            <p role="status" className="text-xs font-semibold text-cyan-200">
                              {t("training:focusedSkillNotice")}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </GalaxyCard>
      )}
        </>
      )}
    </div>
  );
}

export function TrainingPage({ locale }: { locale: Locale }) {
  const userId = useAuthStore((s) => s.user?.id);
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseTrainingSearch(rawSearch);
  const routeContextKey = `${userId ?? "guest"}|${locale}|${search.curriculum ?? ""}|${search.grade !== undefined ? String(search.grade) : ""}|${search.skill ?? ""}|${search.mode ?? ""}`;
  return <TrainingPageContent key={routeContextKey} locale={locale} search={search} />;
}
