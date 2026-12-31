import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Sparkles } from "lucide-react";
import type { Principal, ProfileCheckResponse } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { useDialogFocus } from "./useDialogFocus";

export const CURRICULUM_OPTIONS = [
  "KURIKULUM_MERDEKA",
  "SINGAPORE_MOE",
  "CAMBRIDGE_0096",
  "CHALLENGING_MATHS",
  "HOTS_WHEEL",
  "EXPLORER_SERIES",
] as const;

const ORIENTATION_STEPS = [
  {
    icon: "🪐",
    titleKey: "quickCheck.tourSteps.orbitTitle",
    descKey: "quickCheck.tourSteps.orbitDesc",
  },
  {
    icon: "🛠️",
    titleKey: "quickCheck.tourSteps.toolsTitle",
    descKey: "quickCheck.tourSteps.toolsDesc",
  },
  {
    icon: "🪙",
    titleKey: "quickCheck.tourSteps.rewardsTitle",
    descKey: "quickCheck.tourSteps.rewardsDesc",
  },
] as const;

export function quickCheckStorageKey(accountId: string): string {
  return `planetlogi:profile-check:v1:${accountId}`;
}

/** How long "later" holds. The server uses the same number of days. */
export const QUICK_CHECK_LATER_MS = 14 * 24 * 60 * 60 * 1000;

/** Only a help while offline: the server keeps the answer for every device. */
export function isQuickCheckDismissed(accountId: string): boolean {
  if (typeof window === "undefined" || !accountId) return false;
  try {
    const stored = window.localStorage.getItem(quickCheckStorageKey(accountId));
    if (stored === "dismissed") {
      // Written by an older version without a date: count the 14 days from now.
      markQuickCheckDismissed(accountId);
      return true;
    }
    return Date.parse(stored ?? "") > Date.now();
  } catch {
    return false;
  }
}

/** Without a date from the server, "later" counts 14 days from now. */
export function markQuickCheckDismissed(accountId: string, until?: string): void {
  if (typeof window === "undefined" || !accountId) return;
  try {
    window.localStorage.setItem(
      quickCheckStorageKey(accountId),
      until ?? new Date(Date.now() + QUICK_CHECK_LATER_MS).toISOString()
    );
  } catch {
    // Ignore storage errors (private browsing / quota).
  }
}

export interface QuickProfileCheckModalProps {
  open: boolean;
  locale: Locale;
  user: Principal;
  /** A student with progress is asked to check the profile, not welcomed as new. */
  returning?: boolean;
  onDismiss: () => void;
  /** `sawTour` is true when the short tour in this window was opened. */
  onConfirmed: (res: ProfileCheckResponse, sawTour: boolean) => void;
  /** Gets the focus when the button that opened the window is gone. */
  focusAfterClose?: () => HTMLElement | null;
}

export function QuickProfileCheckModal({
  open,
  locale,
  user,
  returning = false,
  onDismiss,
  onConfirmed,
  focusAfterClose,
}: QuickProfileCheckModalProps) {
  const { t, i18n } = useTranslation("dashboard");

  const initialGrade = user.grade ?? 1;
  const schoolManaged = Boolean(user.schoolManaged);
  const initialCurricula =
    user.activeCurricula && user.activeCurricula.length > 0
      ? user.activeCurricula
      : ["SINGAPORE_MOE", "HOTS_WHEEL"];

  const [mode, setMode] = useState<"profile" | "tour">("profile");
  const [tourStep, setTourStep] = useState(0);
  const [schoolName, setSchoolName] = useState(user.schoolName ?? "");
  const [grade, setGrade] = useState<number>(initialGrade);
  const [preferredLocale, setPreferredLocale] = useState<Locale>(user.preferredLocale ?? locale);
  const [selectedCurricula, setSelectedCurricula] = useState<string[]>(initialCurricula);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmedResponse, setConfirmedResponse] = useState<ProfileCheckResponse | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Grades 1-2 use 48px+ touch targets; all grades stay >=44px.
  const targetSizeClass = grade <= 2 ? "min-h-12" : "min-h-11";

  const handleClose = useCallback(() => {
    setMode("profile");
    setTourStep(0);
    setErrorMsg(null);
    onDismiss();
  }, [onDismiss]);

  // In the tour the profile is already saved, so leaving it must not count as "later".
  const handleEscape = () => {
    if (saving) return;
    if (confirmedResponse) onConfirmed(confirmedResponse, true);
    else handleClose();
  };
  useDialogFocus({ open, dialogRef, onEscape: handleEscape, content: mode, focusAfterClose });

  if (!open) return null;

  function toggleCurriculum(code: string) {
    setErrorMsg(null);
    setSelectedCurricula((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }

  async function submitProfile(launchTour: boolean) {
    if (selectedCurricula.length === 0) {
      setErrorMsg(t("quickCheck.validationCurricula"));
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        ...(schoolManaged
          ? {}
          : {
              grade,
              schoolName: schoolName.trim() || undefined,
            }),
        preferredLocale,
        activeCurricula: selectedCurricula,
        completeOnboarding: !launchTour,
      };
      const res = await apiClient.confirmProfileCheck(payload);
      setConfirmedResponse(res);
      // Someone else may have signed in on this device in the meantime.
      if (preferredLocale !== i18n.language && useAuthStore.getState().user?.id === user.id) {
        void i18n.changeLanguage(preferredLocale);
      }
      if (launchTour) {
        setMode("tour");
        setTourStep(0);
      } else {
        onConfirmed(res, false);
      }
    } catch {
      setErrorMsg(t("quickCheck.saveError"));
    } finally {
      setSaving(false);
    }
  }

  async function finishTour(markComplete: boolean) {
    if (!markComplete || !confirmedResponse) {
      if (confirmedResponse) {
        onConfirmed(confirmedResponse, true);
      } else {
        handleClose();
      }
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.confirmProfileCheck({
        preferredLocale,
        activeCurricula: selectedCurricula,
        completeOnboarding: true,
      });
      onConfirmed(res, true);
    } catch {
      onConfirmed(confirmedResponse, true);
    } finally {
      setSaving(false);
    }
  }

  const currentTour = ORIENTATION_STEPS[tourStep] ?? ORIENTATION_STEPS[0];
  const isFirstTour = tourStep === 0;
  const isLastTour = tourStep === ORIENTATION_STEPS.length - 1;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-profile-check-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm focus:outline-none sm:p-4"
    >
      <GalaxyCard className="max-h-[92vh] w-full max-w-xl overflow-y-auto border-cyan-400/40 bg-[#131B3A] p-4 shadow-2xl sm:p-6">
        {mode === "profile" ? (
          <div className="space-y-4 sm:space-y-5">
            <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/20 px-3 py-1 text-xs font-bold text-cyan-200">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("quickCheck.badge")}
                </span>
                <h2 id="quick-profile-check-title" className="text-xl font-extrabold text-white">
                  {t(returning ? "quickCheck.returningTitle" : "quickCheck.title", { name: user.displayName })}
                </h2>
                <p className="text-sm text-slate-300">
                  {t(returning ? "quickCheck.returningSubtitle" : "quickCheck.subtitle")}
                </p>
            </div>

            {/* The school decides school and grade, so its students aren't asked about them. */}
            {!schoolManaged ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-bold uppercase tracking-wide text-slate-200">
                    {t("quickCheck.schoolLabel")}
                  </span>
                  <input
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder={t("quickCheck.schoolPlaceholder")}
                    className={`${targetSizeClass} w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none`}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-xs font-bold uppercase tracking-wide text-slate-200">
                    {t("quickCheck.gradeLabel")}
                  </span>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(Number(e.target.value))}
                    className={`${targetSizeClass} w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white focus:border-cyan-400 focus:outline-none`}
                  >
                    {[1, 2, 3, 4, 5, 6].map((g) => (
                      <option key={g} value={g}>
                        {t("quickCheck.gradeOption", { grade: g })}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}

            <div className="space-y-2">
              <span className="block text-xs font-bold uppercase tracking-wide text-slate-200">
                {t("quickCheck.localeLabel")}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(["en", "id"] as const).map((lng) => {
                  const active = preferredLocale === lng;
                  return (
                    <button
                      key={lng}
                      type="button"
                      onClick={() => setPreferredLocale(lng)}
                      aria-pressed={active}
                      className={`${targetSizeClass} rounded-xl border px-3 text-sm font-bold transition-colors cursor-pointer ${
                        active
                          ? "border-cyan-300 bg-cyan-500/20 text-white"
                          : "border-indigo-400/25 bg-[#0B1026]/70 text-slate-200 hover:bg-[#1E2A55]"
                      }`}
                    >
                      {lng === "en" ? t("quickCheck.localeEn") : t("quickCheck.localeId")}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-200">
                  {t("quickCheck.curriculaLabel")}
                </span>
                <span className="text-xs text-slate-400">{t("quickCheck.curriculaHint")}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {CURRICULUM_OPTIONS.map((code) => {
                  const active = selectedCurricula.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleCurriculum(code)}
                      className={`flex ${targetSizeClass} items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition-colors cursor-pointer ${
                        active
                          ? "border-emerald-300/70 bg-emerald-500/20 text-white"
                          : "border-indigo-400/25 bg-[#0B1026]/70 text-slate-200 hover:bg-[#1E2A55]"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block">
                          {t(`quickCheck.curricula.${code}`)}
                          {user.activeCurricula?.includes(code) ? (
                            <span className="ml-1.5 inline-block rounded-full bg-cyan-500/20 px-2 py-0.5 text-[11px] font-bold text-cyan-200">
                              {t("quickCheck.chosenBadge")}
                            </span>
                          ) : null}
                        </span>
                        <span className="block text-xs font-normal text-slate-300">
                          {t(`quickCheck.curriculaInfo.${code}`)}
                        </span>
                      </span>
                      {active ? <Check className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMsg ? (
              <p role="alert" className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-100">
                {errorMsg}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={handleClose}
                className={`${targetSizeClass} rounded-xl px-4 text-sm font-bold text-slate-300 hover:bg-[#1E2A55] hover:text-white cursor-pointer`}
              >
                {t("quickCheck.dismiss")}
              </button>
              <div className="flex flex-col gap-2 sm:flex-row">
                <GalaxyButton
                  variant="secondary"
                  disabled={saving}
                  onClick={() => void submitProfile(true)}
                  className={targetSizeClass}
                >
                  {saving ? t("quickCheck.saving") : t("quickCheck.confirmAndTour")}
                </GalaxyButton>
                <GalaxyButton
                  disabled={saving}
                  onClick={() => void submitProfile(false)}
                  className={targetSizeClass}
                >
                  {saving ? t("quickCheck.saving") : t("quickCheck.confirmAndLaunch")}
                </GalaxyButton>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-indigo-500/30 px-3 py-1 text-xs font-bold text-cyan-200">
                {t("quickCheck.tourBadge", { current: tourStep + 1, total: ORIENTATION_STEPS.length })}
              </span>
              <button
                type="button"
                onClick={() => void finishTour(false)}
                className={`${targetSizeClass} rounded-xl px-3 text-xs font-bold text-slate-300 hover:bg-[#1E2A55] hover:text-white cursor-pointer`}
              >
                {t("quickCheck.tourSkip")}
              </button>
            </div>

            <div className="space-y-3 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1E2A55] text-4xl">
                <span aria-hidden="true">{currentTour.icon}</span>
              </div>
              <h2 id="quick-profile-check-title" className="text-xl font-extrabold text-white">
                {t(currentTour.titleKey)}
              </h2>
              <p className="text-sm leading-relaxed text-slate-200">{t(currentTour.descKey)}</p>
            </div>

            <div className="flex items-center justify-center gap-2" aria-hidden="true">
              {ORIENTATION_STEPS.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-2.5 rounded-full transition-all ${
                    idx === tourStep ? "w-6 bg-[#22D3EE]" : "w-2.5 bg-indigo-400/35"
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center justify-between gap-3">
              <GalaxyButton
                variant="secondary"
                disabled={isFirstTour || saving}
                onClick={() => setTourStep((s) => Math.max(0, s - 1))}
                className={targetSizeClass}
              >
                {t("quickCheck.tourBack")}
              </GalaxyButton>
              {isLastTour ? (
                <GalaxyButton
                  disabled={saving}
                  onClick={() => void finishTour(true)}
                  className={targetSizeClass}
                >
                  {saving ? t("quickCheck.saving") : t("quickCheck.tourDone")}
                </GalaxyButton>
              ) : (
                <GalaxyButton
                  onClick={() => setTourStep((s) => Math.min(ORIENTATION_STEPS.length - 1, s + 1))}
                  className={targetSizeClass}
                >
                  {t("quickCheck.tourNext")}
                </GalaxyButton>
              )}
            </div>
          </div>
        )}
      </GalaxyCard>
    </div>
  );
}
