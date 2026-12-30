import { useEffect } from "react";
import { Outlet, useParams } from "@tanstack/react-router";
import { normalizeLocale, type Locale } from "@planetlogi/i18n/config";
import { setAppLocale } from "../../i18n/init";
import { useAuthStore } from "../../store/authStore";

export function PortalRootLayout() {
  const hydrate = useAuthStore((s) => s.hydrate);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  return <Outlet />;
}

export function PortalLocaleLayout() {
  const params = useParams({ strict: false }) as { locale?: string };
  const locale: Locale = normalizeLocale(params.locale);

  useEffect(() => {
    void setAppLocale(locale);
  }, [locale]);

  return <Outlet />;
}
