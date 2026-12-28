import { BookOpen, Calendar, Compass, Home, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ApiError, type ParentSkillInsights, type PrioritySkillInsight } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard, ProficiencyPill } from "@planetlogi/ui";

interface ParentSkillInsightsSectionProps {
  insights: ParentSkillInsights | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}

function reasonBadgeClass(reason: PrioritySkillInsight["priorityReason"]): string {
  switch (reason) {
    case "WEAK_BEGINNING":
      return "border-amber-400/40 bg-amber-500/15 text-amber-200";
    case "SPARSE_EVIDENCE":
      return "border-indigo-400/40 bg-indigo-500/15 text-indigo-200";
    default:
      return "border-sky-400/40 bg-sky-500/15 text-sky-200";
  }
}

export function ParentSkillInsightsSection({
  insights,
  isPending,
  isError,
  error,
  onRetry,
}: ParentSkillInsightsSectionProps) {
  const { t } = useTranslation(["reports", "common"]);

  const errorMessage = (() => {
    if (error instanceof ApiError) {
      if (error.status === 401 || error.status === 403) {
        return t("reports:parentInsights.unauthorized");
      }
      if (error.status === 404) {
        return t("reports:parentInsights.noLinkedChild");
      }
    }
    return t("reports:parentInsights.loadError");
  })();

  const remainingUnattempted = insights
    ? Math.max(0, insights.unattemptedCount - insights.neverAttempted.length)
    : 0;

  return (
    <section
      aria-labelledby="parent-insights-heading"
      data-testid="parent-skill-insights"
      className="space-y-4"
    >
      <GalaxyCard className="space-y-4">
        <div className="space-y-1">
          <h2
            id="parent-insights-heading"
            className="flex items-center gap-2 text-lg font-extrabold text-white"
          >
            <Compass className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
            <span className="break-words">{t("reports:parentInsights.title")}</span>
          </h2>
          <p className="text-sm text-slate-300">{t("reports:parentInsights.subtitle")}</p>
          <p className="text-xs text-slate-400">{t("reports:parentInsights.readOnlyNote")}</p>
        </div>

        {isError ? (
          <div className="space-y-3 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-center">
            <p role="alert" className="text-sm font-bold text-red-200">
              {errorMessage}
            </p>
            <GalaxyButton variant="secondary" className="min-h-11" onClick={onRetry}>
              {t("common:common.retry")}
            </GalaxyButton>
          </div>
        ) : isPending || !insights ? (
          <div
            role="status"
            className="rounded-xl border border-indigo-400/20 bg-slate-900/40 p-4 text-center text-sm text-slate-300"
          >
            {t("reports:parentInsights.loading")}
          </div>
        ) : (
          <div className="space-y-5">
            {insights.status === "NO_HISTORY" ? (
              <div
                role="status"
                data-testid="insights-empty-history"
                className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 p-4 space-y-1"
              >
                <p className="text-sm font-bold text-indigo-100">
                  {t("reports:parentInsights.status.NO_HISTORY_TITLE")}
                </p>
                <p className="text-xs text-slate-300">
                  {t("reports:parentInsights.status.NO_HISTORY_BODY")}
                </p>
              </div>
            ) : insights.status === "ALL_MASTERED" ? (
              <div
                role="status"
                data-testid="insights-all-mastered"
                className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 space-y-1"
              >
                <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-200">
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("reports:parentInsights.status.ALL_MASTERED_TITLE")}</span>
                </p>
                <p className="text-xs text-emerald-100/80">
                  {t("reports:parentInsights.status.ALL_MASTERED_BODY")}
                </p>
              </div>
            ) : insights.status === "SPARSE_EVIDENCE" ? (
              <div
                role="status"
                data-testid="insights-sparse-only"
                className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 p-4 space-y-1"
              >
                <p className="text-sm font-bold text-indigo-200">
                  {t("reports:parentInsights.status.SPARSE_ONLY_TITLE")}
                </p>
                <p className="text-xs text-slate-300">
                  {t("reports:parentInsights.status.SPARSE_ONLY_BODY")}
                </p>
              </div>
            ) : null}

            {insights.prioritySkills.length > 0 ? (
              <div
                data-testid="priority-skills-list"
                className="grid grid-cols-1 gap-4 lg:grid-cols-3"
              >
                {insights.prioritySkills.map((sk) => {
                  const hasConfirmedBand =
                    sk.priorityReason !== "SPARSE_EVIDENCE" && sk.proficiencyPct !== null;
                  return (
                    <article
                      key={sk.skillCode}
                      data-testid={`priority-skill-${sk.skillCode}`}
                      className="flex flex-col gap-3 rounded-2xl border border-indigo-400/25 bg-[#0B1026]/80 p-4"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${reasonBadgeClass(
                              sk.priorityReason
                            )}`}
                          >
                            {t(`reports:parentInsights.reasons.${sk.priorityReason}`)}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-400">
                            {t("reports:studentCard.gradeLabel", { grade: sk.grade })}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="break-words text-sm font-extrabold text-white">
                              {sk.skillName}
                            </h3>
                            <p className="break-words text-xs text-slate-400">{sk.topicName}</p>
                          </div>
                          {hasConfirmedBand ? (
                            <ProficiencyPill
                              tier={sk.proficiencyTier}
                              label={t(`common:proficiency.${sk.proficiencyTier.toLowerCase()}`)}
                              pct={sk.proficiencyPct ?? 0}
                            />
                          ) : null}
                        </div>

                        <div className="flex flex-col gap-1 text-xs text-slate-300">
                          <span className="font-semibold">
                            {t("reports:parentInsights.sampleCount", {
                              correct: sk.correctCount,
                              attempts: sk.attemptsCount,
                              target: sk.sampleTarget,
                            })}
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {sk.lastPracticedAt
                                ? t("reports:parentInsights.lastPracticed", {
                                    date: sk.lastPracticedAt,
                                  })
                                : t("reports:parentInsights.lastPracticedUnavailable")}
                            </span>
                          </span>
                        </div>
                      </div>

                      <p className="break-words text-xs leading-relaxed text-slate-200">
                        {t(sk.explanationKey, {
                          attempts: sk.attemptsCount,
                          correct: sk.correctCount,
                          pct: sk.proficiencyPct ?? 0,
                          target: sk.sampleTarget,
                          defaultValue: sk.explanation,
                        })}
                      </p>

                      <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 space-y-1">
                        <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-emerald-200">
                          <Home className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{t("reports:parentInsights.homeActivityLabel")}</span>
                        </p>
                        <p className="break-words text-xs leading-relaxed text-emerald-50">
                          {t(sk.activityKey, { defaultValue: sk.homeActivity })}
                        </p>
                      </div>

                      <div className="mt-auto rounded-xl border border-slate-600/40 bg-slate-900/50 p-3 space-y-0.5">
                        <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
                          <BookOpen className="h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden="true" />
                          <span>{t("reports:parentInsights.matchingLessonLabel")}</span>
                        </p>
                        <p className="break-words text-xs font-semibold text-cyan-100">
                          {sk.lessonTitle || t("reports:parentInsights.noMatchingLesson")}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : null}

            {insights.neverAttempted.length > 0 ? (
              <div
                data-testid="never-attempted-section"
                className="space-y-3 border-t border-indigo-400/20 pt-4"
              >
                <div className="space-y-0.5">
                  <h3 className="text-sm font-extrabold text-slate-100">
                    {t("reports:parentInsights.neverAttemptedTitle")}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {t("reports:parentInsights.neverAttemptedSubtitle")}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {insights.neverAttempted.map((sk) => (
                    <div
                      key={sk.skillCode}
                      data-testid={`unattempted-skill-${sk.skillCode}`}
                      className="flex flex-col gap-2 rounded-xl border border-slate-700/70 bg-slate-900/40 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-full border border-slate-500/40 bg-slate-700/40 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                          {t("reports:parentInsights.neverAttemptedBadge")}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {t("reports:studentCard.gradeLabel", { grade: sk.grade })}
                        </span>
                      </div>
                      <div>
                        <p className="break-words text-xs font-extrabold text-white">
                          {sk.skillName}
                        </p>
                        <p className="break-words text-[11px] text-slate-400">{sk.topicName}</p>
                      </div>
                      <p className="break-words text-[11px] leading-relaxed text-slate-300">
                        {t(sk.activityKey, { defaultValue: sk.homeActivity })}
                      </p>
                      {sk.lessonTitle ? (
                        <p className="mt-auto break-words text-[11px] font-semibold text-cyan-200/90">
                          {t("reports:parentInsights.matchingLessonLabel")}: {sk.lessonTitle}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>

                {remainingUnattempted > 0 ? (
                  <p className="text-xs text-slate-400">
                    {t("reports:parentInsights.neverAttemptedMore", {
                      count: remainingUnattempted,
                    })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </GalaxyCard>
    </section>
  );
}
