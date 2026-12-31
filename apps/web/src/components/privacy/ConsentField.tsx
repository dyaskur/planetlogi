import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n/config";

/** The box a parent ticks, with a link to the notice in a new tab so that a half-filled form stays open. */
export function ConsentField({
  id,
  locale,
  checked,
  onChange,
  scope,
}: {
  id: string;
  locale: Locale;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** "child" when the form adds one child, "account" for the whole family account. */
  scope: "child" | "account";
}) {
  const { t } = useTranslation("auth");
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 py-1">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-6 w-6 shrink-0 rounded accent-emerald-400"
        />
        <span className="text-sm leading-relaxed text-slate-100">
          {t(scope === "child" ? "consent.label" : "consent.accountLabel")}
        </span>
      </label>
      <a
        href={`/${locale}/privacy`}
        target="_blank"
        rel="noopener"
        className="inline-flex min-h-11 items-center gap-1.5 pl-9 text-sm font-bold text-cyan-300 hover:underline"
      >
        <span>{t("consent.readLink")}</span>
        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      </a>
    </div>
  );
}
