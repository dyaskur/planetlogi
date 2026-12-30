import { Outlet, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { normalizeLocale } from "@planetlogi/i18n";
import { PortalShell, type PortalNavItem } from "../shared/PortalShell";

export function PublicShell() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale = normalizeLocale(params.locale);
  const { t } = useTranslation("portals");

  const navItems: PortalNavItem[] = [
    { key: "pricing", label: t("portalShell.pricing"), to: "/$locale/pricing" },
    { key: "leaderboard", label: t("portalShell.leaderboard"), to: "/$locale/leaderboard" },
    { key: "whats-new", label: t("portalShell.whatsNew"), to: "/$locale/whats-new" },
    { key: "help", label: t("portalShell.help"), to: "/$locale/help" },
    { key: "portals", label: t("portalShell.portals"), to: "/$locale/portals" },
  ];

  return (
    <PortalShell
      locale={locale}
      portalMode="public"
      badgeLabel={t("portalShell.publicBadge")}
      brandTitle={t("portalShell.publicTitle")}
      homeTo="/$locale/landing"
      navItems={navItems}
      showAuthControls={false}
      showSessionExpiredModal={false}
    >
      <Outlet />
    </PortalShell>
  );
}
