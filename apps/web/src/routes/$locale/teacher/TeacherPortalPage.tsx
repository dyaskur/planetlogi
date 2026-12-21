import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ClipboardList, Flame, Printer, Upload, Users } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";

export function TeacherPortalPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("teacher-admin");
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.user?.role);
  const account = useAccountScope();

  const [tab, setTab] = useState<"roster" | "heatmap" | "assignments" | "slips">("roster");
  const [selectedClassId, setSelectedClassId] = useState<string>("cls-3a");
  const [csvText, setCsvText] = useState("display_name,grade\nAlya Putri,3\nRizky Pratama,3");
  const [csvReportMsg, setCsvReportMsg] = useState<string | null>(null);
  const [csvIssues, setCsvIssues] = useState<Array<{ row: number; reason: string }>>([]);
  const [bulkTitle, setBulkTitle] = useState("");
  const [bulkDue, setBulkDue] = useState("");
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const [rolloverMsg, setRolloverMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<"import" | "bulk" | "rollover" | null>(null);

  const classesQuery = useQuery({
    queryKey: ["teacher-classes", account, locale],
    queryFn: () => apiClient.getTeacherClasses(),
  });

  const classes = classesQuery.data?.classes ?? [];
  const activeClass = classes.find((c) => c.id === selectedClassId) ?? classes[0];
  const classId = activeClass?.id ?? selectedClassId;

  const heatmapQuery = useQuery({
    queryKey: ["teacher-heatmap", account, classId, locale],
    queryFn: () => apiClient.getTeacherClassHeatmap(classId, locale),
    enabled: Boolean(classId),
  });

  const importMut = useMutation({
    mutationFn: () => apiClient.importTeacherCSV(classId, csvText),
    onMutate: () => { setActionError(null); setCsvReportMsg(null); setCsvIssues([]); },
    onSuccess: (rep) => {
      setCsvReportMsg(
        t("teacher.csvResult", { imported: rep.importedCount, skipped: rep.skippedCount })
      );
      setCsvIssues(rep.issues);
      void qc.invalidateQueries({ queryKey: ["teacher-classes", account] });
      void qc.invalidateQueries({ queryKey: ["teacher-heatmap", account, classId] });
    },
    onError: () => setActionError("import"),
  });

  const bulkMut = useMutation({
    onMutate: () => { setActionError(null); setBulkMsg(null); },
    mutationFn: () => {
      const heatmapSkillCodes = (heatmapQuery.data?.cells ?? [])
        .slice(0, 2)
        .map((cell) => cell.skillCode);
      const fallbackSkills =
        heatmapSkillCodes.length > 0
          ? heatmapSkillCodes
          : [`g${activeClass?.grade ?? 3}_fractions_add`];
      return apiClient.createTeacherBulkAssignment(classId, {
        title: bulkTitle,
        dueDate: bulkDue,
        skillCodes: fallbackSkills,
        questionCount: 10,
      });
    },
    onSuccess: (rec) => {
      setBulkMsg(t("teacher.bulkCreated", { count: rec.assignedCount }));
      void qc.invalidateQueries({ queryKey: ["teacher-heatmap", account, classId] });
    },
    onError: () => setActionError("bulk"),
  });

  const rolloverMut = useMutation({
    mutationFn: () => apiClient.runAnnualRollover(2027),
    onMutate: () => { setActionError(null); setRolloverMsg(null); },
    onSuccess: (res) => {
      setRolloverMsg(
        t("teacher.rolloverDone", {
          year: res.targetYear,
          promoted: res.promotedCount,
          alumni: res.alumniCount,
        })
      );
      void qc.invalidateQueries({ queryKey: ["teacher-classes"] });
      void qc.invalidateQueries({ queryKey: ["teacher-heatmap"] });
    },
    onError: () => setActionError("rollover"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("teacher.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("teacher.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t("teacher.classSwitcher")}
            value={classId}
            disabled={importMut.isPending || bulkMut.isPending}
            onChange={(e) => { setSelectedClassId(e.target.value); setCsvReportMsg(null); setCsvIssues([]); setBulkMsg(null); setActionError(null); }}
            className="min-h-11 rounded-xl border border-indigo-400/35 bg-[#131B3A] px-3.5 text-sm font-bold text-white"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({t("teacher.grade", { grade: c.grade })} • {t("teacher.studentCount", { count: c.students.length })})
              </option>
            ))}
          </select>
          {role === "ADMIN" ? <GalaxyButton
            variant="secondary"
            onClick={() => rolloverMut.mutate()}
            disabled={rolloverMut.isPending}
          >
            {t("teacher.rolloverBtn")}
          </GalaxyButton> : null}
        </div>
      </div>

      <p className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100" role="note">{t("teacher.demoNotice")}</p>
      {actionError || classesQuery.isError || (tab === "heatmap" && heatmapQuery.isError) ? (
        <p role="alert" className="text-sm text-rose-300">{actionError ? t("teacher.actionError") : t("teacher.queryError")}</p>
      ) : null}

      {rolloverMsg ? (
        <div className="rounded-xl bg-emerald-500/20 px-4 py-2.5 text-sm font-bold text-emerald-200">
          {rolloverMsg}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 print:hidden">
        {(
          [
            { id: "roster", label: t("teacher.rosterTab"), icon: Users },
            { id: "heatmap", label: t("teacher.heatmapTab"), icon: Flame },
            { id: "assignments", label: t("teacher.assignmentsTab"), icon: ClipboardList },
            { id: "slips", label: t("teacher.slipsTab"), icon: Printer },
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
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-indigo-400/20 text-xs uppercase text-slate-400">
                  <th className="py-2 pr-3">{t("teacher.studentCol")}</th>
                  <th className="py-2 pr-3">{t("teacher.usernameCol")}</th>
                  <th className="py-2 pr-3">{t("teacher.spCol")}</th>
                  <th className="py-2 text-right">{t("teacher.masteryCol")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-indigo-400/10">
                {(activeClass?.students ?? []).map((st) => (
                  <tr key={st.studentId}>
                    <td className="py-2.5 pr-3 font-bold text-white">
                      {st.displayName} ({st.alumni ? t("teacher.alumni") : t("teacher.grade", { grade: st.grade })})
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-cyan-200">{st.username}</td>
                    <td className="py-2.5 pr-3 text-amber-300 planetlogi-tabular">{st.starPoints} SP</td>
                    <td className="py-2.5 text-right font-bold text-emerald-300 planetlogi-tabular">
                      {st.masteryPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GalaxyCard>

          <GalaxyCard className="space-y-3">
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Upload className="h-5 w-5 text-cyan-300" /> {t("teacher.csvTitle")}
            </h2>
            <p className="text-xs text-slate-300">{t("teacher.csvHint")}</p>
            <textarea
              value={csvText}
              disabled={importMut.isPending}
              onChange={(e) => { setCsvText(e.target.value); setCsvReportMsg(null); setCsvIssues([]); setActionError((current) => current === "import" ? null : current); }}
              rows={5}
              className="w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 font-mono text-xs text-white"
            />
            <GalaxyButton onClick={() => importMut.mutate()} disabled={importMut.isPending || !activeClass}>
              {t("teacher.csvImportBtn")}
            </GalaxyButton>
            {csvReportMsg ? <p className="text-xs font-bold text-emerald-300">{csvReportMsg}</p> : null}
            {csvIssues.length ? (
              <ul className="space-y-1 text-xs text-amber-200" aria-label={t("teacher.csvIssues")}>
                {csvIssues.map((issue, index) => (
                  <li key={`${issue.row}-${index}`}>
                    {t("teacher.csvIssue", { row: issue.row, reason: issue.reason === "display name must be at least 2 characters" ? t("teacher.csvNameError") : issue.reason === "grade must be an integer between 1 and 6" ? t("teacher.csvGradeError") : t("teacher.csvUnknownError") })}
                  </li>
                ))}
              </ul>
            ) : null}
          </GalaxyCard>
        </div>
      ) : null}

      {tab === "heatmap" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {(heatmapQuery.data?.cells ?? []).map((cell) => (
            <GalaxyCard key={cell.skillCode} className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-white">{(() => {
                  const key = cell.skillCode.replace(/^g[1-6]_/, "");
                  return ["number_ops", "fractions", "geometry", "word_hots"].includes(key) ? t(`teacher.skills.${key}`) : cell.skillName;
                })()}</h3>
                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-extrabold ${
                    cell.avgMasteryPct >= 75
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-200"
                  }`}
                >
                  {cell.avgMasteryPct}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#6366F1] to-[#22D3EE]"
                  style={{ width: `${cell.avgMasteryPct}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-slate-300">
                <span>{t("teacher.weakStudents", { count: cell.weakCount })}</span>
                <span>{t("teacher.strongStudents", { count: cell.strongCount })}</span>
              </div>
            </GalaxyCard>
          ))}
        </div>
      ) : null}

      {tab === "assignments" ? (
        <GalaxyCard className="max-w-xl space-y-4">
          <h2 className="text-xl font-extrabold text-white">{t("teacher.createBulkTitle")}</h2>
          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-300">
              {t("teacher.bulkTitleLabel")}
              <input
                type="text"
                value={bulkTitle}
                disabled={bulkMut.isPending}
                onChange={(e) => { setBulkTitle(e.target.value); setBulkMsg(null); setActionError((current) => current === "bulk" ? null : current); }}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
              />
            </label>
            <label className="block text-xs font-bold text-slate-300">
              {t("teacher.bulkDueLabel")}
              <input
                type="date"
                value={bulkDue}
                disabled={bulkMut.isPending}
                onChange={(e) => { setBulkDue(e.target.value); setBulkMsg(null); setActionError((current) => current === "bulk" ? null : current); }}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
              />
            </label>
            <GalaxyButton onClick={() => bulkMut.mutate()} disabled={bulkMut.isPending || !activeClass || !bulkTitle.trim() || !bulkDue}>
              {t("teacher.bulkCreateBtn")}
            </GalaxyButton>
            {bulkMsg ? <p className="text-sm font-bold text-emerald-300">{bulkMsg}</p> : null}
          </div>
        </GalaxyCard>
      ) : null}

      {tab === "slips" ? (
        <div className="space-y-4">
          <GalaxyButton onClick={() => window.print()} className="print:hidden">
            <Printer className="h-4 w-4 mr-1.5" /> {t("teacher.printSlipsBtn")}
          </GalaxyButton>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(activeClass?.students ?? []).map((st) => (
              <div
                key={st.studentId}
                className="rounded-xl border border-dashed border-indigo-400/40 bg-[#131B3A] p-4 text-sm print:border-black print:bg-white print:text-black"
              >
                <p className="font-extrabold">🚀 {t("teacher.slipTitle")}</p>
                <p className="mt-1 font-bold">{st.displayName}</p>
                <p className="text-xs">
                  {t("teacher.usernameCol")}: <strong>{st.username}</strong>
                </p>
                <p className="text-xs">
                  {t("teacher.passwordCol")}: <strong>{st.tempPassword}</strong>
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
