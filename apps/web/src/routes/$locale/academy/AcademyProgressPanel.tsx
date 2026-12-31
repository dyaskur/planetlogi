import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CheckCircle2, PlayCircle, ScrollText, Sparkles } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AcademyTopicsResponse, SkillView } from "@planetlogi/api-client";
import { galaxyButtonClass } from "@planetlogi/ui";
import {
  buildResumeSearch,
  buildLessonRowSearch,
  firstLessonOf,
  firstUnstartedLessonOf,
  resolveAcademyHubState,
} from "./academyProgress";
import { buildAcademySearch, buildTrainingSearch } from "../training/practiceContext";

export interface AcademyProgressPanelProps {
  locale: Locale;
  grade: number;
  curriculum?: string | null;
  data?: AcademyTopicsResponse;
  isLoading?: boolean;
  isError?: boolean;
  variant?: "hub" | "dashboard";
  skillLimit?: number;
  trainingSkills?: SkillView[];
  trainingSkillsLoading?: boolean;
  trainingSkillsError?: boolean;
}

function findTrainingSkill(
  trainingSkills: readonly SkillView[] | undefined,
  skillCode: string
): SkillView | undefined {
  return trainingSkills?.find((skill) => skill.code === skillCode);
}

function TrainingMasteryValue({
  skill,
  loading,
  trainingSkillsError,
}: {
  skill?: SkillView;
  loading?: boolean;
  trainingSkillsError?: boolean;
}) {
  const { t } = useTranslation(["academy", "common"]);
  if (!skill && loading) {
    return (
      <span data-testid="training-mastery-loading" className="text-slate-300">
        {t("academy:masteryCheck.loading")}
      </span>
    );
  }
  if (trainingSkillsError) {
    return (
      <span data-testid="training-mastery-unavailable" className="text-slate-300">
        {t("academy:skillProgress.trainingMasteryUnavailable")}
      </span>
    );
  }
  if (!skill || skill.attemptsCount === 0) {
    return (
      <span data-testid="training-mastery-unassessed" className="text-slate-300">
        {t("academy:skillProgress.trainingMasteryUnassessed")}
      </span>
    );
  }
  return (
    <span data-testid="training-mastery-value" className="text-cyan-100">
      {t("academy:skillProgress.trainingMasteryValue", {
        tier: t(`common:proficiency.${skill.proficiencyTier.toLowerCase()}`),
        pct: skill.proficiencyPct,
        correct: skill.correctCount,
        attempts: skill.attemptsCount,
      })}
    </span>
  );
}

export function AcademyProgressPanel({
  locale,
  grade,
  curriculum,
  data,
  isLoading = false,
  isError = false,
  variant = "hub",
  skillLimit,
  trainingSkills,
  trainingSkillsLoading = false,
  trainingSkillsError = false,
}: AcademyProgressPanelProps) {
  const { t } = useTranslation(["academy", "common"]);
  const state = resolveAcademyHubState(isError ? null : data);

  if (isLoading && !data) {
    return (
      <p role="status" className="text-sm font-semibold text-slate-300">
        {t("academy:resume.loading")}
      </p>
    );
  }

  if (state.kind === "unavailable") {
    return (
      <div
        data-testid="academy-progress-unavailable"
        className="space-y-2"
        role="status"
      >
        <h2 className="text-base font-extrabold text-white">
          {t("academy:resume.unavailableTitle")}
        </h2>
        <p className="text-sm text-slate-300">
          {t("academy:resume.unavailableDescription")}
        </p>
        <Link
          to="/$locale/academy"
          params={{ locale }}
          search={buildAcademySearch({ grade, curriculum: curriculum ?? undefined })}
          className={galaxyButtonClass("secondary", "md")}
        >
          {t("academy:resume.browseLessonsAction")}
        </Link>
      </div>
    );
  }

  const progress = state.progress;

  if (state.kind === "firstVisit") {
    const first = firstLessonOf(data?.topics);
    const search = first
      ? buildLessonRowSearch(first.lesson, first.grade, curriculum)
      : buildAcademySearch({ grade, curriculum: curriculum ?? undefined });
    return (
      <div data-testid="academy-progress-first-visit" className="space-y-3">
        <div className="space-y-1.5">
          <h2 className="text-base font-extrabold text-white">
            {t("academy:resume.firstVisitTitle")}
          </h2>
          <p className="text-sm text-slate-300">
            {t("academy:resume.firstVisitDescription")}
          </p>
        </div>
        <p className="text-xs font-semibold text-slate-300">
          {t("academy:resume.notStarted")}
        </p>
        <Link
          to="/$locale/academy"
          params={{ locale }}
          search={search}
          className={galaxyButtonClass("primary", "md")}
        >
          <PlayCircle className="h-4 w-4" aria-hidden="true" />
          {first
            ? t("academy:resume.firstVisitAction")
            : t("academy:resume.browseLessonsAction")}
        </Link>
      </div>
    );
  }

  if (state.kind === "completed") {
    const fresh = firstUnstartedLessonOf(data?.topics);
    const search = fresh
      ? buildLessonRowSearch(fresh.lesson, fresh.grade, curriculum)
      : buildAcademySearch({ grade, curriculum: curriculum ?? undefined });
    return (
      <div data-testid="academy-progress-completed" className="space-y-3">
        <div className="space-y-1.5">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            {t("academy:resume.completedTitle")}
          </h2>
          <p className="text-sm text-slate-300">
            {t("academy:resume.completedDescription")}
          </p>
        </div>
        <ProgressMetrics
          progress={progress}
          skills={data?.skillProgress}
          trainingSkills={trainingSkills}
          trainingSkillsLoading={trainingSkillsLoading}
          trainingSkillsError={trainingSkillsError}
        />
        <Link
          to="/$locale/academy"
          params={{ locale }}
          search={search}
          className={galaxyButtonClass("secondary", "md")}
        >
          {fresh
            ? t("academy:resume.completedAction")
            : t("academy:resume.browseLessonsAction")}
        </Link>
      </div>
    );
  }

  const resume = state.resume;
  const nextStepLabel =
    resume.nextStep === "SELF_CHECK"
      ? t("academy:resume.continueSelfCheck")
      : t("academy:resume.continueQuestion", {
          index: String(resume.nextQuestionIndex ?? 1),
        });

  return (
    <div data-testid="academy-progress-resume" className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-wide text-cyan-300">
          {t("academy:resume.title")}
        </p>
        <h2 className="text-base font-extrabold text-white">{resume.title}</h2>
        <p className="text-sm font-semibold text-slate-200">{nextStepLabel}</p>
        <p data-testid="academy-resume-lesson" className="text-xs font-semibold text-slate-300">
          {t("common:common.grade", { grade: resume.grade })} •{" "}
          {resume.completionPct > 0
            ? t("academy:resume.lessonProgress", { pct: resume.completionPct })
            : t("academy:resume.inProgress")}
        </p>
      </div>
      {/* The totals are those of the chosen grade, so they would not fit a lesson of another grade. */}
      {progress.hasEvidence && resume.grade === grade ? (
        <ProgressMetrics
          progress={progress}
          skills={data?.skillProgress}
          trainingSkills={trainingSkills}
          trainingSkillsLoading={trainingSkillsLoading}
          trainingSkillsError={trainingSkillsError}
        />
      ) : null}
      <Link
        to="/$locale/academy"
        params={{ locale }}
        search={buildResumeSearch(resume)}
        className={galaxyButtonClass("primary", "md")}
      >
        <PlayCircle className="h-4 w-4" aria-hidden="true" />
        {t("academy:resume.continueLesson")}
      </Link>
      {variant === "dashboard" ? (
        <SkillProgressList
          locale={locale}
          curriculum={curriculum}
          skills={data?.skillProgress}
          trainingSkills={trainingSkills}
          trainingSkillsLoading={trainingSkillsLoading}
          trainingSkillsError={trainingSkillsError}
          limit={skillLimit ?? 3}
          showTitle={false}
        />
      ) : null}
    </div>
  );
}

function ProgressMetrics({
  progress,
  skills,
  trainingSkills,
  trainingSkillsLoading = false,
  trainingSkillsError = false,
}: {
  progress: {
    lessonsTotal: number;
    lessonsStarted: number;
    lessonsCompleted: number;
    scrollsEarned: number;
    scrollsTotal: number;
    completionPct: number | null;
    hasEvidence: boolean;
  };
  skills?: AcademyTopicsResponse["skillProgress"];
  trainingSkills?: SkillView[];
  trainingSkillsLoading?: boolean;
  trainingSkillsError?: boolean;
}) {
  const { t } = useTranslation(["academy"]);
  if (!progress.hasEvidence) {
    return (
      <p className="text-xs font-semibold text-slate-300">
        {t("academy:resume.notStarted")}
      </p>
    );
  }
  const visibleSkills = Array.isArray(skills) ? skills : [];
  const assessedSkills = visibleSkills.filter((skill) => {
    const training = findTrainingSkill(trainingSkills, skill.skillCode);
    return Boolean(training && training.attemptsCount > 0);
  });
  const masteredSkills = assessedSkills.filter((skill) => {
    const training = findTrainingSkill(trainingSkills, skill.skillCode);
    return training?.proficiencyTier === "MASTERY";
  });
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-bold text-cyan-100">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {t("academy:skillProgress.lessonsLabel", {
            completed: progress.lessonsCompleted,
            total: progress.lessonsTotal,
          })}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-200">
          <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
          {t("academy:skillProgress.scrollsLabel", {
            earned: progress.scrollsEarned,
            total: progress.scrollsTotal,
          })}
        </span>
        {progress.completionPct !== null && progress.completionPct > 0 ? (
          <span
            data-testid="academy-completion-summary"
            className="text-xs font-semibold text-slate-300"
          >
            {t("academy:skillProgress.completionPct", {
              pct: progress.completionPct,
            })}
          </span>
        ) : (
          <span className="text-xs font-semibold text-slate-300">
            {t("academy:resume.inProgress")}
          </span>
        )}
        {visibleSkills.length > 0 ? (
          <span
            data-testid="training-mastery-summary"
            className="text-xs font-semibold text-cyan-100"
          >
            {trainingSkillsError
              ? t("academy:resume.trainingMasteryUnavailable")
              : trainingSkillsLoading
                ? t("academy:masteryCheck.loading")
                : assessedSkills.length === 0
                  ? t("academy:resume.trainingMasteryUnassessed")
                  : t("academy:resume.trainingMasterySummary", {
                      mastered: masteredSkills.length,
                      total: visibleSkills.length,
                    })}
          </span>
        ) : null}
      </div>
      <p className="text-[11px] text-slate-400">{t("academy:resume.separateNote")}</p>
    </div>
  );
}

export function SkillProgressList({
  locale,
  curriculum,
  skills,
  trainingSkills,
  trainingSkillsLoading = false,
  trainingSkillsError = false,
  limit,
  expanded = false,
  onToggle,
  showTitle = true,
}: {
  locale: Locale;
  curriculum?: string | null;
  skills: AcademyTopicsResponse["skillProgress"];
  trainingSkills?: SkillView[];
  trainingSkillsLoading?: boolean;
  trainingSkillsError?: boolean;
  limit?: number;
  expanded?: boolean;
  /** With it, a button opens the full list in place. Without it, a link leads to the Academy. */
  onToggle?: () => void;
  showTitle?: boolean;
}) {
  const { t } = useTranslation(["academy", "common"]);
  if (!Array.isArray(skills)) return null;
  // Skills the child has worked on come first in the short list.
  const worked = (skill: (typeof skills)[number]) =>
    skill.hasEvidence || (findTrainingSkill(trainingSkills, skill.skillCode)?.attemptsCount ?? 0) > 0;
  const visible =
    limit && limit > 0 && !expanded
      ? [...skills.filter(worked), ...skills.filter((skill) => !worked(skill))].slice(0, limit)
      : skills;

  return (
    <div data-testid="academy-skill-progress" className="space-y-2.5">
      {showTitle ? (
        <div className="space-y-1">
          <h2 className="text-base font-extrabold text-white">
            {t("academy:skillProgress.title")}
          </h2>
          <p className="text-xs text-slate-300">{t("academy:skillProgress.subtitle")}</p>
        </div>
      ) : null}
      {visible.length === 0 ? (
        <p className="text-xs font-semibold text-slate-300">
          {t("academy:skillProgress.empty")}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {visible.map((skill) => {
            const trainingSkill = findTrainingSkill(trainingSkills, skill.skillCode);
            return (
              <li
                key={skill.skillCode}
                data-skill-progress={skill.skillCode}
                className="min-h-11 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/70 px-3.5 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-white">{skill.skillName}</p>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {t("common:common.grade", { grade: skill.grade })}
                  </span>
                </div>
                {skill.hasEvidence ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-200">
                    <span>
                      {t("academy:skillProgress.lessonsLabel", {
                        completed: skill.lessonsCompleted,
                        total: skill.lessonsTotal,
                      })}
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-200">
                      <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("academy:skillProgress.scrollsLabel", {
                        earned: skill.scrollsEarned,
                        total: skill.scrollsTotal,
                      })}
                    </span>
                    {skill.completionPct !== null && skill.completionPct > 0 ? (
                      <span
                        data-testid="academy-completion-value"
                        className="text-cyan-200"
                      >
                        {t("academy:skillProgress.completionPct", {
                          pct: skill.completionPct,
                        })}
                      </span>
                    ) : (
                      <span className="text-slate-300">
                        {t("academy:skillProgress.inProgress")}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs font-semibold text-slate-400">
                    {t("academy:skillProgress.unassessed")}
                  </p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                  <TrainingMasteryValue
                    skill={trainingSkill}
                    loading={trainingSkillsLoading}
                    trainingSkillsError={trainingSkillsError}
                  />
                  <Link
                    to="/$locale/training"
                    params={{ locale }}
                    search={buildTrainingSearch({
                      grade: skill.grade,
                      skill: skill.skillCode,
                      curriculum,
                      mode: "mastery-check",
                    })}
                    aria-label={t("academy:skillProgress.independentCheckFor", {
                      skill: skill.skillName,
                    })}
                    className="inline-flex min-h-11 items-center rounded-lg px-2 font-bold text-cyan-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
                  >
                    {t("academy:skillProgress.independentCheckAction")}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {limit && skills.length > limit && onToggle ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="inline-flex min-h-11 items-center text-sm font-bold text-cyan-300 hover:underline cursor-pointer"
        >
          {expanded
            ? t("academy:skillProgress.showFewer")
            : t("academy:skillProgress.showAll", { count: skills.length })}
        </button>
      ) : limit && skills.length > limit ? (
        <Link
          to="/$locale/academy"
          params={{ locale }}
          className="inline-flex min-h-11 items-center text-xs font-bold text-cyan-300 hover:underline"
        >
          {t("academy:skillProgress.viewAll")}
        </Link>
      ) : null}
      <p className="text-[11px] text-slate-400">
        {t("academy:skillProgress.separateNote")}
      </p>
    </div>
  );
}
