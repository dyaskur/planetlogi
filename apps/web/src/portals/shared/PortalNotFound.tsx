import { Link, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";

export function PortalNotFound({
  homeTo,
}: {
  homeTo: "/$locale/landing" | "/$locale/dashboard" | "/$locale/parent" | "/$locale/teacher";
}) {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale = normalizeLocale(params.locale);
  const { t } = useTranslation("common");

  return (
    <GalaxyCard className="mx-auto max-w-2xl space-y-4 py-12 text-center">
      <p className="text-sm font-bold tracking-widest text-cyan-300 uppercase">404</p>
      <h1 className="text-2xl font-extrabold text-white">{t("notFound.title")}</h1>
      <p className="text-sm text-slate-300">{t("notFound.description")}</p>
      <div className="pt-2">
        <Link to={homeTo} params={{ locale }} className={galaxyButtonClass("primary", "md")}>
          {t("notFound.backHome")}
        </Link>
      </div>
    </GalaxyCard>
  );
}
