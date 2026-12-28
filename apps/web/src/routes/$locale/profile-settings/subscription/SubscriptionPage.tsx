import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Receipt } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAuthStore } from "../../../../store/authStore";

export function SubscriptionPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("marketing");
  const accountId = useAuthStore((s) => s.user?.id);
  const role = useAuthStore((s) => s.user?.role);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrationError = useAuthStore((s) => s.hydrationError);
  const subQuery = useQuery({
    queryKey: ["billing-subscription", accountId, locale],
    queryFn: () => apiClient.getBillingSubscription(locale),
    enabled: !!accountId && role === "PARENT",
  });

  const sub = subQuery.data;
  if (accountId && role !== "PARENT") return <div className="space-y-4"><p>{t("subscription.parentManaged")}</p><Link className="inline-flex min-h-11 items-center text-cyan-300 underline" to="/$locale/profile-settings" params={{ locale }}>{t("subscription.backToSettings")}</Link></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-white">{t("subscription.title")}</h1>
        <p className="mt-1 text-sm text-slate-300">{t("subscription.subtitle")}</p>
      </div>

      <p className="rounded-2xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-3 text-sm text-cyan-100">{t("subscription.demoNotice")}</p>
      {(!hydrated && !hydrationError) || subQuery.isLoading ? <p role="status" className="text-slate-300">{t("subscription.loading")}</p> : null}
      {hydrationError || (hydrated && (!accountId || subQuery.isError)) ? <p role="alert" className="text-slate-300">{t("subscription.error")}</p> : null}
      {subQuery.isSuccess && !sub ? <p className="text-slate-300">{t("subscription.unavailable")}</p> : null}
      {subQuery.isSuccess && sub ? <>
      <GalaxyCard className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-xs font-bold uppercase text-slate-400">{t("subscription.currentPlan")}</p>
            <p className="mt-1 text-lg font-extrabold text-white">{sub.planName}</p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-slate-400">{t("subscription.statusLabel")}</p>
            <p className="mt-1 text-lg font-extrabold text-cyan-300">
              {sub.entitlements?.allFeaturesUnlocked ? t("subscription.allUnlocked") : t(`subscription.status.${sub.status}`, { defaultValue: t("subscription.unavailable") })}
            </p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-slate-400">{t("subscription.validUntil")}</p>
            <p className="mt-1 text-sm font-bold text-white planetlogi-tabular">
              {sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString(locale === "id" ? "id-ID" : "en-US") : "—"}
            </p>
          </div>
        </div>

      </GalaxyCard>

      <GalaxyCard className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <Receipt className="h-5 w-5 text-amber-300" /> {t("subscription.invoicesTitle")}
        </h2>
        {sub.invoices?.length ? (
          <div className="divide-y divide-indigo-400/15">
            {sub.invoices.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="font-bold text-white">
                  {inv.id} • {inv.planCode} ({inv.provider} / {inv.paymentMethod})
                </span>
                <span className="font-extrabold text-emerald-300 planetlogi-tabular">
                  {inv.amount} • {inv.status}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-400">{t("subscription.noInvoices")}</p>
        )}
      </GalaxyCard>
      </> : null}
    </div>
  );
}
