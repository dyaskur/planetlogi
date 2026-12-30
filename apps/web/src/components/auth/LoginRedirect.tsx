import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { Locale } from "@planetlogi/i18n/config";
import { sanitizeReturnPath } from "../../config/returnPath";
import { wasSignedInThisVisit } from "../../store/signedInThisVisit";

/**
 * Sends a signed-out visitor to login once, remembering the page they opened. After signing out
 * there is no page to return to, so the next person on a shared device starts at their own home.
 *
 * Shells render again on every location change, and <Navigate> with a search object navigates
 * again on every render, so together they never settle.
 */
export function LoginRedirect({
  locale,
  returnPrefixes,
}: {
  locale: Locale;
  returnPrefixes: readonly string[];
}) {
  const navigate = useNavigate();
  const [next] = useState(() =>
    wasSignedInThisVisit()
      ? null
      : sanitizeReturnPath(`${window.location.pathname}${window.location.search}`, {
          locale,
          allowedPrefixes: returnPrefixes,
        })
  );
  useEffect(() => {
    void navigate({
      to: "/$locale/login",
      params: { locale },
      // Portal routers are typed separately from the combined router.
      search: (next ? { next } : {}) as never,
      replace: true,
    });
  }, [navigate, locale, next]);
  return null;
}
