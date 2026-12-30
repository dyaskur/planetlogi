import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useParams,
} from "@tanstack/react-router";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { detectInitialLocale } from "../../i18n/init";
import { LandingPage } from "../../routes/$locale/(marketing)/LandingPage";
import { PricingPage } from "../../routes/$locale/pricing/PricingPage";
import { HelpPage } from "../../routes/$locale/help/HelpPage";
import { WhatsNewPage } from "../../routes/$locale/whats-new/WhatsNewPage";
import { LeaderboardPage } from "../../routes/$locale/leaderboard/LeaderboardPage";
import { AdminPortalRedirectPage } from "../../routes/$locale/admin-redirect/AdminPortalRedirectPage";
import { PortalLocaleLayout, PortalRootLayout } from "../shared/PortalRootLayout";
import { PortalNotFound } from "../shared/PortalNotFound";
import { PortalChooserPage } from "./PortalChooserPage";
import { PublicShell } from "./PublicShell";

const rootRoute = createRootRoute({ component: PortalRootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    const locale = detectInitialLocale();
    throw redirect({ to: "/$locale/landing", params: { locale } });
  },
});

const localeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$locale",
  component: PortalLocaleLayout,
});

const localeIndexRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/",
  component: function PublicLocaleIndex() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <LandingPage locale={normalizeLocale(locale)} portalMode="public" />;
  },
});

const landingRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/landing",
  component: function PublicLandingView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <LandingPage locale={normalizeLocale(locale)} portalMode="public" />;
  },
});

const adminRedirectRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin",
  component: function PublicAdminRedirectView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const adminRedirectSplatRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin/$",
  component: function PublicAdminRedirectSplatView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const publicShellRoute = createRoute({
  getParentRoute: () => localeRoute,
  id: "shell",
  component: PublicShell,
});

const portalsRoute = createRoute({
  getParentRoute: () => publicShellRoute,
  path: "/portals",
  component: function PublicPortalsView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <PortalChooserPage locale={normalizeLocale(locale)} />;
  },
});

function createChooserRoute(
  path: string,
  ambiguous: boolean,
  targetRoute: "home" | "register" = "home"
) {
  return createRoute({
    getParentRoute: () => publicShellRoute,
    path,
    component: function PublicChooserView() {
      const { locale } = useParams({ strict: false }) as { locale?: string };
      return (
        <PortalChooserPage
          locale={normalizeLocale(locale)}
          ambiguous={ambiguous}
          targetRoute={targetRoute}
        />
      );
    },
  });
}

const pricingRoute = createRoute({
  getParentRoute: () => publicShellRoute,
  path: "/pricing",
  component: function PublicPricingView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <PricingPage locale={normalizeLocale(locale)} portalMode="public" />;
  },
});

const helpRoute = createRoute({
  getParentRoute: () => publicShellRoute,
  path: "/help",
  component: function PublicHelpView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <HelpPage locale={normalizeLocale(locale)} />;
  },
});

const whatsNewRoute = createRoute({
  getParentRoute: () => publicShellRoute,
  path: "/whats-new",
  component: function PublicWhatsNewView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <WhatsNewPage locale={normalizeLocale(locale)} portalMode="public" />;
  },
});

const leaderboardRoute = createRoute({
  getParentRoute: () => publicShellRoute,
  path: "/leaderboard",
  component: function PublicLeaderboardView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <LeaderboardPage locale={normalizeLocale(locale)} portalMode="public" />;
  },
});

const notFoundSplatRoute = createRoute({
  getParentRoute: () => publicShellRoute,
  path: "/$",
  component: function PublicNotFoundView() {
    return <PortalNotFound homeTo="/$locale/landing" />;
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  localeRoute.addChildren([
    localeIndexRoute,
    landingRoute,
    adminRedirectRoute,
    adminRedirectSplatRoute,
    publicShellRoute.addChildren([
      portalsRoute,
      createChooserRoute("/login", false),
      createChooserRoute("/register", false, "register"),
      createChooserRoute("/forgot-password", false),
      createChooserRoute("/assignments", true),
      createChooserRoute("/profile-settings", true),
      createChooserRoute("/profile-settings/subscription", true),
      createChooserRoute("/report/print", true),
      createChooserRoute("/help/tickets", true),
      pricingRoute,
      helpRoute,
      whatsNewRoute,
      leaderboardRoute,
      notFoundSplatRoute,
    ]),
  ]),
]);

export function createPublicRouter(history?: Parameters<typeof createRouter>[0]["history"]) {
  return createRouter({ routeTree, history });
}

export const router = createPublicRouter();
