import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, KeyRound, Printer } from "lucide-react";
import type { AdminSchoolMemberResult } from "@planetlogi/api-client";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";

export interface CredentialModalData {
  schoolName: string;
  member: AdminSchoolMemberResult;
}

export function StaffCredentialModal({
  credModal,
  onClose,
}: {
  credModal: CredentialModalData | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("teacher-admin");
  const credKey = credModal
    ? `${credModal.member.schoolId}:${credModal.member.userId}:${credModal.member.email}:${credModal.member.createdAt}`
    : null;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const credDialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const activeKeyRef = useRef<string | null>(credKey);

  if (copiedKey !== null && copiedKey !== credKey) {
    setCopiedKey(null);
  }

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    activeKeyRef.current = credKey;
  }, [credKey]);

  const copied = credKey !== null && copiedKey === credKey;

  useEffect(() => {
    if (!credModal) return;
    document.body.classList.add("admin-credential-modal-open");
    const prevFocus = document.activeElement as HTMLElement | null;
    credDialogRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.repeat) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && credDialogRef.current) {
        const focusables = credDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && (document.activeElement === first || document.activeElement === credDialogRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("admin-credential-modal-open");
      prevFocus?.focus?.();
    };
  }, [credModal]);

  async function handleCopyPassword() {
    const targetKey = credKey;
    const pw = credModal?.member.tempPassword;
    if (!targetKey || !pw) return;
    try {
      await navigator.clipboard.writeText(pw);
      if (activeKeyRef.current === targetKey) {
        setCopiedKey(targetKey);
      }
    } catch {
      if (activeKeyRef.current === targetKey) {
        setCopiedKey(null);
      }
    }
  }

  if (!credModal) return null;

  return (
    <div
      ref={credDialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-cred-title"
      data-credential-print-root="true"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/80 p-4 outline-none"
    >
      <GalaxyCard className="my-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-md min-w-0 flex-col gap-4 overflow-y-auto border border-amber-400/40 bg-[#131C3E]">
        <div className="flex shrink-0 items-start gap-3">
          <KeyRound className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" />
          <div className="min-w-0 space-y-1">
            <h3 id="staff-cred-title" className="text-lg font-extrabold text-white">
              {t("admin.credentialModalTitle")}
            </h3>
            <p className="text-xs font-semibold text-amber-200">
              {t("admin.credentialModalWarning")}
            </p>
          </div>
        </div>

        <dl className="min-h-0 min-w-0 flex-1 space-y-2 overflow-y-auto rounded-xl border border-white/10 bg-[#0B1229] p-4 text-sm">
          <div className="flex min-w-0 justify-between gap-2">
            <dt className="shrink-0 text-slate-400">{t("admin.credentialLabelSchool")}</dt>
            <dd className="min-w-0 text-right font-semibold text-white [overflow-wrap:anywhere]">
              {credModal.schoolName}
            </dd>
          </div>
          <div className="flex min-w-0 justify-between gap-2">
            <dt className="shrink-0 text-slate-400">{t("admin.credentialLabelName")}</dt>
            <dd className="min-w-0 text-right font-semibold text-white [overflow-wrap:anywhere]">
              {credModal.member.displayName}
            </dd>
          </div>
          <div className="flex min-w-0 justify-between gap-2">
            <dt className="shrink-0 text-slate-400">{t("admin.credentialLabelEmail")}</dt>
            <dd className="min-w-0 text-right font-semibold text-white [overflow-wrap:anywhere]">
              {credModal.member.email}
            </dd>
          </div>
          <div className="flex min-w-0 justify-between gap-2">
            <dt className="shrink-0 text-slate-400">{t("admin.credentialLabelRole")}</dt>
            <dd className="min-w-0 text-right font-semibold text-indigo-200 [overflow-wrap:anywhere]">
              {credModal.member.role === "SCHOOL_ADMIN"
                ? t("admin.roleSchoolAdmin")
                : t("admin.roleTeacher")}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1 border-t border-white/10 pt-2">
            <dt className="text-xs uppercase text-slate-400">
              {t("admin.credentialLabelTempPassword")}
            </dt>
            <dd
              data-testid="staff-temp-password"
              className="min-w-0 select-all rounded-lg bg-[#162044] px-3 py-2 font-mono text-base font-bold tracking-wider text-amber-200 [overflow-wrap:anywhere]"
            >
              {credModal.member.tempPassword}
            </dd>
          </div>
        </dl>

        <div className="flex shrink-0 flex-wrap gap-2 print:hidden">
          <button
            type="button"
            onClick={() => void handleCopyPassword()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white cursor-pointer"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copied ? t("admin.copiedBtn") : t("admin.copyPasswordBtn")}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-700 px-4 text-sm font-bold text-white cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>{t("admin.printSlipBtn")}</span>
          </button>
          <GalaxyButton
            type="button"
            onClick={() => onCloseRef.current()}
            className="ml-auto min-h-11"
          >
            {t("admin.closeModalBtn")}
          </GalaxyButton>
        </div>
      </GalaxyCard>
    </div>
  );
}
