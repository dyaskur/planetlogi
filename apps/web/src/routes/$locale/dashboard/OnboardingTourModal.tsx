import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { useAuthStore } from "../../../store/authStore";

const STEP_KEYS = [
  { icon: "🪐", titleKey: "onboarding.steps.pillarsTitle", descKey: "onboarding.steps.pillarsDesc" },
  { icon: "🔥", titleKey: "onboarding.steps.streakTitle", descKey: "onboarding.steps.streakDesc" },
  { icon: "❄️", titleKey: "onboarding.steps.cryoTitle", descKey: "onboarding.steps.cryoDesc" },
  { icon: "🛠️", titleKey: "onboarding.steps.trainingTitle", descKey: "onboarding.steps.trainingDesc" },
  { icon: "🚀", titleKey: "onboarding.steps.funTitle", descKey: "onboarding.steps.funDesc" },
] as const;

export function onboardingStorageKey(accountId: string): string {
  return `planetlogi:onboarding:v1:${accountId}`;
}

export function isOnboardingDismissed(accountId: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(onboardingStorageKey(accountId)) === "done";
  } catch {
    return false;
  }
}

export function markOnboardingDismissed(accountId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(onboardingStorageKey(accountId), "done");
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

export interface OnboardingTourModalProps {
  open: boolean;
  onClose: () => void;
}

export function OnboardingTourModal({ open, onClose }: OnboardingTourModalProps) {
  const { t } = useTranslation("dashboard");
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const handleFinish = useCallback(() => {
    setStep(0);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const active = document.activeElement;
      openerRef.current =
        !useAuthStore.getState().sessionExpired &&
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !dialogRef.current?.contains(active) &&
        !active.closest('[role="dialog"]')
          ? active
          : null;
    }
    return () => {
      wasOpenRef.current = false;
      const opener = openerRef.current;
      openerRef.current = null;
      if (!useAuthStore.getState().sessionExpired && opener && opener.isConnected) {
        opener.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open || sessionExpired) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const getFocusable = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
    const focusables = getFocusable();
    (focusables[0] ?? dialog)?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        handleFinish();
        return;
      }
      if (e.key === "Tab" && dialog) {
        const items = getFocusable();
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || !dialog.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, sessionExpired, handleFinish]);

  if (!open) return null;

  const current = STEP_KEYS[step] ?? STEP_KEYS[0];
  const isFirst = step === 0;
  const isLast = step === STEP_KEYS.length - 1;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-tour-title"
    >
      <GalaxyCard className="w-full max-w-lg space-y-5 border-cyan-400/40 bg-[#131B3A] p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-indigo-500/30 px-3 py-1 text-xs font-bold text-cyan-200">
            {t("onboarding.stepCounter", { current: step + 1, total: STEP_KEYS.length })}
          </span>
          <button
            type="button"
            onClick={handleFinish}
            className="min-h-11 rounded-xl px-3 text-xs font-bold text-slate-300 hover:bg-[#1E2A55] hover:text-white cursor-pointer"
          >
            {t("onboarding.skip")}
          </button>
        </div>

        <div className="space-y-3 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1E2A55] text-4xl">
            <span aria-hidden="true">{current.icon}</span>
          </div>
          <h2 id="onboarding-tour-title" className="text-xl font-extrabold text-white">
            {t(current.titleKey)}
          </h2>
          <p className="text-sm leading-relaxed text-slate-200">{t(current.descKey)}</p>
        </div>

        <div className="flex items-center justify-center gap-2" aria-hidden="true">
          {STEP_KEYS.map((_, idx) => (
            <span
              key={idx}
              className={`h-2.5 rounded-full transition-all ${
                idx === step ? "w-6 bg-[#22D3EE]" : "w-2.5 bg-indigo-400/35"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-3">
          <GalaxyButton
            variant="secondary"
            disabled={isFirst}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="min-h-11"
          >
            {t("onboarding.back")}
          </GalaxyButton>
          {isLast ? (
            <GalaxyButton onClick={handleFinish} className="min-h-11">
              {t("onboarding.finish")}
            </GalaxyButton>
          ) : (
            <GalaxyButton onClick={() => setStep((s) => Math.min(STEP_KEYS.length - 1, s + 1))} className="min-h-11">
              {t("onboarding.next")}
            </GalaxyButton>
          )}
        </div>
      </GalaxyCard>
    </div>
  );
}
