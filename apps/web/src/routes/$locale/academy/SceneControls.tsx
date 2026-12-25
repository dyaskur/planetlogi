import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";

export type SceneResult = "correct" | "wrong" | null;

export function SceneButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 cursor-pointer hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

export function CheckButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation("academy");
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-12 items-center gap-1 rounded-xl bg-emerald-700 px-4 text-sm font-extrabold text-white cursor-pointer hover:bg-emerald-800"
    >
      <Check className="h-4 w-4" aria-hidden="true" />
      {t("walkthrough.check")}
    </button>
  );
}

export function SceneTarget({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg bg-indigo-50 px-3 py-1 text-center text-base font-extrabold text-indigo-900">
      {children}
    </p>
  );
}

export function SceneReadout({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg bg-[#131B3A] px-4 py-1 text-center font-mono text-lg font-extrabold text-[#FBBF24]">
      {children}
    </p>
  );
}

export function SceneStatus({ result, children }: { result: SceneResult; children: ReactNode }) {
  return (
    <p
      role="status"
      className={`text-center text-sm font-bold ${result === "correct" ? "text-emerald-800" : "text-amber-900"}`}
    >
      {children}
    </p>
  );
}
