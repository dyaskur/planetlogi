import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { buildMovedUrl } from "../../config/portalMove";
import { hasSavedDuelAnswers } from "../../routes/$locale/star-duels/duelAnswers";
import { useAuthStore } from "../../store/authStore";
import { wasSignedInThisVisit } from "../../store/signedInThisVisit";

/**
 * Sends signed-out visitors with an old bookmark to the portal that now owns the page. Anyone
 * with a session, or a device that still holds unsent duel answers, stays on this site.
 */
export function PortalMoveGate({ children }: { children: ReactNode }) {
  // Only the address this visit opened with can be an old bookmark.
  const [opened] = useState(() => ({
    path: window.location.pathname,
    movedUrl: buildMovedUrl(window.location.pathname, window.location.search),
  }));
  // Someone who has since gone to login must not lose what they are typing there.
  const stillThere = useLocation({ select: (l) => l.pathname === opened.path });
  const signedOut = useAuthStore((s) => s.hydrated && !s.user);
  // Signing out here should end on this site's login page, not on another host.
  const target =
    stillThere && signedOut && !wasSignedInThisVisit() && !hasSavedDuelAnswers()
      ? opened.movedUrl
      : null;

  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  return target ? null : children;
}
