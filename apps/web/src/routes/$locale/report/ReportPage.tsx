import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { Download, Printer } from "lucide-react";
import { ApiError, type SkillView } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard, ProficiencyPill, StarRating, galaxyButtonClass } from "@planetlogi/ui";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import { triggerCsvDownload } from "./downloadCsv";
import { skillStatusKey } from "./skillStatus";
import { HOTS_CURRICULUM_CODE, buildTrainingSearch } from "../training/practiceContext";

export function ReportPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["training", "common", "reports", "portals"]);
  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? "guest";
  const account = useAccountScope();
  const isParent = user?.role === "PARENT";
  const defaultGrade =
    typeof user?.grade === "number" &&
    Number.isInteger(user.grade) &&
    user.grade >= 1 &&
    user.grade <= 6 &&
    user.role !== "PARENT" &&
    user.role !== "TEACHER"
      ? user.grade
      : 0;
  const [tab, setTab] = useState<"PROFICIENCY" | "HIGH_SCORE">("PROFICIENCY");
  const [curriculum, setCurriculum] = useState("ALL");
  const [grade, setGrade] = useState<number>(defaultGrade);
  const gradeDefaultKey = `${userId}:${defaultGrade}`;
  const lastGradeDefaultKeyRef = useRef(gradeDefaultKey);
  const [childId, setChildId] = useState("");
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [exportStatus, setExportStatus] = useState<{
    targetId: string;
    kind: "ok" | "err";
    msg: string;
  } | null>(null);

  useEffect(() => {
    if (lastGradeDefaultKeyRef.current === gradeDefaultKey) return;
    lastGradeDefaultKeyRef.current = gradeDefaultKey;
    setGrade(defaultGrade);
  }, [gradeDefaultKey, defaultGrade]);

  const childrenQuery = useQuery({
    queryKey: ["profile-children", account],
    queryFn: apiClient.getProfileChildren,
    enabled: isParent,
  });
  const children = childrenQuery.data?.children ?? [];
  const retainedChildId =
    childId && children.some((child) => child.studentId === childId) ? childId : "";
  const selectedChildId = isParent
    ? retainedChildId || children[0]?.studentId || undefined
    : undefined;
  const exportTargetId = selectedChildId ?? "self";
  // Parents see the selected child's numbers, so wait until the linked children are known.
  const childReady = !isParent || (childrenQuery.isSuccess && Boolean(selectedChildId));
  const canExportPersonal = user?.role === "STUDENT" || (isParent && childReady);

  async function handleExportCsv() {
    const targetId = exportTargetId;
    const requestChildId = selectedChildId;
    setExportStatus(null);
    setDownloadingCsv(true);
    try {
      const result = await apiClient.downloadStudentReportCsv({
        curriculum,
        grade,
        locale,
        childId: requestChildId,
      });
      triggerCsvDownload(result);
      setExportStatus({ targetId, kind: "ok", msg: t("reports:actions.csvReady") });
    } catch (err) {
      const msg =
        err instanceof ApiError && (err.status === 401 || err.status === 403)
          ? t("reports:actions.unauthorized")
          : t("reports:actions.exportError");
      setExportStatus({ targetId, kind: "err", msg });
    } finally {
      setDownloadingCsv(false);
    }
  }

  const retryReportQuery = (failureCount: number, err: unknown) =>
    !(err instanceof ApiError && (err.status === 401 || err.status === 403)) && failureCount < 2;

  const profQuery = useQuery({
    queryKey: ["reports", "proficiency", userId, selectedChildId ?? "", curriculum, grade, locale],
    queryFn: async () => {
      const data = await apiClient.getProficiencyReport(curriculum, grade, locale, selectedChildId);
      if (isParent && (!selectedChildId || data.studentId !== selectedChildId)) {
        throw new ApiError(403, "selected child report mismatch");
      }
      return data;
    },
    enabled: childReady,
    retry: retryReportQuery,
  });

  const hsQuery = useQuery({
    queryKey: ["reports", "high-score", userId, selectedChildId ?? "", curriculum, grade, locale],
    queryFn: async () => {
      const data = await apiClient.getHighScoreReport(curriculum, grade, locale, selectedChildId);
      if (isParent && (!selectedChildId || data.studentId !== selectedChildId)) {
        throw new ApiError(403, "selected child report mismatch");
      }
      return data;
    },
    enabled: childReady,
    retry: retryReportQuery,
  });

  const prof = childReady ? profQuery.data : undefined;
  const hs = childReady ? hsQuery.data : undefined;
  const profSkills = prof?.skills;
  const notPracticedCount = (profSkills ?? []).filter((sk) => sk.attemptsCount === 0).length;

  const groupedProf = useMemo(() => {
    const map = new Map<string, { code: string; name: string; mastered: number; skills: SkillView[] }>();
    for (const sk of profSkills ?? []) {
      const code = sk.topicCode || "general";
      const name = sk.topicName || t("training:generalTopic");
      let entry = map.get(code);
      if (!entry) {
        entry = { code, name, mastered: 0, skills: [] };
        map.set(code, entry);
      }
      entry.skills.push(sk);
      if (sk.proficiencyTier === "MASTERY") entry.mastered += 1;
    }
    return Array.from(map.values());
  }, [profSkills, t]);

  return (
    <div className="space-y-6">
      <GalaxyCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-white">📊 {t("training:reports.title")}</h1>
          <div className="flex rounded-xl bg-[#0B1026] p-1">
            {(["PROFICIENCY", "HIGH_SCORE"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`min-h-10 rounded-lg px-4 text-xs font-bold cursor-pointer ${
                  tab === k ? "bg-[#6366F1] text-white" : "text-slate-300"
                }`}
              >
                {k === "PROFICIENCY"
                  ? t("training:reports.tabProficiency")
                  : t("training:reports.tabHighScore")}
              </button>
            ))}
          </div>
        </div>

        {/* Filters: All 6 Curricula & Grades 1-6 */}
        <div className="flex flex-wrap gap-3">
          <select
            value={curriculum}
            onChange={(e) => setCurriculum(e.target.value)}
            aria-label={t("reports:filters.curriculum")}
            className="min-h-11 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
          >
            <option value="ALL">{t("training:reports.allCurricula")}</option>
            <option value="KURIKULUM_MERDEKA">
              {t("reports:studentCard.curricula.KURIKULUM_MERDEKA")}
            </option>
            <option value="SINGAPORE_MOE">
              {t("reports:studentCard.curricula.SINGAPORE_MOE")}
            </option>
            <option value="CAMBRIDGE_0096">
              {t("reports:studentCard.curricula.CAMBRIDGE_0096")}
            </option>
            <option value="CHALLENGING_MATHS">
              {t("reports:studentCard.curricula.CHALLENGING_MATHS")}
            </option>
            <option value="HOTS_WHEEL">
              {t("reports:studentCard.curricula.HOTS_WHEEL")}
            </option>
            <option value="EXPLORER_SERIES">
              {t("reports:studentCard.curricula.EXPLORER_SERIES")}
            </option>
          </select>

          <select
            value={grade}
            onChange={(e) => setGrade(Number(e.target.value))}
            aria-label={t("reports:filters.grade")}
            className="min-h-11 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
          >
            <option value={0}>{t("training:reports.allGrades")}</option>
            {[1, 2, 3, 4, 5, 6].map((g) => (
              <option key={g} value={g}>
                {t("common:common.grade", { grade: g })}
              </option>
            ))}
          </select>

          {isParent && children.length > 1 ? (
            <select
              value={selectedChildId ?? ""}
              onChange={(e) => {
                setChildId(e.target.value);
                setExportStatus(null);
              }}
              aria-label={t("portals:assignments.childLabel")}
              className="min-h-11 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
            >
              {children.map((child) => (
                <option key={child.studentId} value={child.studentId}>
                  {t("portals:assignments.childOption", { name: child.firstName, grade: child.grade })}
                </option>
              ))}
            </select>
          ) : null}

          {canExportPersonal ? (
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <GalaxyButton
                variant="secondary"
                disabled={downloadingCsv}
                onClick={() => void handleExportCsv()}
              >
                <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {downloadingCsv
                  ? t("reports:actions.downloadingCsv")
                  : t("reports:actions.downloadCsv")}
              </GalaxyButton>
              <Link
                to="/$locale/report/print"
                params={{ locale }}
                search={{
                  curriculum,
                  grade,
                  childId: selectedChildId,
                  from: "report",
                }}
                className={galaxyButtonClass("primary", "md")}
              >
                <Printer className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {t("reports:actions.printReportCard")}
              </Link>
            </div>
          ) : null}
        </div>
        {exportStatus && exportStatus.targetId === exportTargetId ? (
          <p
            role={exportStatus.kind === "err" ? "alert" : "status"}
            className={`text-xs font-bold ${
              exportStatus.kind === "err" ? "text-rose-300" : "text-emerald-300"
            }`}
          >
            {exportStatus.msg}
          </p>
        ) : null}
      </GalaxyCard>

      {isParent && childrenQuery.isError ? (
        <p role="alert" className="rounded-xl bg-rose-500/20 px-4 py-2.5 text-sm font-bold text-rose-200">
          {t("reports:actions.loadError")}
        </p>
      ) : isParent && childrenQuery.isSuccess && !selectedChildId ? (
        <p role="status" className="rounded-xl bg-indigo-500/20 px-4 py-2.5 text-sm font-bold text-indigo-200">
          {t("reports:actions.noLinkedChildren")}
        </p>
      ) : profQuery.isError || hsQuery.isError ? (
        <p role="alert" className="rounded-xl bg-rose-500/20 px-4 py-2.5 text-sm font-bold text-rose-200">
          {isParent
            ? t("reports:actions.childMismatch")
            : t("reports:actions.loadError")}
        </p>
      ) : null}

      {tab === "PROFICIENCY" && prof ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <GalaxyCard className="border-emerald-400/40 text-center">
              <p className="text-3xl font-extrabold text-emerald-300 planetlogi-tabular">
                {prof.masteryCount}
              </p>
              <p className="text-xs font-bold text-slate-300">{t("common:proficiency.mastery")}</p>
            </GalaxyCard>
            <GalaxyCard className="border-blue-400/40 text-center">
              <p className="text-3xl font-extrabold text-blue-300 planetlogi-tabular">
                {prof.competentCount}
              </p>
              <p className="text-xs font-bold text-slate-300">{t("common:proficiency.competent")}</p>
            </GalaxyCard>
            <GalaxyCard className="border-amber-400/40 text-center">
              <p className="text-3xl font-extrabold text-amber-300 planetlogi-tabular">
                {prof.beginningCount}
              </p>
              <p className="text-xs font-bold text-slate-300">{t("common:proficiency.beginning")}</p>
            </GalaxyCard>
            <GalaxyCard className="border-slate-500/40 text-center">
              <p className="text-3xl font-extrabold text-slate-300 planetlogi-tabular">
                {Math.max(0, prof.incompleteCount - notPracticedCount)}
              </p>
              <p className="text-xs font-bold text-slate-300">
                {t("common:proficiency.incomplete")}
              </p>
            </GalaxyCard>
            <GalaxyCard className="col-span-2 border-dashed border-slate-500/40 text-center sm:col-span-1">
              <p className="text-3xl font-extrabold text-slate-300 planetlogi-tabular">
                {notPracticedCount}
              </p>
              <p className="text-xs font-bold text-slate-300">
                {t("reports:studentCard.notPracticed")}
              </p>
            </GalaxyCard>
          </div>

          <div className="space-y-5">
            {groupedProf.map((group) => (
              <div key={group.code} className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-400/20 pb-1.5">
                  <h2 className="text-base font-extrabold text-cyan-300">{group.name}</h2>
                  <span className="text-xs font-bold text-slate-300 planetlogi-tabular">
                    {t("training:reports.topicMastered", {
                      mastered: group.mastered,
                      total: group.skills.length,
                    })}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {group.skills.map((sk) => (
                    <GalaxyCard key={sk.code} className="flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-white">{sk.name}</p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                          <ProficiencyPill
                            tier={sk.proficiencyTier}
                            label={t(skillStatusKey(sk))}
                            pct={sk.proficiencyPct}
                          />
                          <span>{t("common:common.grade", { grade: sk.grade })}</span>
                        </div>
                      </div>
                      <Link
                        to="/$locale/training"
                        params={{ locale }}
                        search={buildTrainingSearch({
                          // Without a list track in the filter, Training picks one that has the skill.
                          curriculum:
                            curriculum === "ALL" || curriculum === HOTS_CURRICULUM_CODE
                              ? undefined
                              : curriculum,
                          grade: sk.grade,
                          skill: sk.code,
                        })}
                        className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-[#6366F1] px-3 text-xs font-bold text-white hover:bg-[#5558E6]"
                      >
                        {t("training:reports.practiceNow")}
                      </Link>
                    </GalaxyCard>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {tab === "HIGH_SCORE" && hs ? (
        <div className="space-y-4">
          {(
            [
              ["tier9To10", hs.tier9To10, 3],
              ["tier6To8", hs.tier6To8, 2],
              ["tier4To5", hs.tier4To5, 1],
              ["tier1To3", hs.tier1To3, 0],
              ["practiced", hs.practiced ?? [], null],
              ["unplayed", hs.unplayed, null],
            ] as const
          ).map(([key, list, stars]) => (
            <GalaxyCard key={key} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-white">
                  {t(`training:reports.${key}`)} ({list.length})
                </h2>
                {stars !== null ? (
                  <StarRating
                    stars={stars}
                    label={t("common:a11y.stars", { stars })}
                  />
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {list.map((sk) => (
                  <span
                    key={sk.code}
                    className="rounded-xl border border-indigo-400/20 bg-[#1E2A55] px-3 py-1.5 text-xs font-semibold text-slate-200"
                  >
                    {sk.name}
                    {key === "practiced"
                      ? ` (${t("training:reports.correctOfAttempts", {
                          correct: sk.correctCount,
                          attempts: sk.attemptsCount,
                        })})`
                      : key === "unplayed"
                        ? null
                        : ` (${sk.bestSessionScore}/10)`}
                  </span>
                ))}
              </div>
            </GalaxyCard>
          ))}
        </div>
      ) : null}
    </div>
  );
}
