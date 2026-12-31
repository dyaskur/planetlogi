import { Outlet, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { GalaxyButton } from "@planetlogi/ui";
import { SessionExpiredModal } from "../../components/auth/SessionExpiredModal";
import { buildCurrentStudentUrl } from "../../config/portalUrls";
import { useAuthStore } from "../../store/authStore";
import { PortalShell, type PortalExternalLink, type PortalNavItem } from "../shared/PortalShell";
import {
  broadcastParentSignedOut,
  lockParentNow,
  useParentLockStore,
  useParentSessionGuard,
} from "./parentLock";

export function ParentShell() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale = normalizeLocale(params.locale);
  const { t } = useTranslation("portals");
  const user = useAuthStore((s) => s.user);
  const locked = useParentLockStore((s) => s.locked);
  const lockVersion = useParentLockStore((s) => s.lockVersion);
  const studentLoginUrl = buildCurrentStudentUrl(locale, "login");
  useParentSessionGuard();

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

  const externalLinks: PortalExternalLink[] = studentLoginUrl
    ? [{ key: "student-login", label: t("parentLock.openStudentLogin"), href: studentLoginUrl }]
    : [];

  const canLock = user?.role === "PARENT" && !locked && !user.sessionLocked;

  return (
    <PortalShell
      locale={locale}
      badgeLabel={t("portalShell.parentBadge")}
      brandTitle={t("portalShell.parentTitle")}
      homeTo="/$locale/parent"
      navItems={navItems}
      externalLinks={externalLinks}
      headerActions={
        canLock ? (
          // The button's own display style beats "hidden", so the wrapper hides it. Phones have it in the menu.
          <span className="hidden sm:inline-flex">
            <GalaxyButton
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void lockParentNow("manual")}
              className="min-h-11 items-center gap-1.5"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>{t("parentLock.lockButton")}</span>
            </GalaxyButton>
          </span>
        ) : null
      }
      mobileMenuActions={
        canLock ? (
          <button
            type="button"
            onClick={() => void lockParentNow("manual")}
            className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold text-amber-200 hover:bg-amber-500/15 cursor-pointer"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>{t("parentLock.lockButton")}</span>
          </button>
        ) : null
      }
      showAuthControls={true}
      onSignedOut={(previousUserId) => {
        broadcastParentSignedOut(previousUserId);
      }}
      sessionExpiredModal={
        <SessionExpiredModal
          locale={locale}
          portalMode="parent"
          resetKey={lockVersion}
          onSignedOut={(previousUserId) => {
            broadcastParentSignedOut(previousUserId);
          }}
        />
      }
    >
      <Outlet />
    </PortalShell>
  );
}
