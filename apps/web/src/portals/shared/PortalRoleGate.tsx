import { useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { buildCurrentStudentUrl, buildPortalUrl, type PortalKey } from "../../config/portalUrls";
import { PARENT_ALLOWED_RETURN_PREFIXES, sanitizeReturnPath } from "../../config/returnPath";
import { useAuthStore } from "../../store/authStore";

function resolveExpectedPortalForRole(role: string): PortalKey | null {
  switch (role) {
    case "STUDENT":
      return "student";
    case "PARENT":
      return "parent";
    case "TEACHER":
    case "SCHOOL_ADMIN":
      return "teacher";
    case "ADMIN":
    case "CONTENT_EDITOR":
      return "admin";
    default:
      return null;
  }
}

function getHintKey(portal: PortalKey | null): string | null {
  switch (portal) {
    case "student":
      return "portals:portalShell.wrongPortalStudentHint";
    case "parent":
      return "portals:portalShell.wrongPortalParentHint";
    case "teacher":
      return "portals:portalShell.wrongPortalTeacherHint";
    default:
      return null;
  }
}

function getPortalLabelKey(portal: PortalKey): string {
  switch (portal) {
    case "student":
      return "portals:portalShell.learnTitle";
    case "parent":
      return "portals:portalShell.parentTitle";
    case "teacher":
      return "portals:portalShell.teacherTitle";
    case "admin":
      return "portals:portalChooser.cards.admin.title";
    case "public":
      return "portals:portalShell.publicTitle";
  }
}

export function PortalRoleGate({
  locale,
  portal,
  allowedRoles,
  hideOnExpiry = false,
  children,
}: {
  locale: Locale;
  portal: Exclude<PortalKey, "public" | "admin">;
  allowedRoles: readonly string[];
  hideOnExpiry?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation(["common", "portals", "auth"]);
  const navigate = useNavigate();
  const { user, hydrated, hydrationError, sessionExpired, hydrate, logout } = useAuthStore();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);

  if (!hydrated && hydrationError) {
    return (
      <GalaxyCard className="mx-auto max-w-xl space-y-4">
        <p role="alert">{t("common:sessionError")}</p>
        <GalaxyButton onClick={() => void hydrate()}>{t("common:sessionRetry")}</GalaxyButton>
      </GalaxyCard>
    );
  }
  if (!hydrated) return null;
  if (!user) {
    if (portal === "parent" && typeof window !== "undefined") {
      const safeNext = sanitizeReturnPath(
        `${window.location.pathname}${window.location.search}`,
        { locale, allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES }
      );
      if (safeNext) {
        return (
          <Navigate
            to="/$locale/login"
            params={{ locale }}
            search={{ next: safeNext } as never}
          />
        );
      }
    }
    return <Navigate to="/$locale/login" params={{ locale }} />;
  }
  if (hideOnExpiry && sessionExpired) {
    return (
      <GalaxyCard className="mx-auto max-w-xl space-y-4 py-8 text-center">
        <p className="text-base font-extrabold text-amber-200">
          {t("portals:portalShell.sessionExpiredTitle")}
        </p>
        <p className="text-sm text-slate-300">{t("auth:sessionExpiredBody")}</p>
        <div>
          <Link
            to="/$locale/login"
            params={{ locale }}
            className={galaxyButtonClass("primary", "md", "min-h-11")}
          >
            {t("portals:portalShell.signIn")}
          </Link>
        </div>
      </GalaxyCard>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    const expectedPortal = resolveExpectedPortalForRole(user.role);
    const expectedUrl =
      expectedPortal === "student"
        ? buildCurrentStudentUrl(locale, "home")
        : expectedPortal
          ? buildPortalUrl(expectedPortal, locale, "home")
          : null;
    const hintKey = getHintKey(expectedPortal);

    async function handleSwitchAccount() {
      setLoggingOut(true);
      setLogoutFailed(false);
      try {
        const ok = await logout();
        if (ok) {
          void navigate({ to: "/$locale/login", params: { locale } });
        } else {
          setLogoutFailed(true);
        }
      } finally {
        setLoggingOut(false);
      }
    }

    return (
      <GalaxyCard className="mx-auto max-w-xl space-y-4 py-8 text-center">
        <h1 className="text-xl font-extrabold text-white">
          {t("portals:portalShell.wrongPortalTitle")}
        </h1>
        <p className="text-sm text-slate-300">
          {t("portals:portalShell.wrongPortalBody", {
            role: user.role,
            portal: t(getPortalLabelKey(portal)),
          })}
        </p>
        {hintKey ? <p className="text-xs text-cyan-200">{t(hintKey)}</p> : null}
        {logoutFailed ? (
          <p role="alert" className="text-xs font-semibold text-rose-300">
            {t("auth:errorLogoutFailed")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <GalaxyButton disabled={loggingOut} onClick={() => void handleSwitchAccount()}>
            {loggingOut ? t("auth:loggingOut") : t("portals:portalShell.switchAccount")}
          </GalaxyButton>
          {expectedPortal && expectedUrl ? (
            <a href={expectedUrl} className={galaxyButtonClass("secondary", "md")}>
              {t("portals:portalShell.openExpectedPortal", {
                portal: t(getPortalLabelKey(expectedPortal)),
              })}
            </a>
          ) : null}
        </div>
      </GalaxyCard>
    );
  }

  return children;
}
