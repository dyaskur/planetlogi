import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { KeyRound, ShieldCheck, UserPlus } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import { formatClockTime, type Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { ThemeSwitcher } from "../../../components/theme/ThemeSwitcher";
import { setAppLocale } from "../../../i18n/init";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { ConsentField } from "../../../components/privacy/ConsentField";
import { PRIVACY_NOTICE_VERSION } from "../../../config/privacyNotice";

export function ProfileSettingsPage({
  locale,
  onReauthRequired,
}: {
  locale: Locale;
  onReauthRequired?: () => void;
}) {
  const { t } = useTranslation(["portals", "common", "auth"]);
  const isReauthError = (err: unknown) =>
    err instanceof ApiError &&
    err.status === 403 &&
    /(?:reauthentication|locked)/i.test(err.message);
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id ?? "guest");
  // Saving family settings is parent-only on the API (students get 403).
  const isParent = useAuthStore((s) => s.user?.role === "PARENT");
  const role = useAuthStore((s) => s.user?.role);

  // Settings apply per child; empty keeps the server default (first linked child).
  const [childId, setChildId] = useState("");
  const childrenQuery = useQuery({
    queryKey: ["profile-children", userId],
    queryFn: apiClient.getProfileChildren,
    enabled: isParent,
  });
  const children = childrenQuery.data?.children ?? [];

  const bundleQuery = useQuery({
    queryKey: ["profile-bundle", userId, childId],
    queryFn: () => apiClient.getProfileBundle(childId || undefined),
  });

  const reminderQuery = useQuery({
    queryKey: ["profile-reminder", userId],
    staleTime: 0,
    queryFn: () => apiClient.getStreakStatus(),
    enabled: role === "STUDENT",
  });

  const bundle = bundleQuery.data;
  const [otpDraft, setOtpDraft] = useState<boolean | null>(null);
  const [langDraft, setLangDraft] = useState<"en" | "id" | null>(null);
  const [brainCapDraft, setBrainCapDraft] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  // Add Child form state (Parent only)
  const [newChildName, setNewChildName] = useState("");
  const [newChildLoginId, setNewChildLoginId] = useState("");
  const [newChildPassword, setNewChildPassword] = useState("");
  const [newChildGrade, setNewChildGrade] = useState(1);
  const [newChildConsent, setNewChildConsent] = useState(false);
  const [addChildStatus, setAddChildStatus] = useState<{
    kind: "ok" | "err";
    msg: string;
  } | null>(null);

  // Reset Child Password form state (Parent only)
  const [resetChildPw, setResetChildPw] = useState("");
  const [resetChildOtp, setResetChildOtp] = useState("");
  const [resetChildStatus, setResetChildStatus] = useState<{
    kind: "ok" | "err";
    msg: string;
  } | null>(null);

  const noLinkedChildren =
    isParent &&
    bundleQuery.isError &&
    bundleQuery.error instanceof ApiError &&
    bundleQuery.error.status === 404;

  const activeChildId = childId || bundle?.child.studentId || children[0]?.studentId || "";

  const otpEnabled = otpDraft ?? bundle?.settings.otpEnabled ?? false;
  const lang = langDraft ?? bundle?.settings.language ?? locale;
  const brainCap = brainCapDraft ?? bundle?.settings.brainGalaxyDailyCapMin ?? 25;
  // A code is needed while OTP is on, and also to turn it on (proves codes can be received,
  // so enabling can never lock the parent out).
  const otpRequired = (bundle?.settings.otpEnabled ?? false) || otpEnabled;

  const otpMutation = useMutation({
    mutationFn: () => apiClient.requestParentOTP(),
    onSuccess: (res) => {
      setOtpNotice(
        res.devCode
          ? t("portals:profile.otpDevHint", { code: res.devCode })
          : t("portals:profile.otpCodeSent")
      );
      setSaveError(null);
    },
    onError: () => setSaveError(t("portals:profile.otpSendError")),
  });

  // Send only the fields the parent changed, so a save never rewrites settings another device
  // changed meanwhile. The account travels with the request (not the hook closure, which
  // TanStack Query refreshes on re-render) so a late response cannot land in another account.
  const updateMutation = useMutation({
    mutationFn: (vars: { account: string }) =>
      apiClient
        .updateProfileSettings({
          ...(childId ? { childId } : {}),
          ...(otpDraft !== null ? { otpEnabled: otpDraft } : {}),
          ...(langDraft !== null ? { language: langDraft } : {}),
          ...(brainCapDraft !== null ? { brainGalaxyDailyCapMin: brainCapDraft } : {}),
          otpCode: otpCode.trim() || undefined,
        })
        .then((updated) => ({ updated, account: vars.account })),
    onSuccess: async ({ updated, account: requestAccount }) => {
      queryClient.setQueryData(["profile-bundle", requestAccount, childId], updated);
      if (useAuthStore.getState().user?.id !== requestAccount) return;
      setOtpDraft(null);
      setLangDraft(null);
      setBrainCapDraft(null);
      setOtpCode("");
      setOtpNotice(null);
      setSaveError(null);
      await setAppLocale(updated.settings.language);
      setSavedToast(true);
    },
    onError: (err) => {
      setSavedToast(false);
      if (isReauthError(err)) {
        setSaveError(t("portals:parentLock.reauthRequiredNotice"));
        onReauthRequired?.();
      } else {
        setSaveError(t("portals:profile.saveError"));
      }
    },
  });

  const addChildMutation = useMutation({
    mutationFn: () =>
      apiClient.createProfileChild({
        firstName: newChildName.trim(),
        loginId: newChildLoginId.trim(),
        password: newChildPassword,
        grade: newChildGrade,
        language: locale,
        parentalConsentAccepted: newChildConsent,
        privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
        privacyNoticeLocale: locale,
      }),
    onSuccess: (res) => {
      setNewChildName("");
      setNewChildLoginId("");
      setNewChildPassword("");
      setNewChildGrade(1);
      setNewChildConsent(false);
      setChildId(res.child.studentId);
      setAddChildStatus({ kind: "ok", msg: t("portals:profile.addChildSuccess") });
      void queryClient.invalidateQueries({ queryKey: ["profile-children", userId] });
      void queryClient.invalidateQueries({ queryKey: ["profile-bundle", userId] });
    },
    onError: (err) => {
      if (isReauthError(err)) {
        setAddChildStatus({ kind: "err", msg: t("portals:parentLock.reauthRequiredNotice") });
        onReauthRequired?.();
      } else if (err instanceof ApiError && err.status === 412) {
        setAddChildStatus({ kind: "err", msg: t("auth:consent.outdated") });
      } else if (err instanceof ApiError && err.status === 409) {
        setAddChildStatus({ kind: "err", msg: t("portals:profile.addChildConflict") });
      } else {
        setAddChildStatus({ kind: "err", msg: t("portals:profile.addChildError") });
      }
    },
  });

  const resetChildPwMutation = useMutation({
    mutationFn: () =>
      apiClient.resetChildPassword(activeChildId, {
        newPassword: resetChildPw,
        otpCode: resetChildOtp.trim() || undefined,
      }),
    onSuccess: () => {
      setResetChildPw("");
      setResetChildOtp("");
      setResetChildStatus({ kind: "ok", msg: t("portals:profile.resetChildPwSuccess") });
    },
    onError: (err) => {
      if (isReauthError(err)) {
        setResetChildStatus({ kind: "err", msg: t("portals:parentLock.reauthRequiredNotice") });
        onReauthRequired?.();
      } else {
        setResetChildStatus({ kind: "err", msg: t("portals:profile.resetChildPwError") });
      }
    },
  });

  function handleAddChildSubmit(e: FormEvent) {
    e.preventDefault();
    if (!newChildConsent) {
      setAddChildStatus({ kind: "err", msg: t("auth:consent.required") });
      return;
    }
    setAddChildStatus(null);
    addChildMutation.mutate();
  }

  function handleResetChildPwSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeChildId) return;
    setResetChildStatus(null);
    resetChildPwMutation.mutate();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-white">⚙️ {t("portals:profile.title")}</h1>
        {isParent ? (
          <Link
            to="/$locale/parent"
            params={{ locale }}
            className={galaxyButtonClass("gold")}
          >
            {t("portals:profile.openParentPortal")} →
          </Link>
        ) : role === "STUDENT" ? (
          <p className="max-w-md text-sm font-semibold text-amber-200">
            {t("portals:profile.parentPortalGuidance")}
          </p>
        ) : null}
      </div>

      {noLinkedChildren ? (
        <GalaxyCard className="border-cyan-400/30 text-sm text-cyan-100">
          {t("portals:profile.noChildrenYet")}
        </GalaxyCard>
      ) : bundleQuery.isError ? (
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("portals:profile.loadError")}
          </p>
          <GalaxyButton variant="secondary" onClick={() => void bundleQuery.refetch()}>
            {t("common:common.retry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : bundleQuery.isPending ? (
        <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
      ) : null}

      {bundle ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <GalaxyCard className="space-y-2">
            <h2 className="text-sm font-bold uppercase text-cyan-300">
              {t("portals:profile.parentCard")}
            </h2>
            <p className="text-lg font-extrabold text-white">{bundle.parent.name}</p>
            <p className="text-xs text-slate-300">{bundle.parent.maskedEmail}</p>
            <p className="text-xs text-slate-300">{bundle.parent.maskedPhone}</p>
          </GalaxyCard>

          <GalaxyCard className="space-y-2">
            <h2 className="text-sm font-bold uppercase text-amber-300">
              {t("portals:profile.childCard")}
            </h2>
            {isParent && children.length > 1 ? (
              <div>
                <label className="block text-xs font-bold text-slate-200" htmlFor="settings-child">
                  {t("portals:assignments.childLabel")}
                </label>
                <select
                  id="settings-child"
                  value={childId || children[0]?.studentId || ""}
                  onChange={(e) => setChildId(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
                >
                  {children.map((child) => (
                    <option key={child.studentId} value={child.studentId}>
                      {t("portals:assignments.childOption", {
                        name: child.firstName,
                        grade: child.grade,
                      })}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <p className="text-lg font-extrabold text-white">
              {bundle.child.firstName} • {t("common:common.grade", { grade: bundle.child.grade })}
            </p>
            {bundle.child.loginId ? (
              <p className="text-xs text-slate-300">
                {t("portals:profile.childLoginIdLabel")}:{" "}
                <span className="font-mono text-cyan-200">{bundle.child.loginId}</span>
              </p>
            ) : null}
            <p className="text-xs text-slate-300">
              {t("portals:profile.schoolLabel")}: {bundle.child.schoolName}
            </p>
            <p className="rounded-lg bg-[#1E2A55] px-2.5 py-1.5 text-xs text-cyan-200">
              {t("portals:profile.promotionNote", { date: bundle.child.nextPromotionDate })}
            </p>
          </GalaxyCard>
        </div>
      ) : null}

      <GalaxyCard className="space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-white">
            {t("portals:profile.settingsCard")}
          </h2>
        </div>

        {isParent ? <>
        <label className="flex min-h-12 items-start gap-3 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/70 p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={otpEnabled}
            onChange={(e) => setOtpDraft(e.target.checked)}
            className="mt-1"
          />
          <div>
            <p className="text-sm font-bold text-white">{t("portals:profile.otpToggle")}</p>
            <p className="text-xs text-slate-300">{t("portals:profile.otpHelp")}</p>
          </div>
        </label>

        {otpRequired ? (
          <div className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3">
            <label className="block text-xs font-bold text-slate-200">
              {t("portals:profile.otpCodeLabel")}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                placeholder={t("portals:profile.otpCodePlaceholder")}
                className="min-h-11 w-40 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm tracking-widest text-white"
              />
              <GalaxyButton
                variant="secondary"
                disabled={otpMutation.isPending}
                onClick={() => otpMutation.mutate()}
              >
                {t("portals:profile.otpSendCode")}
              </GalaxyButton>
            </div>
            {otpNotice ? <p className="text-xs font-bold text-cyan-200">{otpNotice}</p> : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-slate-200">
              {t("common:language.label")}
            </label>
            <select
              value={lang}
              onChange={(e) => setLangDraft(e.target.value as "en" | "id")}
              className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
            >
              <option value="en">{t("common:language.en")}</option>
              <option value="id">{t("common:language.id")}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-200">
              {t("portals:profile.brainCapLabel")}:{" "}
              <strong className="text-cyan-200">
                {t("portals:profile.minutesShort", { count: brainCap })}
              </strong>
            </label>
            <input
              type="range"
              min={0}
              max={25}
              value={brainCap}
              onChange={(e) => setBrainCapDraft(Number(e.target.value))}
              className="mt-3 w-full"
            />
          </div>
        </div>

        {savedToast ? (
          <p className="text-sm font-bold text-emerald-300">✓ {t("portals:profile.savedToast")}</p>
        ) : null}
        {saveError ? (
          <p role="alert" className="text-sm font-bold text-red-300">
            {saveError}
          </p>
        ) : null}
        {!isParent ? (
          <p className="text-sm font-semibold text-amber-200">{t("portals:parentOnlyNotice")}</p>
        ) : null}

        <GalaxyButton
          onClick={() => updateMutation.mutate({ account: userId })}
          disabled={
            !isParent || !bundle || updateMutation.isPending || (otpRequired && otpCode.length !== 6)
          }
        >
          {t("portals:profile.saveSettings")}
        </GalaxyButton>
        </> : bundle ? <div className="space-y-2 text-sm text-slate-200">
          <p>{t("common:language.label")}: {t(`common:language.${bundle?.settings.language ?? locale}`)}</p>
          <p>{t("portals:profile.brainCapLabel")}: {t("portals:profile.minutesShort", { count: bundle?.settings.brainGalaxyDailyCapMin ?? 25 })}</p>
          <p>
            {t("portals:profile.brainOpenLabel")}:{" "}
            {bundle.settings.brainGalaxyAlwaysClosed
              ? t("portals:profile.brainAlwaysClosed")
              : `${formatClockTime(bundle.settings.brainGalaxyOpenStart ?? bundle.settings.brainGalaxyWindowStart, locale)} – ${formatClockTime(bundle.settings.brainGalaxyOpenEnd ?? bundle.settings.brainGalaxyWindowEnd, locale)}`}
            {bundle.settings.brainGalaxyLimitedBySchool ? ` (${t("portals:profile.brainLimitedBySchool")})` : null}
          </p>
          <p>{t("portals:profile.readOnlyNotice")}</p>
          {role === "STUDENT" ? (
            reminderQuery.isPending ? <p role="status">{t("common:common.loading")}</p> :
            reminderQuery.isError ? <div><p role="alert">{t("portals:profile.reminderLoadError")}</p><GalaxyButton variant="secondary" onClick={() => void reminderQuery.refetch()}>{t("common:common.retry")}</GalaxyButton></div> :
            <p>{t("portals:profile.reminderLabel")}: {reminderQuery.data.reminderEnabled ? (reminderQuery.data.reminderTimeLocal ?? t("portals:profile.reminderTimeUnavailable")) : t("portals:profile.reminderOff")}</p>
          ) : null}
        </div> : null}
      </GalaxyCard>

      {isParent ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <GalaxyCard className="space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-extrabold text-white">
                  {t("portals:profile.addChildCard")}
                </h2>
                <p className="text-xs text-slate-300">{t("portals:profile.addChildSubtitle")}</p>
              </div>
            </div>

            <form onSubmit={handleAddChildSubmit} className="space-y-3">
              <div>
                <label htmlFor="add-child-name" className="block text-xs font-bold text-slate-200">
                  {t("portals:profile.addChildNameLabel")}
                </label>
                <input
                  id="add-child-name"
                  type="text"
                  required
                  maxLength={60}
                  value={newChildName}
                  onChange={(e) => setNewChildName(e.target.value)}
                  placeholder={t("portals:profile.addChildNamePlaceholder")}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="add-child-login" className="block text-xs font-bold text-slate-200">
                    {t("portals:profile.addChildLoginLabel")}
                  </label>
                  <input
                    id="add-child-login"
                    type="text"
                    required
                    minLength={3}
                    maxLength={32}
                    value={newChildLoginId}
                    onChange={(e) => setNewChildLoginId(e.target.value)}
                    placeholder={t("portals:profile.addChildLoginPlaceholder")}
                    className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label htmlFor="add-child-grade" className="block text-xs font-bold text-slate-200">
                    {t("portals:profile.addChildGradeLabel")}
                  </label>
                  <select
                    id="add-child-grade"
                    value={newChildGrade}
                    onChange={(e) => setNewChildGrade(Number(e.target.value))}
                    className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
                  >
                    {[1, 2, 3, 4, 5, 6].map((g) => (
                      <option key={g} value={g}>
                        {t("common:common.grade", { grade: g })}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="add-child-password" className="block text-xs font-bold text-slate-200">
                  {t("portals:profile.addChildPasswordLabel")}
                </label>
                <input
                  id="add-child-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  maxLength={72}
                  value={newChildPassword}
                  onChange={(e) => setNewChildPassword(e.target.value)}
                  placeholder={t("portals:profile.addChildPasswordPlaceholder")}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <ConsentField
                id="add-child-consent"
                locale={locale}
                checked={newChildConsent}
                onChange={setNewChildConsent}
                scope="child"
              />

              {addChildStatus ? (
                <p
                  role={addChildStatus.kind === "err" ? "alert" : "status"}
                  className={`text-xs font-bold ${
                    addChildStatus.kind === "err" ? "text-red-300" : "text-emerald-300"
                  }`}
                >
                  {addChildStatus.msg}
                </p>
              ) : null}

              <GalaxyButton type="submit" disabled={addChildMutation.isPending}>
                {addChildMutation.isPending
                  ? t("portals:profile.addChildSubmitting")
                  : t("portals:profile.addChildSubmit")}
              </GalaxyButton>
            </form>
          </GalaxyCard>

          {activeChildId ? (
            <GalaxyCard className="space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-amber-300" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-extrabold text-white">
                    {t("portals:profile.resetChildPwCard")}
                  </h2>
                  <p className="text-xs text-slate-300">
                    {t("portals:profile.resetChildPwSubtitle")}
                  </p>
                </div>
              </div>

              <form onSubmit={handleResetChildPwSubmit} className="space-y-3">
                <div>
                  <label
                    htmlFor="reset-child-password"
                    className="block text-xs font-bold text-slate-200"
                  >
                    {t("portals:profile.resetChildPwLabel")}
                  </label>
                  <input
                    id="reset-child-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    maxLength={72}
                    value={resetChildPw}
                    onChange={(e) => setResetChildPw(e.target.value)}
                    placeholder={t("portals:profile.resetChildPwPlaceholder")}
                    className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                {bundle?.settings.otpEnabled ? (
                  <div className="space-y-2">
                    <label
                      htmlFor="reset-child-otp"
                      className="block text-xs font-bold text-slate-200"
                    >
                      {t("portals:profile.otpCodeLabel")}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="reset-child-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={resetChildOtp}
                        onChange={(e) => setResetChildOtp(e.target.value.replace(/\D/g, ""))}
                        placeholder={t("portals:profile.otpCodePlaceholder")}
                        className="min-h-11 w-36 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm tracking-widest text-white"
                      />
                      <GalaxyButton
                        type="button"
                        variant="secondary"
                        disabled={otpMutation.isPending}
                        onClick={() => otpMutation.mutate()}
                      >
                        {t("portals:profile.otpSendCode")}
                      </GalaxyButton>
                    </div>
                  </div>
                ) : null}

                {resetChildStatus ? (
                  <p
                    role={resetChildStatus.kind === "err" ? "alert" : "status"}
                    className={`text-xs font-bold ${
                      resetChildStatus.kind === "err" ? "text-red-300" : "text-emerald-300"
                    }`}
                  >
                    {resetChildStatus.msg}
                  </p>
                ) : null}

                <GalaxyButton
                  type="submit"
                  variant="secondary"
                  disabled={
                    resetChildPwMutation.isPending ||
                    (Boolean(bundle?.settings.otpEnabled) && resetChildOtp.length !== 6)
                  }
                >
                  {resetChildPwMutation.isPending
                    ? t("portals:profile.resetChildPwSubmitting")
                    : t("portals:profile.resetChildPwSubmit")}
                </GalaxyButton>
              </form>
            </GalaxyCard>
          ) : null}
        </div>
      ) : null}

      {/* Galaxy Theme Switcher (available to students, parents & teachers) */}
      <GalaxyCard>
        <ThemeSwitcher variant="grid" />
      </GalaxyCard>

      {/* Subscription Placeholder (Feature-First: 100% Unlocked during Phases 0-4) */}
      {isParent ? <GalaxyCard className="space-y-1.5 border-emerald-400/30">
        <h2 className="text-base font-extrabold text-white">
          {t("portals:profile.subscriptionCard")}
        </h2>
        <p className="text-sm font-semibold text-emerald-300">
          {bundle?.settings.subscriptionPlanName ?? "PlanetLogi Galaxy All-Access"}
        </p>
        <p className="text-xs text-slate-300">{t("portals:profile.featureFirstNotice")}</p>
      </GalaxyCard> : null}
    </div>
  );
}
