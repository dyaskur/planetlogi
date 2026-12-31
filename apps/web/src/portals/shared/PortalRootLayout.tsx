import { useEffect } from "react";
import { Outlet, useParams } from "@tanstack/react-router";
import { normalizeLocale, type Locale } from "@planetlogi/i18n/config";
import { setAppLocale } from "../../i18n/init";
import { usePageTitle } from "../../i18n/pageTitle";
import { useHydrateSession } from "../../store/useHydrateSession";

export function PortalRootLayout() {
  useHydrateSession();
  return <Outlet />;
}

export function PortalLocaleLayout() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale: Locale = normalizeLocale(params.locale);

  useEffect(() => {
    void setAppLocale(locale);
  }, [locale]);
  usePageTitle(locale);

  return <Outlet />;
}
