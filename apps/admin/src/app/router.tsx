import { useEffect } from "react";
import {
  Link,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useParams,
  type RouterHistory,
} from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { normalizeLocale, type Locale } from "@planetlogi/i18n/config";
import { galaxyButtonClass } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";
import { AdminLoginPage } from "../auth/AdminLoginPage";
import { AdminRoleGate } from "../auth/AdminRoleGate";
import { useAuthStore } from "../auth/authStore";
import { AdminCmsPage } from "../features/cms/AdminCmsPage";
import { ADMIN_APP_NAMESPACE } from "../i18n/adminAppI18n";
import { detectInitialLocale, setAppLocale } from "../i18n/init";

function RootLayout() {
  const hydrate = useAuthStore((s) => s.hydrate);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  return <Outlet />;
}

function LocaleLayout() {
  const params = useParams({ from: "/$locale" });
  const locale: Locale = normalizeLocale(params.locale);

  useEffect(() => {
    void setAppLocale(locale);
  }, [locale]);

  return <Outlet />;
}

function NotFoundView() {
  const params = useParams({ from: "/$locale" });
  const locale: Locale = normalizeLocale(params.locale);
  const { t } = useTranslation(ADMIN_APP_NAMESPACE);

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex items-center justify-center px-4 py-6">
      <GalaxyCard className="w-full max-w-md space-y-4 p-6 text-center">
        <h1 className="text-2xl font-extrabold text-white">{t("notFoundTitle")}</h1>
        <p className="text-sm text-slate-300">{t("notFoundBody")}</p>
        <Link
          to="/$locale"
          params={{ locale }}
          className={galaxyButtonClass("primary", "md", "min-h-11")}
        >
          {t("backToAdmin")}
        </Link>
      </GalaxyCard>
    </div>
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/$locale", params: { locale: detectInitialLocale() } });
  },
});

const localeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$locale",
  component: LocaleLayout,
});

const loginRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/login",
  component: function AdminLoginRouteView() {
    const { locale } = useParams({ from: "/$locale/login" });
    return <AdminLoginPage locale={normalizeLocale(locale)} />;
  },
});

const adminHomeRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/",
  component: function AdminHomeRouteView() {
    const { locale } = useParams({ from: "/$locale" });
    const normalized = normalizeLocale(locale);
    return (
      <AdminRoleGate locale={normalized}>
        <AdminCmsPage locale={normalized} />
      </AdminRoleGate>
    );
  },
});

const legacyAdminRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/$locale", params: { locale: normalizeLocale(params.locale) } });
  },
});

const notFoundRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/$",
  component: NotFoundView,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  localeRoute.addChildren([loginRoute, adminHomeRoute, legacyAdminRoute, notFoundRoute]),
]);

export function createAdminRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    defaultNotFoundComponent: NotFoundView,
  });
}

export const router = createAdminRouter();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
