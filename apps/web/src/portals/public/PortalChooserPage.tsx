import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { GraduationCap, Rocket, ShieldCheck, Users } from "lucide-react";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { buildPortalUrl, type PortalKey } from "../../config/portalUrls";

interface ChooserCardDef {
  portal: Exclude<PortalKey, "public">;
  icon: typeof Rocket;
  accent: string;
}

const CHOOSER_CARDS: readonly ChooserCardDef[] = [
  { portal: "student", icon: Rocket, accent: "text-cyan-300" },
  { portal: "parent", icon: Users, accent: "text-amber-300" },
  { portal: "teacher", icon: GraduationCap, accent: "text-indigo-300" },
  { portal: "admin", icon: ShieldCheck, accent: "text-emerald-300" },
];

export function PortalChooserPage({
  locale,
  ambiguous = false,
  targetRoute = "home",
}: {
  locale: Locale;
  ambiguous?: boolean;
  targetRoute?: "home" | "register";
}) {
  const { t } = useTranslation(["portals", "common"]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-4">
      <div className="space-y-2 text-center">
        <p className="inline-flex rounded-full border border-cyan-400/35 bg-cyan-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-cyan-200">
          {t("portals:portalChooser.badge")}
        </p>
        <h1 className="text-3xl font-extrabold text-white">{t("portals:portalChooser.title")}</h1>
        <p className="mx-auto max-w-2xl text-sm text-slate-300">
          {t("portals:portalChooser.subtitle")}
        </p>
        {ambiguous ? (
          <p
            role="status"
            className="mx-auto max-w-2xl rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-100"
          >
            {t("portals:portalChooser.ambiguousNotice")}
          </p>
        ) : null}
      </div>

      <p className="text-center text-xs font-semibold uppercase tracking-wider text-slate-400">
        {t("portals:portalChooser.selectPrompt")}
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {CHOOSER_CARDS.map(({ portal, icon: Icon, accent }) => {
          const routeKey = portal === "parent" && targetRoute === "register" ? "register" : "home";
          const href = buildPortalUrl(portal, locale, routeKey);
          return (
            <GalaxyCard key={portal} className="flex flex-col justify-between gap-4 p-5">
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1E2A55]">
                    <Icon className={`h-5 w-5 ${accent}`} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-lg font-extrabold text-white">
                      {t(`portals:portalChooser.cards.${portal}.title`)}
                    </h2>
                    <p className="text-xs font-semibold text-cyan-200">
                      {t(`portals:portalChooser.cards.${portal}.audience`)}
                    </p>
                  </div>
                </div>
                <p className="text-sm text-slate-300">
                  {t(`portals:portalChooser.cards.${portal}.subtitle`)}
                </p>
              </div>
              {href ? (
                <a href={href} className={galaxyButtonClass("primary", "md", "w-full min-h-11")}>
                  {t(`portals:portalChooser.cards.${portal}.cta`)}
                </a>
              ) : (
                <p className="rounded-xl border border-slate-600/40 bg-slate-800/60 px-3 py-2.5 text-center text-xs font-semibold text-slate-300">
                  {t("portals:portalChooser.unavailableNote")}
                </p>
              )}
            </GalaxyCard>
          );
        })}
      </div>

      <div className="pt-2 text-center">
        <Link
          to="/$locale/landing"
          params={{ locale }}
          className={galaxyButtonClass("secondary", "md", "min-h-11")}
        >
          {t("portals:portalShell.backToLanding")}
        </Link>
      </div>
    </div>
  );
}
