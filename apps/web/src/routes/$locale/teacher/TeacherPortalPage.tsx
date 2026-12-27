import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ClipboardList, Download, Flame, Printer, Upload, Users } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import { triggerCsvDownload } from "../report/downloadCsv";
import { resolveGradeSkills } from "./curriculumSkills";
import {
  reissueStudentCredential,
  runSchoolRollover,
  type ExtendedBulkAssignmentRecord,
  type ExtendedClassroom,
  type ExtendedHeatmapCell,
  type ExtendedStudentRosterItem,
} from "./teacherApi";

export function TeacherPortalPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["teacher-admin", "portals", "reports"]);
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.user?.role);
  const account = useAccountScope();
  const [downloadingClassCsv, setDownloadingClassCsv] = useState(false);
  const [classExportStatus, setClassExportStatus] = useState<{
    targetId: string;
    kind: "ok" | "err";
    msg: string;
  } | null>(null);

  const [tab, setTab] = useState<"roster" | "heatmap" | "assignments" | "slips">("roster");
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [csvText, setCsvText] = useState("display_name,grade\nAlya Putri,3\nRizky Pratama,3");
  const [csvReportMsg, setCsvReportMsg] = useState<string | null>(null);
  const [csvIssues, setCsvIssues] = useState<Array<{ row: number; reason: string }>>([]);
  const [recentSlipsByClass, setRecentSlipsByClass] = useState<
    Record<string, Record<string, ExtendedStudentRosterItem>>
  >({});
  const [bulkTitle, setBulkTitle] = useState("");
  const [bulkDue, setBulkDue] = useState("");
  const [selectedSkillsByClass, setSelectedSkillsByClass] = useState<Record<string, string[]>>({});
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const [rolloverMsg, setRolloverMsg] = useState<string | null>(null);
  const [rolloverErrorMsg, setRolloverErrorMsg] = useState<string | null>(null);
  const [credentialMsg, setCredentialMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<
    "import" | "bulk" | "rollover" | "credential" | null
  >(null);

  const classesQuery = useQuery({
    queryKey: ["teacher-classes", account, locale],
    queryFn: () => apiClient.getTeacherClasses(),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && (err.status === 401 || err.status === 403)) && failureCount < 2,
  });

  const classes = (classesQuery.data?.classes ?? []) as ExtendedClassroom[];
  const activeClass = classes.find((c) => c.id === selectedClassId) ?? classes[0];
  const classId = activeClass?.id ?? "";

  const activeGrade = activeClass?.grade ?? 1;
  const selectionKey = `${classId}:${activeGrade}`;
  const heatmapQuery = useQuery({
    queryKey: ["teacher-heatmap", account, classId, activeGrade, locale],
    queryFn: () => apiClient.getTeacherClassHeatmap(classId, locale),
    enabled: Boolean(classId),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && (err.status === 401 || err.status === 403)) && failureCount < 2,
  });

  const heatmapCells = (heatmapQuery.data?.cells ?? []) as ExtendedHeatmapCell[];
  const deliveredAssignments = (heatmapQuery.data?.assignments ?? []) as ExtendedBulkAssignmentRecord[];
  const availableSkills = resolveGradeSkills(activeGrade, heatmapCells, (key) => t(key));
  const selectedSkills =
    selectedSkillsByClass[selectionKey] ??
    availableSkills.slice(0, 2).map((skill) => skill.skillCode);

  const targetRolloverYear =
    activeClass?.currentCalendarAcademicYear ??
    (activeClass ? activeClass.academicYear + 1 : new Date().getUTCFullYear());

  const recentSlips = recentSlipsByClass[classId] ?? {};
  const hasOneTimeSlips = Object.values(recentSlips).some((st) => Boolean(st.tempPassword));

  const importMut = useMutation({
    mutationFn: () => apiClient.importTeacherCSV(classId, csvText),
    onMutate: () => {
      setActionError(null);
      setCredentialMsg(null);
      setCsvReportMsg(null);
      setCsvIssues([]);
    },
    onSuccess: (rep) => {
      setCsvReportMsg(
        t("teacher-admin:teacher.csvResult", {
          imported: rep.importedCount,
          skipped: rep.skippedCount,
        })
      );
      setCsvIssues(rep.issues);
      if (rep.createdPilots.length > 0) {
        setRecentSlipsByClass((prev) => {
          const nextClass = { ...(prev[classId] ?? {}) };
          for (const pilot of rep.createdPilots as ExtendedStudentRosterItem[]) {
            nextClass[pilot.studentId] = pilot;
          }
          return { ...prev, [classId]: nextClass };
        });
      }
      void qc.invalidateQueries({ queryKey: ["teacher-classes", account] });
      void qc.invalidateQueries({ queryKey: ["teacher-heatmap", account, classId] });
    },
    onError: () => setActionError("import"),
  });

  const reissueCredentialMut = useMutation({
    mutationFn: (studentId: string) => reissueStudentCredential(classId, studentId),
    onMutate: () => {
      setActionError(null);
      setCredentialMsg(null);
    },
    onSuccess: (res) => {
      setRecentSlipsByClass((prev) => {
        const nextClass = { ...(prev[classId] ?? {}) };
        nextClass[res.studentId] = {
          studentId: res.studentId,
          username: res.username,
          tempPassword: res.tempPassword,
          displayName: res.displayName,
          maskedName: res.maskedName,
          grade: res.grade,
          alumni: res.alumni,
          starPoints: 0,
          masteryPct: 0,
          accountProvisioned: res.accountProvisioned,
        };
        return { ...prev, [classId]: nextClass };
      });
      setCredentialMsg(
        t("portals:teacherPortal.reissueCredentialSuccess", { name: res.displayName })
      );
      setTab("slips");
      void qc.invalidateQueries({ queryKey: ["teacher-classes", account] });
    },
    onError: () => setActionError("credential"),
  });

  const bulkMut = useMutation({
    onMutate: () => {
      setActionError(null);
      setBulkMsg(null);
    },
    mutationFn: () =>
      apiClient.createTeacherBulkAssignment(classId, {
        title: bulkTitle.trim(),
        dueDate: bulkDue,
        skillCodes: selectedSkills,
        questionCount: 10,
      }),
    onSuccess: (rec) => {
      setBulkMsg(t("teacher-admin:teacher.bulkCreated", { count: rec.assignedCount }));
      void qc.invalidateQueries({ queryKey: ["teacher-heatmap", account, classId] });
    },
    onError: () => setActionError("bulk"),
  });

  const rolloverMut = useMutation({
    mutationFn: () =>
      runSchoolRollover({
        ...(activeClass?.schoolId ? { schoolId: activeClass.schoolId } : {}),
        academicYear: targetRolloverYear,
      }),
    onMutate: () => {
      setActionError(null);
      setRolloverMsg(null);
      setRolloverErrorMsg(null);
    },
    onSuccess: (res) => {
      if (res.alreadyRan) {
        setRolloverMsg(
          t("portals:teacherPortal.rolloverAlreadyRan", {
            year: res.targetYear,
            school: res.schoolName ?? activeClass?.schoolName ?? "",
            promoted: res.promotedCount,
            alumni: res.alumniCount,
          })
        );
      } else {
        setRolloverMsg(
          t("teacher-admin:teacher.rolloverDone", {
            year: res.targetYear,
            promoted: res.promotedCount,
            alumni: res.alumniCount,
          })
        );
      }
      void qc.invalidateQueries({ queryKey: ["teacher-classes"] });
      void qc.invalidateQueries({ queryKey: ["teacher-heatmap"] });
    },
    onError: (err) => {
      setActionError("rollover");
      if (err instanceof ApiError && err.status === 409) {
        setRolloverErrorMsg(
          t("portals:teacherPortal.rolloverNotDue", { year: targetRolloverYear })
        );
      } else {
        setRolloverErrorMsg(null);
      }
    },
  });

  function toggleSkill(skillCode: string) {
    if (!classId) return;
    setBulkMsg(null);
    setActionError((current) => (current === "bulk" ? null : current));
    setSelectedSkillsByClass((prev) => {
      const current =
        prev[selectionKey] ?? availableSkills.slice(0, 2).map((skill) => skill.skillCode);
      const next = current.includes(skillCode)
        ? current.filter((code) => code !== skillCode)
        : [...current, skillCode];
      return { ...prev, [selectionKey]: next };
    });
  }

  function resolveCsvIssueReason(reason: string): string {
    if (reason === "display name must be at least 2 characters") {
      return t("teacher-admin:teacher.csvNameError");
    }
    if (reason === "display name must be 80 characters or fewer") {
      return t("teacher-admin:teacher.csvNameMaxError");
    }
    if (reason === "grade must be an integer between 1 and 6") {
      return t("teacher-admin:teacher.csvGradeError");
    }
    if (reason === "preferred locale must be en or id") {
      return t("portals:teacherPortal.csvLocaleError");
    }
    return t("teacher-admin:teacher.csvUnknownError");
  }

  const canRunRollover = role === "ADMIN" || role === "SCHOOL_ADMIN";

  async function handleExportClassCsv() {
    if (!activeClass) return;
    const targetId = activeClass.id;
    setClassExportStatus(null);
    setDownloadingClassCsv(true);
    try {
      const result = await apiClient.downloadClassReportCsv(
        targetId,
        locale,
        activeClass.grade
      );
      triggerCsvDownload(result);
      setClassExportStatus({ targetId, kind: "ok", msg: t("reports:actions.csvReady") });
    } catch (err) {
      const msg =
        err instanceof ApiError && (err.status === 401 || err.status === 403)
          ? t("reports:actions.unauthorized")
          : t("reports:actions.exportError");
      setClassExportStatus({ targetId, kind: "err", msg });
    } finally {
      setDownloadingClassCsv(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("teacher-admin:teacher.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("teacher-admin:teacher.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t("teacher-admin:teacher.classSwitcher")}
            value={classId}
            disabled={importMut.isPending || bulkMut.isPending || classes.length === 0}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setCsvReportMsg(null);
              setCsvIssues([]);
              setBulkMsg(null);
              setRolloverMsg(null);
              setRolloverErrorMsg(null);
              setCredentialMsg(null);
              setClassExportStatus(null);
              setActionError(null);
            }}
            className="min-h-11 rounded-xl border border-indigo-400/35 bg-[#131B3A] px-3.5 text-sm font-bold text-white"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({t("teacher-admin:teacher.grade", { grade: c.grade })} •{" "}
                {t("teacher-admin:teacher.studentCount", { count: c.students.length })})
              </option>
            ))}
          </select>
          {activeClass ? (
            <>
              <GalaxyButton
                variant="secondary"
                disabled={downloadingClassCsv}
                onClick={() => void handleExportClassCsv()}
              >
                <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {downloadingClassCsv
                  ? t("reports:actions.downloadingCsv")
                  : t("reports:actions.exportClassCsv")}
              </GalaxyButton>
              <Link
                to="/$locale/teacher/classes/$classId/report/print"
                params={{ locale, classId: activeClass.id }}
                className={galaxyButtonClass("primary", "md")}
              >
                <Printer className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {t("reports:actions.printClassReport")}
              </Link>
            </>
          ) : null}
          {canRunRollover && activeClass ? (
            <GalaxyButton
              variant="secondary"
              onClick={() => rolloverMut.mutate()}
              disabled={rolloverMut.isPending}
            >
              {activeClass.schoolName
                ? t("portals:teacherPortal.rolloverBtnScoped", {
                    year: targetRolloverYear,
                    school: activeClass.schoolName,
                  })
                : t("teacher-admin:teacher.rolloverBtn")}
            </GalaxyButton>
          ) : null}
        </div>
      </div>

      {activeClass?.schoolName ? (
        <div className="rounded-xl border border-indigo-400/30 bg-[#131B3A]/80 px-4 py-3 text-sm text-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="font-bold text-white">
              {t("portals:teacherPortal.scopeSummary", {
                school: activeClass.schoolName,
                year: activeClass.academicYear,
              })}
            </p>
            {activeClass.rolloverMonth && activeClass.rolloverDay && activeClass.nextRolloverDate ? (
              <p className="text-xs text-cyan-200">
                {t("portals:teacherPortal.rolloverSchedule", {
                  month: String(activeClass.rolloverMonth).padStart(2, "0"),
                  day: String(activeClass.rolloverDay).padStart(2, "0"),
                  timezone: activeClass.timezone ?? "Asia/Jakarta",
                  nextDate: activeClass.nextRolloverDate,
                })}
              </p>
            ) : null}
          </div>
          {activeClass.rolloverEligible ? (
            <span className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-xs font-extrabold text-amber-200">
              {t("portals:teacherPortal.rolloverEligibleBadge")}
            </span>
          ) : null}
        </div>
      ) : null}

      {!classesQuery.isLoading && !classesQuery.isError && classes.length === 0 ? (
        <GalaxyCard>
          <p className="text-sm text-slate-300">{t("portals:teacherPortal.noClassesAssigned")}</p>
        </GalaxyCard>
      ) : null}

      {actionError || classesQuery.isError || (tab === "heatmap" && heatmapQuery.isError) ? (
        <p role="alert" className="text-sm text-rose-300">
          {actionError === "rollover" && rolloverErrorMsg
            ? rolloverErrorMsg
            : actionError === "credential"
              ? t("portals:teacherPortal.reissueCredentialError")
              : actionError
                ? t("teacher-admin:teacher.actionError")
                : t("teacher-admin:teacher.queryError")}
        </p>
      ) : null}

      {classExportStatus && classExportStatus.targetId === classId ? (
        <div
          role={classExportStatus.kind === "err" ? "alert" : "status"}
          className={`rounded-xl px-4 py-2.5 text-sm font-bold ${
            classExportStatus.kind === "err"
              ? "bg-rose-500/20 text-rose-200"
              : "bg-emerald-500/20 text-emerald-200"
          }`}
        >
          {classExportStatus.msg}
        </div>
      ) : null}

      {rolloverMsg ? (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/20 px-4 py-2.5 text-sm font-bold text-emerald-200"
        >
          {rolloverMsg}
        </div>
      ) : null}

      {credentialMsg ? (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/20 px-4 py-2.5 text-sm font-bold text-emerald-200"
        >
          {credentialMsg}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 print:hidden">
        {(
          [
            { id: "roster", label: t("teacher-admin:teacher.rosterTab"), icon: Users },
            { id: "heatmap", label: t("teacher-admin:teacher.heatmapTab"), icon: Flame },
            { id: "assignments", label: t("teacher-admin:teacher.assignmentsTab"), icon: ClipboardList },
            { id: "slips", label: t("teacher-admin:teacher.slipsTab"), icon: Printer },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold cursor-pointer ${
                tab === item.id ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "roster" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <GalaxyCard className="lg:col-span-2 overflow-x-auto">
            {classesQuery.isError ? (
              <p className="py-4 text-sm text-rose-300">{t("teacher-admin:teacher.queryError")}</p>
            ) : (activeClass?.students ?? []).length === 0 ? (
              <p className="py-4 text-sm text-slate-300">{t("portals:teacherPortal.emptyRoster")}</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-indigo-400/20 text-xs uppercase text-slate-400">
                    <th className="py-2 pr-3">{t("teacher-admin:teacher.studentCol")}</th>
                    <th className="py-2 pr-3">{t("teacher-admin:teacher.usernameCol")}</th>
                    <th className="py-2 pr-3">{t("teacher-admin:teacher.spCol")}</th>
                    <th className="py-2 pr-3 text-right">{t("teacher-admin:teacher.masteryCol")}</th>
                    <th className="py-2 text-right">{t("portals:teacherPortal.credentialsCol")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-indigo-400/10">
                  {(activeClass?.students ?? []).map((st) => (
                    <tr key={st.studentId}>
                      <td className="py-2.5 pr-3 font-bold text-white">
                        <div>
                          {st.displayName} (
                          {st.alumni
                            ? t("teacher-admin:teacher.alumni")
                            : t("teacher-admin:teacher.grade", { grade: st.grade })}
                          )
                        </div>
                        <span
                          className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            st.accountProvisioned
                              ? "bg-emerald-500/20 text-emerald-200"
                              : "bg-slate-600/30 text-slate-300"
                          }`}
                        >
                          {st.accountProvisioned
                            ? t("portals:teacherPortal.accountActiveBadge")
                            : t("portals:teacherPortal.accountDemoBadge")}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-cyan-200">{st.username}</td>
                      <td className="py-2.5 pr-3 text-amber-300 planetlogi-tabular">
                        {st.starPoints} SP
                      </td>
                      <td className="py-2.5 pr-3 text-right font-bold text-emerald-300 planetlogi-tabular">
                        {st.masteryPct}%
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => reissueCredentialMut.mutate(st.studentId)}
                          disabled={reissueCredentialMut.isPending || !st.accountProvisioned}
                          aria-label={t("portals:teacherPortal.reissueCredentialFor", {
                            name: st.displayName,
                          })}
                          className="min-h-11 rounded-xl border border-cyan-400/40 bg-[#1E2A55] px-3 text-xs font-bold text-cyan-100 hover:bg-[#283668] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                        >
                          {t("portals:teacherPortal.reissueCredentialBtn")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </GalaxyCard>

          <GalaxyCard className="space-y-3">
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Upload className="h-5 w-5 text-cyan-300" /> {t("teacher-admin:teacher.csvTitle")}
            </h2>
            <p className="text-xs text-slate-300">{t("teacher-admin:teacher.csvHint")}</p>
            <textarea
              value={csvText}
              disabled={importMut.isPending}
              onChange={(e) => {
                setCsvText(e.target.value);
                setCsvReportMsg(null);
                setCsvIssues([]);
                setActionError((current) => (current === "import" ? null : current));
              }}
              rows={5}
              className="w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 font-mono text-xs text-white"
            />
            <GalaxyButton
              onClick={() => importMut.mutate()}
              disabled={importMut.isPending || !activeClass}
            >
              {t("teacher-admin:teacher.csvImportBtn")}
            </GalaxyButton>
            {csvReportMsg ? <p className="text-xs font-bold text-emerald-300">{csvReportMsg}</p> : null}
            {csvIssues.length ? (
              <ul
                className="space-y-1 text-xs text-amber-200"
                aria-label={t("teacher-admin:teacher.csvIssues")}
              >
                {csvIssues.map((issue, index) => (
                  <li key={`${issue.row}-${index}`}>
                    {t("teacher-admin:teacher.csvIssue", {
                      row: issue.row,
                      reason: resolveCsvIssueReason(issue.reason),
                    })}
                  </li>
                ))}
              </ul>
            ) : null}
          </GalaxyCard>
        </div>
      ) : null}

      {tab === "heatmap" ? (
        heatmapCells.length === 0 && !heatmapQuery.isLoading ? (
          <GalaxyCard>
            <p className="text-sm text-slate-300">{t("portals:teacherPortal.emptyHeatmap")}</p>
          </GalaxyCard>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {heatmapCells.map((cell) => {
              const totalStudents = cell.studentCount ?? activeClass?.students.length ?? 0;
              const attempted = cell.attemptedCount ?? 0;
              const isStruggling = attempted > 0 && cell.weakCount / attempted > 0.4;
              return (
                <GalaxyCard
                  key={cell.skillCode}
                  className={`space-y-2 ${isStruggling ? "border-amber-400/50" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-white">{cell.skillName}</h3>
                      <p className="text-xs text-slate-400 font-mono">{cell.skillCode}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-extrabold ${
                        attempted === 0
                          ? "bg-slate-700/60 text-slate-200"
                          : cell.avgMasteryPct >= 75
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {attempted === 0
                        ? t("portals:teacherPortal.noAttemptsYet")
                        : `${cell.avgMasteryPct}%`}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#6366F1] to-[#22D3EE]"
                      style={{ width: `${attempted === 0 ? 0 : cell.avgMasteryPct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <span>
                      {t("portals:teacherPortal.attemptedSummary", {
                        attempted,
                        total: totalStudents,
                      })}
                    </span>
                    {isStruggling ? (
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 font-bold text-amber-200">
                        {t("portals:teacherPortal.focusAlert")}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>{t("teacher-admin:teacher.weakStudents", { count: cell.weakCount })}</span>
                    <span>{t("teacher-admin:teacher.strongStudents", { count: cell.strongCount })}</span>
                  </div>
                </GalaxyCard>
              );
            })}
          </div>
        )
      ) : null}

      {tab === "assignments" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <GalaxyCard className="space-y-4">
            <h2 className="text-xl font-extrabold text-white">
              {t("teacher-admin:teacher.createBulkTitle")}
            </h2>
            <div className="space-y-3">
              <label className="block text-xs font-bold text-slate-300">
                {t("teacher-admin:teacher.bulkTitleLabel")}
                <input
                  type="text"
                  value={bulkTitle}
                  disabled={bulkMut.isPending}
                  onChange={(e) => {
                    setBulkTitle(e.target.value);
                    setBulkMsg(null);
                    setActionError((current) => (current === "bulk" ? null : current));
                  }}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <label className="block text-xs font-bold text-slate-300">
                {t("teacher-admin:teacher.bulkDueLabel")}
                <input
                  type="date"
                  value={bulkDue}
                  disabled={bulkMut.isPending}
                  onChange={(e) => {
                    setBulkDue(e.target.value);
                    setBulkMsg(null);
                    setActionError((current) => (current === "bulk" ? null : current));
                  }}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <fieldset className="space-y-2">
                <legend className="text-xs font-bold text-slate-300">
                  {t("portals:teacherPortal.selectSkillsLabel", { grade: activeGrade })}
                </legend>
                <p className="text-xs text-slate-400">
                  {t("portals:teacherPortal.selectSkillsHint")}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {availableSkills.map((skill) => {
                    const checked = selectedSkills.includes(skill.skillCode);
                    return (
                      <label
                        key={skill.skillCode}
                        className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer ${
                          checked
                            ? "border-cyan-400/60 bg-indigo-500/20 text-white"
                            : "border-indigo-400/20 bg-[#0B1026] text-slate-300"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={bulkMut.isPending}
                          onChange={() => toggleSkill(skill.skillCode)}
                          className="h-4 w-4 accent-cyan-400"
                        />
                        <span className="min-w-0">
                          <span className="block font-semibold">{skill.label}</span>
                          <span className="block font-mono text-[10px] text-slate-400">
                            {skill.skillCode}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {selectedSkills.length === 0 ? (
                  <p className="text-xs font-semibold text-amber-200">
                    {t("portals:teacherPortal.selectAtLeastOneSkill")}
                  </p>
                ) : null}
              </fieldset>
              <GalaxyButton
                onClick={() => bulkMut.mutate()}
                disabled={
                  bulkMut.isPending ||
                  !activeClass ||
                  !bulkTitle.trim() ||
                  !bulkDue ||
                  selectedSkills.length === 0
                }
              >
                {t("teacher-admin:teacher.bulkCreateBtn")}
              </GalaxyButton>
              {bulkMsg ? <p className="text-sm font-bold text-emerald-300">{bulkMsg}</p> : null}
            </div>
          </GalaxyCard>

          <GalaxyCard className="space-y-4">
            <h2 className="text-xl font-extrabold text-white">
              {t("portals:teacherPortal.deliveredAssignmentsTitle")}
            </h2>
            {deliveredAssignments.length === 0 ? (
              <p className="text-sm text-slate-300">{t("portals:teacherPortal.noAssignmentsYet")}</p>
            ) : (
              <ul className="space-y-3">
                {deliveredAssignments.map((rec) => (
                  <li
                    key={rec.id}
                    className="rounded-xl border border-indigo-400/20 bg-[#0B1026] p-3.5 text-sm space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-white">{rec.title}</p>
                      <span className="rounded-lg bg-cyan-500/20 px-2 py-0.5 text-xs font-bold text-cyan-200 planetlogi-tabular">
                        {t("portals:teacherPortal.completionProgress", {
                          completed: rec.completedCount ?? 0,
                          assigned: rec.assignedCount,
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      {t("portals:assignments.dueLabel", { date: rec.dueDate })} •{" "}
                      {t("portals:teacherPortal.questionCountLabel", { count: rec.questionCount })}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {rec.skillCodes.map((code) => (
                        <span
                          key={code}
                          className="rounded bg-[#1E2A55] px-2 py-0.5 font-mono text-[11px] text-cyan-200"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </GalaxyCard>
        </div>
      ) : null}

      {tab === "slips" ? (
        <div className="space-y-4">
          {hasOneTimeSlips ? (
            <p
              role="note"
              className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100 print:hidden"
            >
              {t("portals:teacherPortal.tempPasswordOnceNotice")}
            </p>
          ) : null}
          <GalaxyButton onClick={() => window.print()} className="print:hidden">
            <Printer className="h-4 w-4 mr-1.5" /> {t("teacher-admin:teacher.printSlipsBtn")}
          </GalaxyButton>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(activeClass?.students ?? []).map((st) => {
              const oneTimePassword = st.tempPassword || recentSlips[st.studentId]?.tempPassword || "";
              return (
                <div
                  key={st.studentId}
                  className="rounded-xl border border-dashed border-indigo-400/40 bg-[#131B3A] p-4 text-sm print:border-black print:bg-white print:text-black"
                >
                  <p className="font-extrabold">🚀 {t("teacher-admin:teacher.slipTitle")}</p>
                  <p className="mt-1 font-bold">{st.displayName}</p>
                  <p className="text-xs">
                    {t("teacher-admin:teacher.usernameCol")}: <strong>{st.username}</strong>
                  </p>
                  {oneTimePassword ? (
                    <p className="text-xs">
                      {t("teacher-admin:teacher.passwordCol")}:{" "}
                      <strong className="font-mono">{oneTimePassword}</strong>
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-300 print:text-slate-700">
                      {t("portals:teacherPortal.passwordHiddenNotice")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
