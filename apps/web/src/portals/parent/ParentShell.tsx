import { Outlet, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { SessionExpiredModal } from "../../components/auth/SessionExpiredModal";
import { PortalShell, type PortalNavItem } from "../shared/PortalShell";

export function ParentShell() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale = normalizeLocale(params.locale);
  const { t } = useTranslation("portals");

  const navItems: PortalNavItem[] = [
    { key: "overview", label: t("portalShell.overview"), to: "/$locale/parent" },
    { key: "assignments", label: t("portalShell.assignments"), to: "/$locale/assignments" },
    { key: "settings", label: t("portalShell.settings"), to: "/$locale/profile-settings" },
    {
      key: "subscription",
      label: t("portalShell.subscription"),
      to: "/$locale/profile-settings/subscription",
    },
    { key: "help", label: t("portalShell.help"), to: "/$locale/help" },
    { key: "whats-new", label: t("portalShell.whatsNew"), to: "/$locale/whats-new" },
    { key: "pricing", label: t("portalShell.pricing"), to: "/$locale/pricing" },
  ];

  return (
    <PortalShell
      locale={locale}
      badgeLabel={t("portalShell.parentBadge")}
      brandTitle={t("portalShell.parentTitle")}
      homeTo="/$locale/parent"
      navItems={navItems}
      showAuthControls={true}
      sessionExpiredModal={<SessionExpiredModal locale={locale} portalMode="parent" />}
    >
      <Outlet />
    </PortalShell>
  );
}
