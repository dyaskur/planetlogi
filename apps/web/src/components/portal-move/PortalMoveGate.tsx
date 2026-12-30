import { useEffect, useState, type ReactNode } from "react";
import { buildMovedUrl } from "../../config/portalMove";
import { hasSavedDuelAnswers } from "../../routes/$locale/star-duels/duelAnswers";
import { useAuthStore } from "../../store/authStore";

// Signing out here should end on this site's login page, not on another host.
let signedInThisVisit = false;
useAuthStore.subscribe((state) => {
  if (state.user) signedInThisVisit = true;
});

/**
 * Sends signed-out visitors with an old bookmark to the portal that now owns the page. Anyone
 * with a session, or a device that still holds unsent duel answers, stays on this site.
 */
export function PortalMoveGate({ children }: { children: ReactNode }) {
  // Only the address this visit opened with can be an old bookmark.
  const [movedUrl] = useState(() => buildMovedUrl(window.location.pathname, window.location.search));
  const signedOut = useAuthStore((s) => s.hydrated && !s.user);
  const target =
    movedUrl && signedOut && !signedInThisVisit && !hasSavedDuelAnswers() ? movedUrl : null;

  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  return target ? null : children;
}
