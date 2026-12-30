import { Outlet, useLocation, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { TopNavShell } from "../../components/shell/TopNavShell";
import { LoginRedirect } from "../../components/auth/LoginRedirect";
import { STUDENT_ALLOWED_RETURN_PREFIXES } from "../../config/returnPath";
import { useAuthStore } from "../../store/authStore";

const STUDENT_GUEST_SEGMENTS = new Set(["pricing", "help", "leaderboard", "whats-new"]);

function isGuestSegment(pathname: string): boolean {
  const [, , segment] = pathname.split("/");
  return segment !== undefined && STUDENT_GUEST_SEGMENTS.has(segment);
}

export function StudentShell() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale = normalizeLocale(params.locale);
  const pathname = useLocation({ select: (l) => l.pathname });
  const { user, hydrated, hydrationError, hydrate } = useAuthStore();
  const { t } = useTranslation("common");

  if (!isGuestSegment(pathname)) {
    if (!hydrated && hydrationError) {
      return (
        <TopNavShell locale={locale} portalMode="student">
          <GalaxyCard className="mx-auto max-w-xl space-y-4">
            <p role="alert">{t("sessionError")}</p>
            <GalaxyButton onClick={() => void hydrate()}>{t("sessionRetry")}</GalaxyButton>
          </GalaxyCard>
        </TopNavShell>
      );
    }
    if (!hydrated) return null;
    if (!user) return <LoginRedirect locale={locale} returnPrefixes={STUDENT_ALLOWED_RETURN_PREFIXES} />;
  }

  return (
    <TopNavShell locale={locale} portalMode="student">
      <Outlet />
    </TopNavShell>
  );
}
