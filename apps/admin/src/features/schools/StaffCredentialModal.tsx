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
  const [copiedFor, setCopiedFor] = useState<CredentialModalData | null>(null);
  const credDialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const activeCredRef = useRef<CredentialModalData | null>(credModal);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    activeCredRef.current = credModal;
  }, [credModal]);

  const copied = credModal !== null && copiedFor === credModal;

  useEffect(() => {
    if (!credModal) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    credDialogRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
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
      prevFocus?.focus?.();
    };
  }, [credModal]);

  async function handleCopyPassword() {
    const target = credModal;
    const pw = target?.member.tempPassword;
    if (!target || !pw) return;
    try {
      await navigator.clipboard.writeText(pw);
      if (activeCredRef.current === target) {
        setCopiedFor(target);
      }
    } catch {
      if (activeCredRef.current === target) {
        setCopiedFor(null);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 outline-none"
    >
      <GalaxyCard className="w-full max-w-md space-y-4 border border-amber-400/40 bg-[#131C3E]">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" />
          <div className="space-y-1">
            <h3 id="staff-cred-title" className="text-lg font-extrabold text-white">
              {t("admin.credentialModalTitle")}
            </h3>
            <p className="text-xs font-semibold text-amber-200">
              {t("admin.credentialModalWarning")}
            </p>
          </div>
        </div>

        <dl className="space-y-2 rounded-xl border border-white/10 bg-[#0B1229] p-4 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">{t("admin.credentialLabelSchool")}</dt>
            <dd className="font-semibold text-white">{credModal.schoolName}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">{t("admin.credentialLabelName")}</dt>
            <dd className="font-semibold text-white">{credModal.member.displayName}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">{t("admin.credentialLabelEmail")}</dt>
            <dd className="font-semibold text-white">{credModal.member.email}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">{t("admin.credentialLabelRole")}</dt>
            <dd className="font-semibold text-indigo-200">
              {credModal.member.role === "SCHOOL_ADMIN"
                ? t("admin.roleSchoolAdmin")
                : t("admin.roleTeacher")}
            </dd>
          </div>
          <div className="flex flex-col gap-1 border-t border-white/10 pt-2">
            <dt className="text-xs uppercase text-slate-400">
              {t("admin.credentialLabelTempPassword")}
            </dt>
            <dd
              data-testid="staff-temp-password"
              className="select-all rounded-lg bg-[#162044] px-3 py-2 font-mono text-base font-bold tracking-wider text-amber-200"
            >
              {credModal.member.tempPassword}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2 print:hidden">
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
