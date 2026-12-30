import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Lock, Mail, School } from "lucide-react";
import { ApiError, type ProfileBundle } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAccountScope } from "../../../store/authStore";

interface ParentDigestSettingsSectionProps {
  child: ProfileBundle["child"];
  onReauthRequired?: () => void;
}

export function ParentDigestSettingsSection({
  child,
  onReauthRequired,
}: ParentDigestSettingsSectionProps) {
  const { t } = useTranslation(["portals"]);
  const isReauthError = (err: unknown) =>
    err instanceof ApiError &&
    err.status === 403 &&
    /(?:reauthentication|locked)/i.test(err.message);
  const queryClient = useQueryClient();
  const account = useAccountScope();

  const digestQuery = useQuery({
    queryKey: ["parent-digest-prefs", account],
    queryFn: apiClient.getDigestPreferences,
  });

  const bundleQuery = useQuery({
    queryKey: ["profile-bundle", account, child.studentId],
    queryFn: () => apiClient.getProfileBundle(child.studentId),
  });

  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const [localeDraft, setLocaleDraft] = useState<"en" | "id" | null>(null);
  const [digestStatus, setDigestStatus] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const [schoolDraft, setSchoolDraft] = useState<string | null>(null);
  const [gradeDraft, setGradeDraft] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [schoolStatus, setSchoolStatus] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const digestEnabled = enabledDraft ?? digestQuery.data?.enabled ?? false;
  const digestLocale = localeDraft ?? digestQuery.data?.locale ?? "en";
  const digestTimezone = digestQuery.data?.timezone ?? "Asia/Jakarta";

  const isSchoolManaged = Boolean(child.isSchoolManaged);
  const otpEnabled = Boolean(bundleQuery.data?.settings.otpEnabled);
  const schoolName = schoolDraft ?? child.selfReportedSchoolName ?? child.schoolName ?? "";
  const grade = gradeDraft ?? child.grade;

  const saveDigestMutation = useMutation({
    mutationFn: () =>
      apiClient.updateDigestPreferences({
        enabled: digestEnabled,
        channel: "email",
        locale: digestLocale,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["parent-digest-prefs", account], updated);
      setEnabledDraft(null);
      setLocaleDraft(null);
      setDigestStatus({ kind: "ok", msg: t("portals:parentPortal.digest.saved") });
    },
    onError: (err) => {
      if (isReauthError(err)) {
        setDigestStatus({ kind: "err", msg: t("portals:parentLock.reauthRequiredNotice") });
        onReauthRequired?.();
        return;
      }
      setDigestStatus({ kind: "err", msg: t("portals:parentPortal.digest.saveError") });
    },
  });

  const saveSchoolGradeMutation = useMutation({
    mutationFn: () =>
      apiClient.updateChildSchoolGrade(child.studentId, {
        schoolName: schoolName.trim(),
        grade,
        otpCode: otpCode.trim() || undefined,
      }),
    onSuccess: () => {
      setSchoolDraft(null);
      setGradeDraft(null);
      setOtpCode("");
      setSchoolStatus({ kind: "ok", msg: t("portals:parentPortal.schoolGrade.saved") });
      void queryClient.invalidateQueries({ queryKey: ["parent-overview", account] });
      void queryClient.invalidateQueries({ queryKey: ["profile-children", account] });
      void queryClient.invalidateQueries({ queryKey: ["profile-bundle", account] });
    },
    onError: (err) => {
      if (isReauthError(err)) {
        setSchoolStatus({ kind: "err", msg: t("portals:parentLock.reauthRequiredNotice") });
        onReauthRequired?.();
        return;
      }
      const msg =
        err instanceof ApiError && err.status === 403 && isSchoolManaged
          ? t("portals:parentPortal.schoolGrade.lockedNotice")
          : t("portals:parentPortal.schoolGrade.saveError");
      setSchoolStatus({ kind: "err", msg });
    },
  });

  function handleDigestSubmit(e: FormEvent) {
    e.preventDefault();
    setDigestStatus(null);
    saveDigestMutation.mutate();
  }

  function handleSchoolGradeSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSchoolManaged) return;
    setSchoolStatus(null);
    saveSchoolGradeMutation.mutate();
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <GalaxyCard>
        <form onSubmit={handleDigestSubmit} className="space-y-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
              <Mail className="h-4 w-4 text-indigo-300" aria-hidden="true" />
              <span>{t("portals:parentPortal.digest.title")}</span>
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              {t("portals:parentPortal.digest.subtitle")}
            </p>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-indigo-400/20 bg-[#0B1026]/60 px-3 py-2 text-sm text-white">
            <input
              type="checkbox"
              checked={digestEnabled}
              onChange={(e) => setEnabledDraft(e.target.checked)}
              className="h-5 w-5 accent-indigo-500"
            />
            <span className="font-semibold">{t("portals:parentPortal.digest.optInLabel")}</span>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="digest-channel"
                className="block text-xs font-bold text-slate-200"
              >
                {t("portals:parentPortal.digest.channelLabel")}
              </label>
              <select
                id="digest-channel"
                defaultValue="email"
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
              >
                <option value="email">{t("portals:parentPortal.digest.channelEmail")}</option>
                <option value="whatsapp" disabled>
                  {t("portals:parentPortal.digest.channelWhatsapp")}
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="digest-locale"
                className="block text-xs font-bold text-slate-200"
              >
                {t("portals:parentPortal.digest.localeLabel")}
              </label>
              <select
                id="digest-locale"
                value={digestLocale}
                onChange={(e) => setLocaleDraft(e.target.value === "id" ? "id" : "en")}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
              >
                <option value="en">{t("portals:parentPortal.digest.localeEn")}</option>
                <option value="id">{t("portals:parentPortal.digest.localeId")}</option>
              </select>
            </div>
          </div>

          <p className="text-xs text-slate-400">
            {t("portals:parentPortal.digest.scheduleHint", { timezone: digestTimezone })}
          </p>

          <p className="text-xs text-slate-300">
            {t("portals:parentPortal.digest.providerNotice")}
          </p>

          {digestStatus ? (
            <p
              role={digestStatus.kind === "err" ? "alert" : "status"}
              className={`rounded-xl px-3 py-2 text-xs font-bold ${
                digestStatus.kind === "err"
                  ? "bg-red-500/20 text-red-200"
                  : "bg-emerald-500/20 text-emerald-200"
              }`}
            >
              {digestStatus.msg}
            </p>
          ) : null}

          <GalaxyButton
            type="submit"
            variant="secondary"
            className="min-h-11"
            disabled={saveDigestMutation.isPending || digestQuery.isPending}
          >
            {saveDigestMutation.isPending
              ? t("portals:parentPortal.digest.saving")
              : t("portals:parentPortal.digest.save")}
          </GalaxyButton>
        </form>
      </GalaxyCard>

      <GalaxyCard>
        <form onSubmit={handleSchoolGradeSubmit} className="space-y-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
              <School className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              <span>{t("portals:parentPortal.schoolGrade.title")}</span>
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              {t("portals:parentPortal.schoolGrade.subtitle")}
            </p>
          </div>

          {isSchoolManaged ? (
            <div
              role="note"
              className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs font-semibold text-amber-200"
            >
              <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("portals:parentPortal.schoolGrade.lockedNotice")}</span>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="child-school-name"
              className="block text-xs font-bold text-slate-200"
            >
              {t("portals:parentPortal.schoolGrade.schoolLabel")}
            </label>
            <input
              id="child-school-name"
              type="text"
              maxLength={120}
              disabled={isSchoolManaged}
              value={schoolName}
              onChange={(e) => setSchoolDraft(e.target.value)}
              placeholder={t("portals:parentPortal.schoolGrade.schoolPlaceholder")}
              className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="child-grade" className="block text-xs font-bold text-slate-200">
              {t("portals:parentPortal.schoolGrade.gradeLabel")}
            </label>
            <select
              id="child-grade"
              disabled={isSchoolManaged}
              value={grade}
              onChange={(e) => setGradeDraft(Number(e.target.value))}
              className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white disabled:opacity-60"
            >
              {[1, 2, 3, 4, 5, 6].map((g) => (
                <option key={g} value={g}>
                  {t("portals:parentPortal.schoolGrade.gradeOption", { grade: g })}
                </option>
              ))}
            </select>
          </div>

          {!isSchoolManaged && otpEnabled ? (
            <div>
              <label htmlFor="school-grade-otp" className="block text-xs font-bold text-slate-200">
                {t("portals:parentPortal.schoolGrade.otpHint")}
              </label>
              <input
                id="school-grade-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder={t("portals:parentPortal.schoolGrade.otpPlaceholder")}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
              />
            </div>
          ) : null}

          {schoolStatus ? (
            <p
              role={schoolStatus.kind === "err" ? "alert" : "status"}
              className={`rounded-xl px-3 py-2 text-xs font-bold ${
                schoolStatus.kind === "err"
                  ? "bg-red-500/20 text-red-200"
                  : "bg-emerald-500/20 text-emerald-200"
              }`}
            >
              {schoolStatus.msg}
            </p>
          ) : null}

          {!isSchoolManaged ? (
            <GalaxyButton
              type="submit"
              variant="secondary"
              className="min-h-11"
              disabled={saveSchoolGradeMutation.isPending}
            >
              {saveSchoolGradeMutation.isPending
                ? t("portals:parentPortal.schoolGrade.saving")
                : t("portals:parentPortal.schoolGrade.save")}
            </GalaxyButton>
          ) : null}
        </form>
      </GalaxyCard>
    </div>
  );
}
