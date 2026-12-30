import { Outlet, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { SessionExpiredModal } from "../../components/auth/SessionExpiredModal";
import { buildAdminPortalUrl } from "../../config/adminUrl";
import { useAuthStore } from "../../store/authStore";
import {
  PortalShell,
  type PortalExternalLink,
  type PortalNavItem,
} from "../shared/PortalShell";

export function TeacherShell() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale = normalizeLocale(params.locale);
  const { t } = useTranslation("portals");
  const role = useAuthStore((s) => s.user?.role);
  const adminUrl = role === "ADMIN" ? buildAdminPortalUrl(locale) : null;

  const navItems: PortalNavItem[] = [
    { key: "classes", label: t("portalShell.classes"), to: "/$locale/teacher" },
    { key: "settings", label: t("portalShell.settings"), to: "/$locale/profile-settings" },
    { key: "help", label: t("portalShell.help"), to: "/$locale/help" },
    { key: "whats-new", label: t("portalShell.whatsNew"), to: "/$locale/whats-new" },
  ];

  const externalLinks: PortalExternalLink[] = adminUrl
    ? [{ key: "admin-cms", label: t("portalShell.openAdminPortal"), href: adminUrl }]
    : [];

  return (
    <PortalShell
      locale={locale}
      badgeLabel={t("portalShell.teacherBadge")}
      brandTitle={t("portalShell.teacherTitle")}
      homeTo="/$locale/teacher"
      navItems={navItems}
      externalLinks={externalLinks}
      showAuthControls={true}
      sessionExpiredModal={<SessionExpiredModal locale={locale} portalMode="teacher" />}
    >
      <Outlet />
    </PortalShell>
  );
}
