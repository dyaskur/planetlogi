import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CalendarDays, Download, Flame, Printer } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, ProficiencyPill, galaxyButtonClass } from "@planetlogi/ui";
import { buildCurrentStudentUrl } from "../../../config/portalUrls";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import { triggerCsvDownload } from "../report/downloadCsv";
import { ParentDigestSettingsSection } from "./ParentDigestSettingsSection";
import { ParentSkillInsightsSection } from "./ParentSkillInsightsSection";

export function ParentPortalPage({
  locale,
  onReauthRequired,
}: {
  locale: Locale;
  onReauthRequired?: () => void;
}) {
  const { t } = useTranslation(["portals", "common", "dashboard", "reports"]);
  const studentLoginUrl = buildCurrentStudentUrl(locale, "login");

  // The overview API is parent-only; don't fire a request that can only 403 for students.
  const isParent = useAuthStore((s) => s.user?.role === "PARENT");
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const canAccess = isParent && !sessionExpired;
  const account = useAccountScope();

  // The overview and its stats follow the selected child; empty keeps the server default.
  const [childId, setChildId] = useState<string>("");
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [exportStatus, setExportStatus] = useState<{
    targetId: string;
    kind: "ok" | "err";
    msg: string;
  } | null>(null);
  const childrenQuery = useQuery({
    queryKey: ["profile-children", account],
    queryFn: apiClient.getProfileChildren,
    enabled: canAccess,
  });
  const children =
    canAccess && !childrenQuery.isError ? (childrenQuery.data?.children ?? []) : [];
  const selectedChildId = childId || children[0]?.studentId || "";

  const overviewQuery = useQuery({
    queryKey: ["parent-overview", account, childId, locale],
    queryFn: () => apiClient.getParentOverview(locale, childId || undefined),
    enabled: canAccess,
  });

  // Never flash a previous sibling's overview or cached unvalidated sibling data
  // while switching children, refetching, or after an authorization/network error.
  const childReady =
    canAccess &&
    !childrenQuery.isError &&
    !childrenQuery.isFetching &&
    !overviewQuery.isError &&
    !overviewQuery.isFetching &&
    Boolean(overviewQuery.data) &&
    (!childId || overviewQuery.data?.child.studentId === childId);

  const ov = childReady ? overviewQuery.data : undefined;
  const activeChildId = ov?.child.studentId ?? "";
  const activeChildGrade = ov?.child.grade ?? 0;
  const sectionChildId =
    canAccess && !childrenQuery.isError && !overviewQuery.isError
      ? childId || activeChildId || selectedChildId
      : "";

  const insightsQuery = useQuery({
    queryKey: ["parent-insights", account, activeChildId, activeChildGrade, locale],
    queryFn: () =>
      apiClient.getParentSkillInsights({
        curriculum: "ALL",
        grade: activeChildGrade,
        locale,
        childId: activeChildId || undefined,
      }),
    enabled: childReady && Boolean(activeChildId),
  });

  // Guard against any transient cross-child mismatch, pending validation, or error
  // so stale/cached sibling data never renders.
  const insights =
    childReady &&
    !insightsQuery.isError &&
    !insightsQuery.isFetching &&
    insightsQuery.data &&
    insightsQuery.data.studentId === activeChildId
      ? insightsQuery.data
      : undefined;

  async function handleExportCsv() {
    const targetId = activeChildId;
    setExportStatus(null);
    setDownloadingCsv(true);
    try {
      const result = await apiClient.downloadStudentReportCsv({
        curriculum: "ALL",
        grade: activeChildGrade,
        locale,
        childId: activeChildId || undefined,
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

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white">🛰️ {t("portals:parentPortal.title")}</h1>
          <p className="text-sm text-slate-300">{t("portals:parentPortal.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAccess && ov ? (
            <>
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
                  curriculum: "ALL",
                  grade: activeChildGrade,
                  childId: activeChildId || undefined,
                  from: "parent",
                }}
                className={galaxyButtonClass("primary", "md")}
              >
                <Printer className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {t("reports:actions.printReportCard")}
              </Link>
            </>
          ) : null}
          <Link
            to="/$locale/assignments"
            params={{ locale }}
            className={galaxyButtonClass("gold")}
          >
            {t("portals:parentPortal.quickAssignFocus")} →
          </Link>
          {studentLoginUrl ? (
            <a
              href={studentLoginUrl}
              className={galaxyButtonClass("secondary", "md", "min-h-11")}
            >
              {t("portals:parentLock.openStudentLogin")} →
            </a>
          ) : null}
        </div>
      </GalaxyCard>

      {exportStatus && exportStatus.targetId === activeChildId ? (
        <p
          role={exportStatus.kind === "err" ? "alert" : "status"}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            exportStatus.kind === "err"
              ? "bg-red-500/20 text-red-200"
              : "bg-emerald-500/20 text-emerald-200"
          }`}
        >
          {exportStatus.msg}
        </p>
      ) : null}

      {canAccess && children.length > 1 ? (
        <div className="max-w-xs">
          <label className="block text-xs font-bold text-slate-200" htmlFor="parent-portal-child">
            {t("portals:assignments.childLabel")}
          </label>
          <select
            id="parent-portal-child"
            value={childId || children[0]?.studentId || ""}
            onChange={(e) => {
              setChildId(e.target.value);
              setExportStatus(null);
            }}
            className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
          >
            {children.map((child) => (
              <option key={child.studentId} value={child.studentId}>
                {t("portals:assignments.childOption", { name: child.firstName, grade: child.grade })}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {!isParent ? (
        <GalaxyCard>
          <p className="text-sm font-semibold text-amber-200">{t("portals:parentOnlyNotice")}</p>
        </GalaxyCard>
      ) : sessionExpired ? null : (childrenQuery.isError &&
          childrenQuery.error instanceof ApiError &&
          childrenQuery.error.status === 404) ||
        (overviewQuery.isError &&
          overviewQuery.error instanceof ApiError &&
          overviewQuery.error.status === 404) ? (
        <GalaxyCard className="space-y-3 text-center py-8">
          <h2 className="text-lg font-extrabold text-white">
            {t("portals:parentPortal.noChildrenTitle")}
          </h2>
          <p className="mx-auto max-w-md text-sm text-slate-300">
            {t("portals:parentPortal.noChildrenBody")}
          </p>
          <div className="pt-1">
            <Link
              to="/$locale/profile-settings"
              params={{ locale }}
              className={galaxyButtonClass("primary")}
            >
              {t("portals:parentPortal.noChildrenCta")} →
            </Link>
          </div>
        </GalaxyCard>
      ) : childrenQuery.isError || overviewQuery.isError ? (
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("portals:parentPortal.loadError")}
          </p>
          <GalaxyButton
            variant="secondary"
            onClick={() => {
              if (childrenQuery.isError) void childrenQuery.refetch();
              if (overviewQuery.isError) void overviewQuery.refetch();
            }}
          >
            {t("common:common.retry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : !childReady ? (
        <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
      ) : null}

      {ov ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <GalaxyCard className="text-center">
              <p
                className={`flex items-center justify-center gap-1.5 text-2xl font-extrabold ${
                  ov.streakDays > 0 ? "text-orange-300" : "text-slate-300"
                }`}
              >
                {ov.streakDays > 0 ? (
                  <Flame className="h-5 w-5 text-[#F97316]" aria-hidden="true" />
                ) : (
                  <CalendarDays className="h-5 w-5 text-slate-300" aria-hidden="true" />
                )}
                <span>{t("dashboard:streakDays", { count: ov.streakDays })}</span>
              </p>
              <p className="text-xs text-slate-300">{t("common:nav.streak")}</p>
            </GalaxyCard>
            <GalaxyCard className="text-center">
              <p className="text-2xl font-extrabold text-cyan-300">❄️ {ov.cryoShields}/3</p>
              <p className="text-xs text-slate-300">{t("dashboard:wallet.cryoShields")}</p>
            </GalaxyCard>
            <GalaxyCard className="text-center">
              <p className="text-2xl font-extrabold text-emerald-300">{ov.masteryCount}</p>
              <p className="text-xs text-slate-300">{t("common:proficiency.mastery")}</p>
            </GalaxyCard>
            <GalaxyCard className="text-center">
              <p className="text-2xl font-extrabold text-amber-300">{ov.beginningCount}</p>
              <p className="text-xs text-slate-300">{t("common:proficiency.beginning")}</p>
            </GalaxyCard>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <GalaxyCard className="space-y-3">
              <h2 className="text-base font-extrabold text-emerald-300">
                {t("portals:parentPortal.topStrengths")}
              </h2>
              {ov.strengthSkills.length === 0 ? (
                <p className="text-xs text-slate-400">
                  {t("portals:parentPortal.noStrengths")}
                </p>
              ) : (
                ov.strengthSkills.map((sk) => (
                  <div key={sk.code} className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-white">{sk.name}</span>
                    <ProficiencyPill
                      tier={sk.proficiencyTier}
                      label={t(`common:proficiency.${sk.proficiencyTier.toLowerCase()}`)}
                      pct={sk.proficiencyPct}
                    />
                  </div>
                ))
              )}
            </GalaxyCard>

            <GalaxyCard className="space-y-3">
              <h2 className="text-base font-extrabold text-amber-300">
                {t("portals:parentPortal.focusAreas")}
              </h2>
              {ov.focusSkills.length === 0 ? (
                <p className="text-xs text-slate-400">{t("portals:parentPortal.noFocus")}</p>
              ) : null}
              {ov.focusSkills.map((sk) => (
                <div key={sk.code} className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-white">{sk.name}</span>
                  <ProficiencyPill
                    tier={sk.proficiencyTier}
                    label={t(`common:proficiency.${sk.proficiencyTier.toLowerCase()}`)}
                    pct={sk.proficiencyPct}
                  />
                </div>
              ))}
            </GalaxyCard>
          </div>
        </>
      ) : null}

      {canAccess && ov ? (
        <ParentDigestSettingsSection
          key={`digest-${ov.child.studentId}`}
          child={ov.child}
          onReauthRequired={onReauthRequired}
        />
      ) : null}

      {canAccess && sectionChildId ? (
        <ParentSkillInsightsSection
          key={`insights-${sectionChildId}`}
          insights={insights}
          isPending={!childReady || insightsQuery.isPending || insightsQuery.isFetching}
          isError={childReady && insightsQuery.isError}
          error={insightsQuery.error}
          onRetry={() => void insightsQuery.refetch()}
        />
      ) : null}
    </div>
  );
}
