import { useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { movedLoginUrl, portalForRole } from "../../config/portalMove";
import { hasSavedDuelAnswers } from "../../routes/$locale/star-duels/duelAnswers";
import { useAuthStore } from "../../store/authStore";

const DISMISS_KEY = "planetlogi:portal-move-dismissed:v1";

function wasDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/** Shown on home pages only, so following the link never interrupts an open activity. */
export function PortalMoveNotice({ locale }: { locale: Locale }) {
  const { t } = useTranslation("portals");
  const user = useAuthStore((s) => s.user);
  const page = useLocation({ select: (l) => l.pathname.split("/").slice(2).join("/") });
  const [dismissed, setDismissed] = useState(wasDismissed);

  const portal = portalForRole(user?.role) ?? (page === "teacher" && user ? "teacher" : null);
  const url = portal ? movedLoginUrl(portal, locale) : null;
  if (!portal || !url || dismissed || !["dashboard", "parent", "teacher"].includes(page)) return null;

  const name = t(`portalShell.${portal === "student" ? "learn" : portal}Title`);
  return (
    <GalaxyCard className="mb-6 space-y-3 border-cyan-400/40" role="region" aria-label={t("portalMove.title", { portal: name })}>
      <h2 className="text-lg font-extrabold text-white">{t("portalMove.title", { portal: name })}</h2>
      <p className="text-sm text-slate-200">{t(`portalMove.${portal}Body`)}</p>
      {portal === "student" && hasSavedDuelAnswers(user?.id) ? (
        <p role="alert" className="rounded-xl bg-amber-500/20 px-4 py-2.5 text-sm font-semibold text-amber-200">
          {t("portalMove.unsentDuel")}
        </p>
      ) : null}
      {portal !== "teacher" ? (
        <details className="text-sm text-slate-200">
          <summary className="flex min-h-11 cursor-pointer items-center font-bold text-cyan-300">
            {t("portalMove.installTitle")}
          </summary>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{t("portalMove.installOpen", { portal: name })}</li>
            <li>{t("portalMove.installAdd")}</li>
            <li>{t("portalMove.installRemove")}</li>
          </ol>
        </details>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <a href={url} className={galaxyButtonClass("primary", "md", "min-h-12")}>
          {t("portalShell.openExpectedPortal", { portal: name })}
        </a>
        <GalaxyButton
          variant="secondary"
          size="md"
          className="min-h-12"
          onClick={() => {
            setDismissed(true);
            try {
              window.sessionStorage.setItem(DISMISS_KEY, "1");
            } catch {
              // Without storage the notice returns on the next load.
            }
          }}
        >
          {t("portalMove.later")}
        </GalaxyButton>
      </div>
    </GalaxyCard>
  );
}
