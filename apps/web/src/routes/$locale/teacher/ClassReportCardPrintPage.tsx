import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import { formatNumber, type Locale } from "@planetlogi/i18n";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import { triggerCsvDownload } from "../report/downloadCsv";

export function formatReportOneDecimal(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "id" ? "id-ID" : "en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

export function ClassReportCardPrintPage({
  locale,
  classId,
}: {
  locale: Locale;
  classId: string;
}) {
  const { t } = useTranslation(["reports", "common"]);
  const account = useAccountScope();
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const privateAccessBlocked = sessionExpired || (hydrated && !user);
  const canLoadReport = Boolean(user) && !sessionExpired;
  const [downloading, setDownloading] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [exportOk, setExportOk] = useState(false);

  const cardQuery = useQuery({
    queryKey: ["reports", "class-report-card", account, classId, locale],
    queryFn: () => apiClient.getClassReportCard(classId, locale),
    enabled: Boolean(classId) && canLoadReport,
    retry: (failureCount, err) =>
      !(err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) &&
      failureCount < 2,
  });

  const card = cardQuery.data;
  const isForbidden =
    cardQuery.error instanceof ApiError &&
    (cardQuery.error.status === 401 || cardQuery.error.status === 403);

  async function handleDownloadCsv() {
    setExportErr(null);
    setExportOk(false);
    setDownloading(true);
    try {
      const result = await apiClient.downloadClassReportCsv(classId, locale, card?.grade ?? 0);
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

  return (
    <div className="min-h-screen bg-white text-slate-900 p-4 sm:p-8 print:p-0">
      {/* Screen-only toolbar */}
      <div className="mx-auto mb-6 flex max-w-5xl flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 p-3 print:hidden">
        <Link
          to="/$locale/teacher"
          params={{ locale }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("reports:actions.backToTeacher")}</span>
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
                  {downloading
                    ? t("reports:actions.downloadingCsv")
                    : t("reports:actions.exportClassCsv")}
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
        <p role="alert" className="mx-auto mb-4 max-w-5xl rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800 print:hidden">
          {exportErr}
        </p>
      ) : null}
      {exportOk ? (
        <p role="status" className="mx-auto mb-4 max-w-5xl rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 print:hidden">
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
        <p className="mx-auto max-w-5xl p-8 text-center text-sm text-slate-600">
          {t("common:common.loading")}
        </p>
      ) : cardQuery.isError ? (
        <div className="mx-auto max-w-2xl rounded-xl border border-red-300 bg-red-50 p-6 text-center space-y-3">
          <p role="alert" className="text-sm font-bold text-red-800">
            {isForbidden ? t("reports:actions.unauthorized") : t("reports:actions.loadError")}
          </p>
          <Link
            to="/$locale/teacher"
            params={{ locale }}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white"
          >
            {t("reports:actions.backToTeacher")}
          </Link>
        </div>
      ) : !privateAccessBlocked && card ? (
        <article className="mx-auto max-w-5xl space-y-6">
          <header className="border-b-2 border-slate-900 pb-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-widest text-indigo-800">
                  PlanetLogi • {t("reports:classCard.brandSubtitle")}
                </p>
                <h1 className="mt-1 text-2xl font-extrabold text-slate-950">
                  {t("reports:classCard.title")}
                </h1>
              </div>
              <div className="rounded-lg border-2 border-slate-900 px-4 py-2 text-center">
                <p className="text-[11px] font-bold uppercase text-slate-700">
                  {t("reports:classCard.classAvgMastery")}
                </p>
                <p className="text-2xl font-extrabold planetlogi-tabular">
                  {card.summary.attemptedStudents > 0 ? `${card.summary.avgMasteryPct}%` : "—"}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:classCard.schoolLabel")}
                </span>
                <span className="font-bold text-slate-950">{card.schoolName}</span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:classCard.classLabel")}
                </span>
                <span className="font-bold text-slate-950">
                  {card.className} ({t("reports:classCard.gradeLabel", { grade: card.grade })})
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:classCard.dateLabel")}
                </span>
                <span className="font-bold text-slate-950">{card.localDate}</span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:classCard.academicYearLabel")}
                </span>
                <span className="font-bold text-slate-950 planetlogi-tabular">{card.academicYear}</span>
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase text-slate-600">
                  {t("reports:classCard.timezoneLabel")}
                </span>
                <span className="font-bold text-slate-950">{card.timezone}</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-600">{t("reports:classCard.privacyNote")}</p>
          </header>

          {/* Summary */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 break-inside-avoid">
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-center">
              <p className="text-2xl font-extrabold text-slate-950 planetlogi-tabular">
                {card.summary.activeStudents}
              </p>
              <p className="text-xs font-bold text-slate-800">
                {t("reports:classCard.activeStudents")}
              </p>
              <p className="text-[11px] text-slate-600">
                {t("reports:classCard.alumniStudents", { count: card.summary.alumniStudents })}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-700/40 bg-emerald-50/70 p-3 text-center">
              <p className="text-2xl font-extrabold text-emerald-900 planetlogi-tabular">
                {card.summary.attemptedStudents > 0 ? `${card.summary.avgMasteryPct}%` : "—"}
              </p>
              <p className="text-xs font-bold text-emerald-950">
                {t("reports:classCard.classAvgMastery")}
              </p>
              {card.summary.attemptedStudents === 0 ? (
                <p className="text-[11px] text-slate-700">
                  {t("reports:classCard.noAttemptsYet")}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border border-blue-700/40 bg-blue-50/70 p-3 text-center">
              <p className="text-2xl font-extrabold text-blue-900 planetlogi-tabular">
                {card.summary.hasWeeklyHistory
                  ? t("reports:classCard.weeklyDaysOutOf7", {
                      days: formatReportOneDecimal(card.summary.avgWeeklyActiveDays, locale),
                    })
                  : "—"}
              </p>
              <p className="text-xs font-bold text-blue-950">
                {t("reports:classCard.avgWeeklyActive")}
              </p>
              {!card.summary.hasWeeklyHistory ? (
                <p className="text-[11px] text-slate-700">
                  {t("reports:classCard.weeklyNoHistory")}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border border-amber-700/40 bg-amber-50/70 p-3 text-center">
              <p className="text-2xl font-extrabold text-amber-900 planetlogi-tabular">
                {card.summary.totalFocusTopics}
              </p>
              <p className="text-xs font-bold text-amber-950">
                {t("reports:classCard.focusTopicsCount")}
              </p>
            </div>
          </section>

          {/* Strengths & Focus Topics */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 break-inside-avoid">
            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-emerald-900">
                {t("reports:classCard.strengthsTitle")}
              </h2>
              {card.strengthTopics.length === 0 ? (
                <p className="text-xs text-slate-600">{t("reports:classCard.strengthsEmpty")}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {card.strengthTopics.map((cell) => (
                    <li key={cell.skillCode} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{cell.skillName}</span>
                      <span className="shrink-0 rounded border border-emerald-700 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-900 planetlogi-tabular">
                        {cell.avgMasteryPct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-amber-900">
                {t("reports:classCard.focusTitle")}
              </h2>
              {card.focusTopics.length === 0 ? (
                <p className="text-xs text-slate-600">{t("reports:classCard.focusEmpty")}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {card.focusTopics.map((cell) => (
                    <li key={cell.skillCode} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{cell.skillName}</span>
                        <span className="shrink-0 rounded border border-amber-700 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900 planetlogi-tabular">
                          {cell.avgMasteryPct}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {t("reports:classCard.weakRatio", {
                          weak: cell.weakCount,
                          attempted: cell.attemptedCount ?? 0,
                        })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Recommended Space Academy Lessons */}
          <section className="rounded-lg border border-slate-300 p-4 space-y-2 break-inside-avoid">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-indigo-900">
              {t("reports:classCard.recommendedTitle")}
            </h2>
            {card.recommendedLessons.length === 0 ? (
              <p className="text-xs text-slate-600">{t("reports:classCard.recommendedEmpty")}</p>
            ) : (
              <ol className="space-y-1.5 text-sm">
                {card.recommendedLessons.map((lesson, idx) => (
                  <li key={lesson.lessonCode} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {idx + 1}. {lesson.title}{" "}
                      <span className="font-normal text-slate-600">({lesson.skillName})</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-600">{lesson.lessonCode}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Masked student roster */}
          <section className="space-y-2">
            <h2 className="text-base font-extrabold text-slate-950">
              {t("reports:classCard.rosterTitle")}
            </h2>
            {card.students.length === 0 ? (
              <p className="text-xs text-slate-600">{t("reports:classCard.rosterEmpty")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-slate-900">
                      <th className="py-2 pr-2 font-bold">{t("reports:classCard.columns.student")}</th>
                      <th className="py-2 pr-2 font-bold">{t("reports:classCard.columns.grade")}</th>
                      <th className="py-2 pr-2 font-bold">{t("reports:classCard.columns.status")}</th>
                      <th className="py-2 pr-2 text-right font-bold">{t("reports:classCard.columns.sp")}</th>
                      <th className="py-2 pr-2 text-right font-bold">{t("reports:classCard.columns.streak")}</th>
                      <th className="py-2 pr-2 text-right font-bold">{t("reports:classCard.columns.weekly")}</th>
                      <th className="py-2 pr-2 text-right font-bold">{t("reports:classCard.columns.attempted")}</th>
                      <th className="py-2 pr-2 text-right font-bold">{t("reports:classCard.columns.mastery")}</th>
                      <th className="py-2 text-right font-bold">{t("reports:classCard.columns.avgMastery")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {card.students.map((st, idx) => (
                      <tr key={`${st.maskedName}-${idx}`} className="break-inside-avoid border-b border-slate-200">
                        <td className="py-2 pr-2 font-semibold text-slate-950">{st.maskedName}</td>
                        <td className="py-2 pr-2 planetlogi-tabular">{st.grade}</td>
                        <td className="py-2 pr-2">
                          {st.alumni
                            ? t("reports:classCard.statusAlumni")
                            : t("reports:classCard.statusActive")}
                        </td>
                        <td className="py-2 pr-2 text-right planetlogi-tabular">{formatNumber(st.starPoints, locale)}</td>
                        <td className="py-2 pr-2 text-right planetlogi-tabular">{t("reports:studentCard.streakDays", { count: st.currentStreak })}</td>
                        <td className="py-2 pr-2 text-right planetlogi-tabular">{st.weeklyActiveDays}/7</td>
                        <td className="py-2 pr-2 text-right planetlogi-tabular">{st.attemptedSkills}</td>
                        <td className="py-2 pr-2 text-right planetlogi-tabular">{st.masteryCount}</td>
                        <td className="py-2 text-right font-bold planetlogi-tabular">
                          {st.attemptedSkills > 0 ? `${st.avgMasteryPct}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </article>
      ) : null}
    </div>
  );
}
