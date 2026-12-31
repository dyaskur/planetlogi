import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import { formatDayMonth, formatShortDate, type Locale } from "@planetlogi/i18n";
import { buildCurrentStudentUrl } from "../../../config/portalUrls";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import { triggerCsvDownload } from "./downloadCsv";
import { bestScoreText } from "./bestScore";
import { EARLY_DATA_ANSWERS, skillStatusKey } from "./skillStatus";

export interface StudentReportPrintSearch {
  curriculum?: string;
  grade?: number;
  childId?: string;
  from?: "parent" | "report";
}

export function parseStudentReportPrintSearch(
  raw: Record<string, unknown>
): StudentReportPrintSearch {
  const curriculum = typeof raw.curriculum === "string" && raw.curriculum.trim() ? raw.curriculum.trim() : "ALL";
  const gradeNum = Number(raw.grade);
  const grade = Number.isInteger(gradeNum) && gradeNum >= 1 && gradeNum <= 6 ? gradeNum : 0;
  const childId = typeof raw.childId === "string" && raw.childId.trim() ? raw.childId.trim() : undefined;
  const from = raw.from === "parent" ? "parent" : "report";
  return { curriculum, grade, childId, from };
}

const CURRICULUM_LABEL_KEYS: Record<string, string> = {
  KURIKULUM_MERDEKA: "reports:studentCard.curricula.KURIKULUM_MERDEKA",
  SINGAPORE_MOE: "reports:studentCard.curricula.SINGAPORE_MOE",
  CAMBRIDGE_0096: "reports:studentCard.curricula.CAMBRIDGE_0096",
  CHALLENGING_MATHS: "reports:studentCard.curricula.CHALLENGING_MATHS",
  HOTS_WHEEL: "reports:studentCard.curricula.HOTS_WHEEL",
  EXPLORER_SERIES: "reports:studentCard.curricula.EXPLORER_SERIES",
};

function localizedCurriculum(code: string, t: (key: string) => string): string {
  if (code === "ALL") return t("training:reports.allCurricula");
  const key = CURRICULUM_LABEL_KEYS[code];
  return key ? t(key) : code;
}

function tierBadgeClass(tier: string): string {
  switch (tier) {
    case "MASTERY":
      return "border-emerald-700 bg-emerald-50 text-emerald-900";
    case "COMPETENT":
      return "border-blue-700 bg-blue-50 text-blue-900";
    case "BEGINNING":
      return "border-amber-700 bg-amber-50 text-amber-900";
    default:
      return "border-slate-400 bg-slate-100 text-slate-800";
  }
}

export function StudentReportCardPrintPage({
  locale,
  search,
  portalMode = "all",
}: {
  locale: Locale;
  search: StudentReportPrintSearch;
  portalMode?: "all" | "student" | "parent";
}) {
  const { t } = useTranslation(["reports", "common", "training", "portals"]);
  const account = useAccountScope();
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const privateAccessBlocked = sessionExpired || (hydrated && !user);
  const canLoadReport = Boolean(user) && !sessionExpired;
  const studentPortalUrl =
    portalMode === "parent" ? buildCurrentStudentUrl(locale, "home") : null;
  const [downloading, setDownloading] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [exportOk, setExportOk] = useState(false);

  const curriculum = search.curriculum ?? "ALL";
  const grade = search.grade ?? 0;
  const childId = search.childId;
  const backTo =
    portalMode === "student"
      ? "/$locale/report"
      : portalMode === "parent"
        ? "/$locale/parent"
        : search.from === "parent" || user?.role === "PARENT"
          ? "/$locale/parent"
          : "/$locale/report";
  const backLabel =
    backTo === "/$locale/parent"
      ? t("reports:actions.backToParent")
      : t("reports:actions.backToReport");

  const cardQuery = useQuery({
    queryKey: ["reports", "student-report-card", account, curriculum, grade, childId ?? "", locale],
    queryFn: () => apiClient.getStudentReportCard({ curriculum, grade, locale, childId }),
    enabled: canLoadReport,
    retry: (failureCount, err) =>
      !(err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) &&
      failureCount < 2,
  });

  async function handleDownloadCsv() {
    setExportErr(null);
    setExportOk(false);
    setDownloading(true);
    try {
      const result = await apiClient.downloadStudentReportCsv({
        curriculum,
        grade,
        locale,
        childId,
      });
      triggerCsvDownload(result);
      setExportOk(true);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setExportErr(t("reports:actions.unauthorized"));
      } else {
        setExportErr(t("reports:actions.exportError"));
      }
    } finally {
      setDownloading(false);
    }
  }

  const card = cardQuery.data;
  const isForbidden =
    cardQuery.error instanceof ApiError &&
    (cardQuery.error.status === 401 || cardQuery.error.status === 403);

  return (
    <div className="min-h-screen bg-white text-slate-900 p-4 sm:p-8 print:p-0">
      {/* Screen-only toolbar */}
      <div className="mx-auto mb-6 flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 p-3 print:hidden">
        <Link
          to={backTo}
          params={{ locale }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {!privateAccessBlocked ? (
            <>
              <button
                type="button"
                disabled={!card || downloading}
                onClick={() => void handleDownloadCsv()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-400 bg-white px-4 text-sm font-bold text-slate-900 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {downloading ? t("reports:actions.downloadingCsv") : t("reports:actions.downloadCsv")}
                </span>
              </button>
              <button
                type="button"
                disabled={!card}
                onClick={() => window.print()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{t("reports:actions.printNow")}</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {exportErr ? (
        <p role="alert" className="mx-auto mb-4 max-w-4xl rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800 print:hidden">
          {exportErr}
        </p>
      ) : null}
      {exportOk ? (
        <p role="status" className="mx-auto mb-4 max-w-4xl rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 print:hidden">
          {t("reports:actions.csvReady")}
        </p>
      ) : null}

      {privateAccessBlocked ? (
        <div className="mx-auto max-w-2xl rounded-xl border border-amber-300 bg-amber-50 p-6 text-center space-y-3">
          <p role="alert" className="text-sm font-bold text-amber-900">
            {sessionExpired ? t("reports:actions.sessionExpired") : t("reports:actions.unauthorized")}
          </p>
          <Link
            to="/$locale/login"
            params={{ locale }}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white"
          >
            {t("common:nav.signIn")}
          </Link>
        </div>
      ) : cardQuery.isPending ? (
        <p className="mx-auto max-w-4xl p-8 text-center text-sm text-slate-600">
          {t("common:common.loading")}
        </p>
      ) : cardQuery.isError ? (
        <div className="mx-auto max-w-2xl rounded-xl border border-red-300 bg-red-50 p-6 text-center space-y-3">
          <p role="alert" className="text-sm font-bold text-red-800">
            {isForbidden ? t("reports:actions.unauthorized") : t("reports:actions.loadError")}
          </p>
          <Link
            to={backTo}
            params={{ locale }}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white"
          >
            {backLabel}
          </Link>
        </div>
      ) : !privateAccessBlocked && card ? (
        <article className="mx-auto max-w-4xl space-y-6">
          <p className="text-xs text-slate-600 print:hidden">{t("reports:studentCard.printHint")}</p>

          {/* Header */}
          <header className="border-b-2 border-slate-900 pb-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-widest text-indigo-800">
                  PlanetLogi • {t("reports:studentCard.brandSubtitle")}
                </p>
                <h1 className="mt-1 text-2xl font-extrabold text-slate-950">
                  {t("reports:studentCard.title")}
                </h1>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="rounded-lg border-2 border-slate-900 px-4 py-2 text-center">
                  <p className="text-[11px] font-bold uppercase text-slate-700">
                    {t("reports:studentCard.attemptedSkills")}
                  </p>
                  <p className="text-2xl font-extrabold planetlogi-tabular">
                    {t("reports:studentCard.practicedValue", {
                      attempted: card.attemptedSkills,
                      total: card.totalSkills,
                    })}
                  </p>
                </div>
                <div
                  data-testid="practiced-correct"
                  className="max-w-60 rounded-lg border-2 border-slate-900 px-4 py-2 text-center"
                >
                  <p className="text-[11px] font-bold uppercase text-slate-700">
                    {t("reports:studentCard.practicedCorrect")}
                  </p>
                  {card.hasOverall ? (
                    <>
                      <p className="text-2xl font-extrabold planetlogi-tabular">
                        {card.overallCorrectPct}%
                      </p>
                      <p className="text-[11px] text-slate-700 planetlogi-tabular">
                        {t("reports:studentCard.practicedCorrectDetail", {
                          correct: card.correctAnswers,
                          answered: card.answeredQuestions,
                        })}
                      </p>
                    </>
                  ) : card.hasOverall === undefined ? (
                    // An API from before #304 doesn't say how much was answered.
                    <p className="text-2xl font-extrabold">–</p>
                  ) : (
                    <p className="text-xs font-semibold text-slate-800">
                      {t("reports:studentCard.notEnoughData")}{" "}
                      {card.skillsUntilOverall
                        ? `${t("reports:studentCard.needSkills", { count: card.skillsUntilOverall })} `
                        : null}
                      {card.answersUntilOverall
                        ? `${t("reports:studentCard.needAnswers", { count: card.answersUntilOverall })} ${t("reports:studentCard.latestAnswersNote")}`
                        : null}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:studentCard.studentLabel")}
                </span>
                <span className="font-bold text-slate-950">{card.studentName}</span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:studentCard.columns.grade")}
                </span>
                <span className="font-bold text-slate-950">
                  {card.grade >= 1 && card.grade <= 6
                    ? t("reports:studentCard.gradeLabel", { grade: card.grade })
                    : t("reports:studentCard.allGrades")}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:studentCard.dateLabel")}
                </span>
                <span className="font-bold text-slate-950">{formatShortDate(card.localDate, locale)}</span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:studentCard.curriculumLabel")}
                </span>
                <span className="font-bold text-slate-950">
                  {localizedCurriculum(card.curriculum, t)}
                </span>
              </div>
              {card.schoolName ? (
                <div className="col-span-2 sm:col-span-4">
                  <span className="block text-[11px] font-bold uppercase text-slate-600">
                    {t("reports:studentCard.schoolLabel")}
                  </span>
                  <span className="font-semibold text-slate-900">{card.schoolName}</span>
                </div>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-600">{t("reports:studentCard.generatedNote")}</p>
          </header>

          {/* Snapshot cards */}
          <section className="break-inside-avoid space-y-2">
            <h2 className="text-base font-extrabold text-slate-950">
              {t("reports:studentCard.summaryTitle")}
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-lg border border-emerald-700/40 bg-emerald-50/70 p-3 text-center">
                <p className="text-2xl font-extrabold text-emerald-900 planetlogi-tabular">
                  {card.masteryCount}
                </p>
                <p className="text-xs font-bold text-emerald-950">{t("common:proficiency.mastery")}</p>
              </div>
              <div className="rounded-lg border border-blue-700/40 bg-blue-50/70 p-3 text-center">
                <p className="text-2xl font-extrabold text-blue-900 planetlogi-tabular">
                  {card.competentCount}
                </p>
                <p className="text-xs font-bold text-blue-950">{t("common:proficiency.competent")}</p>
              </div>
              <div className="rounded-lg border border-amber-700/40 bg-amber-50/70 p-3 text-center">
                <p className="text-2xl font-extrabold text-amber-900 planetlogi-tabular">
                  {card.beginningCount}
                </p>
                <p className="text-xs font-bold text-amber-950">{t("common:proficiency.beginning")}</p>
              </div>
              <div className="rounded-lg border border-slate-400 bg-slate-50 p-3 text-center">
                <p className="text-2xl font-extrabold text-slate-800 planetlogi-tabular">
                  {Math.max(0, card.incompleteCount - (card.totalSkills - card.attemptedSkills))}
                </p>
                <p className="text-xs font-bold text-slate-800">{t("common:proficiency.incomplete")}</p>
              </div>
              <div className="col-span-2 rounded-lg border border-dashed border-slate-400 p-3 text-center sm:col-span-1">
                <p className="text-2xl font-extrabold text-slate-700 planetlogi-tabular">
                  {card.totalSkills - card.attemptedSkills}
                </p>
                <p className="text-xs font-bold text-slate-700">{t("reports:studentCard.notPracticed")}</p>
              </div>
            </div>
            <p className="text-xs text-slate-700">
              {t("reports:studentCard.attemptedOfTotal", {
                attempted: card.attemptedSkills,
                total: card.totalSkills,
              })}
            </p>
          </section>

          {/* Streak & Weekly Consistency */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 break-inside-avoid">
            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">
                {t("reports:studentCard.currentStreak")}
              </h2>
              {card.streak.hasRecord ? (
                <>
                  <p className="text-2xl font-extrabold text-slate-950 planetlogi-tabular">
                    {t("reports:studentCard.streakDays", { count: card.streak.currentStreak })}
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                    <span>
                      {t("reports:studentCard.longestStreak", { count: card.streak.longestStreak })}
                    </span>
                    <span>
                      {t("reports:studentCard.cryoShields", {
                        count: card.streak.cryoShields,
                        max: card.streak.maxCryoShields,
                      })}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-600">{t("reports:studentCard.noStreakYet")}</p>
              )}
            </div>

            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">
                {t("reports:studentCard.weeklyTitle")}
              </h2>
              {card.weeklyConsistency.hasRecordedHistory ? (
                <>
                  <p className="text-sm font-bold text-slate-950 planetlogi-tabular">
                    {t("reports:studentCard.weeklyActiveSummary", {
                      active: card.weeklyConsistency.activeDays,
                      window: card.weeklyConsistency.windowDays,
                    })}
                  </p>
                  <div className="grid grid-cols-7 gap-1 pt-1">
                    {card.weeklyConsistency.days.map((d) => {
                      const cls =
                        d.status === "COMPLETED"
                          ? "border-emerald-700 bg-emerald-100 text-emerald-950"
                          : d.status === "FROZEN"
                            ? "border-cyan-700 bg-cyan-100 text-cyan-950"
                            : d.status === "MISSED"
                              ? "border-amber-600 bg-amber-50 text-amber-900"
                              : "border-slate-300 bg-slate-50 text-slate-600";
                      return (
                        <div
                          key={d.date}
                          className={`rounded border px-1 py-1.5 text-center text-[10px] leading-tight ${cls}`}
                        >
                          <div className="font-bold planetlogi-tabular">{formatDayMonth(d.date, locale)}</div>
                          <div>{t(`reports:studentCard.dayStatus.${d.status}`)}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-700">
                    <span>
                      {t("reports:studentCard.weeklyOrbitCompleted", {
                        count: card.weeklyConsistency.orbitCompletedDays,
                      })}
                    </span>
                    <span>
                      {t("reports:studentCard.weeklyFrozen", {
                        count: card.weeklyConsistency.frozenDays,
                      })}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-600">{t("reports:studentCard.weeklyNoHistory")}</p>
              )}
            </div>
          </section>

          {/* Strengths & Focus Areas */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 break-inside-avoid">
            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-emerald-900">
                {t("reports:studentCard.strengthsTitle")}
              </h2>
              {card.strengths.length === 0 ? (
                <p className="text-xs text-slate-600">{t("reports:studentCard.strengthsEmpty")}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {card.strengths.map((sk) => (
                    <li key={sk.code} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{sk.name}</span>
                      <span className="shrink-0 rounded border border-emerald-700 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-900 planetlogi-tabular">
                        {sk.proficiencyPct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-amber-900">
                {t("reports:studentCard.focusTitle")}
              </h2>
              {card.focusAreas.length === 0 ? (
                <p className="text-xs text-slate-600">{t("reports:studentCard.focusEmpty")}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {card.focusAreas.map((sk) => (
                    <li key={sk.code} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <span className="font-semibold text-slate-900">{sk.name}</span>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-xs font-bold planetlogi-tabular ${tierBadgeClass(
                          sk.proficiencyTier
                        )}`}
                      >
                        {sk.proficiencyTier === "INCOMPLETE"
                          ? t("reports:studentCard.focusCheckAgain", {
                              correct: sk.correctCount,
                              attempts: sk.attemptsCount,
                            })
                          : `${sk.proficiencyPct}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Recommended Space Academy Lessons */}
          <section className="rounded-lg border border-slate-300 p-4 space-y-3 break-inside-avoid">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-indigo-900">
                {t("reports:studentCard.recommendedTitle")}
              </h2>
              <p className="text-xs text-slate-600">
                {t("reports:studentCard.recommendedSubtitle")}
              </p>
            </div>
            {card.recommendedLessons.length === 0 ? (
              <p className="text-xs text-slate-600">{t("reports:studentCard.recommendedEmpty")}</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {card.recommendedLessons.map((lesson, idx) => (
                  <li
                    key={lesson.lessonCode}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-950">
                        {idx + 1}. {lesson.title}
                      </p>
                      <p className="text-xs text-slate-700">
                        {lesson.skillName} •{" "}
                        {t("reports:studentCard.lessonProgress", { pct: lesson.completionPct })}
                      </p>
                    </div>
                    {portalMode === "parent" ? (
                      studentPortalUrl ? (
                        <div className="flex flex-wrap items-center gap-2 print:hidden">
                          <span className="font-mono text-[10px] text-slate-600">
                            {lesson.lessonCode}
                          </span>
                          <a
                            href={studentPortalUrl}
                            className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-indigo-700 bg-white px-3 text-xs font-bold text-indigo-900 hover:bg-indigo-50"
                          >
                            {t("portals:portalShell.openExpectedPortal", {
                              portal: t("portals:portalShell.learnTitle"),
                            })}
                          </a>
                        </div>
                      ) : (
                        <span className="font-mono text-[10px] text-slate-600">
                          {lesson.lessonCode}
                        </span>
                      )
                    ) : (
                      <>
                        <Link
                          to="/$locale/academy"
                          params={{ locale }}
                          search={{ grade: lesson.grade, lesson: lesson.lessonCode }}
                          className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-indigo-700 bg-white px-3 text-xs font-bold text-indigo-900 hover:bg-indigo-50 print:hidden"
                        >
                          {t("reports:studentCard.openLesson")}
                        </Link>
                        <span className="hidden font-mono text-[10px] text-slate-600 print:inline">
                          {lesson.lessonCode}
                        </span>
                      </>
                    )}
                    {portalMode === "parent" && studentPortalUrl ? (
                      <span className="hidden font-mono text-[10px] text-slate-600 print:inline">
                        {lesson.lessonCode}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Skill Breakdown Table */}
          <section className="space-y-2">
            <h2 className="text-base font-extrabold text-slate-950">
              {t("reports:studentCard.skillsTableTitle")}
            </h2>
            {card.skills.length === 0 ? (
              <p className="text-xs text-slate-600">{t("reports:studentCard.noSkills")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-slate-900">
                      <th className="py-2 pr-2 font-bold">{t("reports:studentCard.columns.topic")}</th>
                      <th className="py-2 pr-2 font-bold">{t("reports:studentCard.columns.skill")}</th>
                      <th className="py-2 pr-2 font-bold">{t("reports:studentCard.columns.grade")}</th>
                      <th className="py-2 pr-2 font-bold">{t("reports:studentCard.columns.tier")}</th>
                      <th className="py-2 pr-2 text-right font-bold">
                        {t("reports:studentCard.columns.proficiency")}
                      </th>
                      <th className="py-2 pr-2 text-right font-bold">
                        {t("reports:studentCard.columns.attempts")}
                      </th>
                      <th className="py-2 text-right font-bold">
                        {t("reports:studentCard.columns.bestScore")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {card.skills.map((sk) => (
                      <tr key={sk.code} className="break-inside-avoid border-b border-slate-200">
                        <td className="py-2 pr-2 text-slate-700">{sk.topicName || "—"}</td>
                        <td className="py-2 pr-2 font-semibold text-slate-950">{sk.name}</td>
                        <td className="py-2 pr-2 planetlogi-tabular">{sk.grade}</td>
                        <td className="py-2 pr-2">
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${tierBadgeClass(
                              sk.proficiencyTier
                            )}`}
                          >
                            {t(skillStatusKey(sk))}
                          </span>
                        </td>
                        <td className="py-2 pr-2 text-right font-bold planetlogi-tabular">
                          {sk.attemptsCount > 0 ? `${sk.proficiencyPct}%` : "–"}
                        </td>
                        <td className="py-2 pr-2 text-right planetlogi-tabular">
                          {sk.attemptsCount}
                        </td>
                        <td className="py-2 text-right planetlogi-tabular">
                          {bestScoreText(sk)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {card.skills.some((sk) => sk.attemptsCount > 0 && sk.attemptsCount < EARLY_DATA_ANSWERS) ? (
                  <p className="mt-2 text-[11px] text-slate-600">{t("reports:studentCard.earlyDataNote")}</p>
                ) : null}
              </div>
            )}
          </section>
        </article>
      ) : null}
    </div>
  );
}
