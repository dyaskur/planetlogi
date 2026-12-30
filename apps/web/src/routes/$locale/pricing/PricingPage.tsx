import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { buildPortalUrl } from "../../../config/portalUrls";
import { apiClient } from "../../../store/authStore";

export function PricingPage({
  locale,
  portalMode = "all",
}: {
  locale: Locale;
  portalMode?: "all" | "public" | "student" | "parent";
}) {
  const { t } = useTranslation(["marketing", "portals"]);
  const [currency, setCurrency] = useState<"IDR" | "USD">(locale === "id" ? "IDR" : "USD");
  const parentPortalUrl =
    portalMode === "student" || portalMode === "public"
      ? buildPortalUrl("parent", locale, "home")
      : null;

  const plansQuery = useQuery({
    queryKey: ["billing-plans", locale],
    queryFn: () => apiClient.getBillingPlans(locale),
  });

  const plans = plansQuery.data?.plans ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("pricing.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("pricing.subtitle")}</p>
        </div>
        {portalMode === "all" || portalMode === "parent" ? (
          <Link to="/$locale/profile-settings/subscription" params={{ locale }} className="inline-flex min-h-11 items-center rounded-xl bg-[#1E2A55] px-4 text-sm font-bold text-white">
            {t("pricing.manageSub")}
          </Link>
        ) : parentPortalUrl ? (
          <a href={parentPortalUrl} className="inline-flex min-h-11 items-center rounded-xl bg-[#1E2A55] px-4 text-sm font-bold text-white">
            {portalMode === "student"
              ? t("portals:portalShell.openExpectedPortal", {
                  portal: t("portals:portalShell.parentTitle"),
                })
              : t("pricing.manageSub")}
          </a>
        ) : portalMode === "public" ? (
          <Link to="/$locale/$" params={{ locale, _splat: "portals" }} className="inline-flex min-h-11 items-center rounded-xl bg-[#1E2A55] px-4 text-sm font-bold text-white">
            {t("portals:portalChooser.badge")}
          </Link>
        ) : null}
      </div>

      <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm font-bold text-emerald-200">
        {t("pricing.pilotBanner")}
      </div>
      {plansQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-200"
        >
          <span>{t("pricing.error")}</span>
          <GalaxyButton variant="secondary" onClick={() => void plansQuery.refetch()}>
            {t("pricing.retry")}
          </GalaxyButton>
        </div>
      ) : plansQuery.isPending ? (
        <p role="status">{t("pricing.loading")}</p>
      ) : null}

      {/* Currency Switcher (IDR / USD) */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setCurrency("IDR")}
          className={`min-h-11 rounded-xl px-4 text-sm font-bold cursor-pointer ${
            currency === "IDR" ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
          }`}
        >
          🇮🇩 {t("pricing.currencyIDR")}
        </button>
        <button
          type="button"
          onClick={() => setCurrency("USD")}
          className={`min-h-11 rounded-xl px-4 text-sm font-bold cursor-pointer ${
            currency === "USD" ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
          }`}
        >
          🌎 {t("pricing.currencyUSD")}
        </button>
      </div>

      {/* Plans Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => (
          <GalaxyCard
            key={plan.code}
            className={`flex flex-col justify-between space-y-4 ${
              plan.recommended ? "border-cyan-400/60 ring-1 ring-cyan-400/30" : ""
            }`}
          >
            <div className="space-y-3">
              {plan.recommended ? (
                <span className="inline-block rounded-lg bg-cyan-500/25 px-2.5 py-1 text-xs font-extrabold text-cyan-200">
                  ⭐ {t("pricing.recommended")}
                </span>
              ) : null}
              <h2 className="text-xl font-extrabold text-white">{plan.name}</h2>
              <p className="text-xs text-slate-300">{plan.tagline}</p>
              <p className="text-2xl font-extrabold text-amber-300 planetlogi-tabular">
                {plan.priceIdr === 0
                  ? t("pricing.freeLabel")
                  : currency === "IDR"
                    ? `Rp ${plan.priceIdr.toLocaleString("id-ID")}`
                    : `$${plan.priceUsd.toFixed(2)}`}
                {plan.priceIdr > 0 ? (
                  <span className="ml-1 text-xs font-normal text-slate-300">
                    {plan.billingCycle === "MONTHLY" ? t("pricing.perMonth") : t("pricing.perYear")}
                  </span>
                ) : null}
              </p>
              <ul className="space-y-1.5 text-xs text-slate-200">
                {plan.features.map((f, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

          </GalaxyCard>
        ))}
      </div>

    </div>
  );
}
