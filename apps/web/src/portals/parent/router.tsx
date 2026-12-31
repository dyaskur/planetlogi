import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useParams,
} from "@tanstack/react-router";
import { normalizeLocale } from "@planetlogi/i18n/config";
import { detectInitialLocale } from "../../i18n/init";
import { LoginPage } from "../../routes/$locale/(auth)/login/LoginPage";
import { RegisterPage } from "../../routes/$locale/(auth)/register/RegisterPage";
import { ForgotPasswordPage } from "../../routes/$locale/(auth)/forgot-password/ForgotPasswordPage";
import { ParentPortalPage } from "../../routes/$locale/parent/ParentPortalPage";
import { AssignmentsPage } from "../../routes/$locale/assignments/AssignmentsPage";
import { ProfileSettingsPage } from "../../routes/$locale/profile-settings/ProfileSettingsPage";
import { SubscriptionPage } from "../../routes/$locale/profile-settings/subscription/SubscriptionPage";
import {
  StudentReportCardPrintPage,
  parseStudentReportPrintSearch,
} from "../../routes/$locale/report/StudentReportCardPrintPage";
import { HelpPage } from "../../routes/$locale/help/HelpPage";
import { HelpTicketsPage } from "../../routes/$locale/help/HelpTicketsPage";
import { PricingPage } from "../../routes/$locale/pricing/PricingPage";
import { WhatsNewPage } from "../../routes/$locale/whats-new/WhatsNewPage";
import { PrivacyPage } from "../../routes/$locale/privacy/PrivacyPage";
import { AdminPortalRedirectPage } from "../../routes/$locale/admin-redirect/AdminPortalRedirectPage";
import { parseLoginSearch, parseParentAssignChildId, parseParentAssignSkill } from "../../config/returnPath";
import { PortalLocaleLayout, PortalRootLayout } from "../shared/PortalRootLayout";
import { PortalNotFound } from "../shared/PortalNotFound";
import { ParentLockGate } from "./ParentLockGate";
import { lockParentNow } from "./parentLock";
import { ParentShell } from "./ParentShell";

const rootRoute = createRootRoute({ component: PortalRootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    const locale = detectInitialLocale();
    // Installed apps start here. Home sends signed-out visitors on to login.
    throw redirect({ to: "/$locale", params: { locale } });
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
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/$locale/parent", params: { locale: normalizeLocale(params.locale) } });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/login",
  validateSearch: parseLoginSearch,
  component: function ParentLoginView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const search = loginRoute.useSearch();
    return (
      <LoginPage locale={normalizeLocale(locale)} portalMode="parent" nextPath={search.next} />
    );
  },
});

const registerRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/register",
  component: function ParentRegisterView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <RegisterPage locale={normalizeLocale(locale)} portalMode="parent" />;
  },
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/forgot-password",
  component: function ParentForgotPasswordView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <ForgotPasswordPage locale={normalizeLocale(locale)} portalMode="parent" />;
  },
});

const adminRedirectRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin",
  component: function ParentAdminRedirectView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const adminRedirectSplatRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin/$",
  component: function ParentAdminRedirectSplatView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const studentReportPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/report/print",
  validateSearch: parseStudentReportPrintSearch,
  component: function ParentStudentReportPrintView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const normalized = normalizeLocale(locale);
    const search = studentReportPrintRoute.useSearch();
    return (
      <ParentLockGate locale={normalized}>
        <StudentReportCardPrintPage locale={normalized} search={search} portalMode="parent" />
      </ParentLockGate>
    );
  },
});

const parentShellRoute = createRoute({
  getParentRoute: () => localeRoute,
  id: "shell",
  component: ParentShell,
});

function withParentGate(
  render: (locale: ReturnType<typeof normalizeLocale>) => React.ReactNode,
  requireConsent = true
) {
  return function ParentProtectedRouteView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const normalized = normalizeLocale(locale);
    return (
      <ParentLockGate locale={normalized} trackInactivity={false} requireConsent={requireConsent}>
        {render(normalized)}
      </ParentLockGate>
    );
  };
}

const parentRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/parent",
  component: withParentGate((locale) => (
    <ParentPortalPage
      locale={locale}
      onReauthRequired={() => void lockParentNow("reauth", { notifyServer: false })}
    />
  )),
});
const parentAssignmentsNewRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/parent/assignments/new",
  validateSearch: (raw: Record<string, unknown>): { skill?: string; childId?: string } => ({
    skill: parseParentAssignSkill(raw.skill),
    childId: parseParentAssignChildId(raw.childId),
  }),
  component: function ParentAssignmentsNewView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const normalized = normalizeLocale(locale);
    const search = parentAssignmentsNewRoute.useSearch();
    return (
      <ParentLockGate locale={normalized} trackInactivity={false}>
        <AssignmentsPage
          locale={normalized}
          portalMode="parent"
          initialOpenBuilder={true}
          initialSkillCode={search.skill}
          initialChildId={search.childId}
        />
      </ParentLockGate>
    );
  },
});
const assignmentsRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/assignments",
  component: withParentGate((locale) => <AssignmentsPage locale={locale} portalMode="parent" />),
});
const profileSettingsRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/profile-settings",
  component: withParentGate((locale) => (
    <ProfileSettingsPage
      locale={locale}
      onReauthRequired={() => void lockParentNow("reauth", { notifyServer: false })}
    />
  )),
});
const subscriptionRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/profile-settings/subscription",
  component: withParentGate((locale) => <SubscriptionPage locale={locale} />),
});
const helpTicketsRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/help/tickets",
  component: withParentGate((locale) => <HelpTicketsPage locale={locale} />, false),
});
const helpRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/help",
  component: function ParentHelpView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <HelpPage locale={normalizeLocale(locale)} />;
  },
});
const pricingRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/pricing",
  component: function ParentPricingView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <PricingPage locale={normalizeLocale(locale)} portalMode="parent" />;
  },
});
const whatsNewRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/whats-new",
  component: function ParentWhatsNewView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <WhatsNewPage locale={normalizeLocale(locale)} portalMode="parent" />;
  },
});
const privacyRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/privacy",
  component: function ParentPrivacyView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <PrivacyPage locale={normalizeLocale(locale)} />;
  },
});

const notFoundSplatRoute = createRoute({
  getParentRoute: () => parentShellRoute,
  path: "/$",
  component: function ParentNotFoundView() {
    return <PortalNotFound homeTo="/$locale/parent" />;
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  localeRoute.addChildren([
    localeIndexRoute,
    loginRoute,
    registerRoute,
    forgotPasswordRoute,
    adminRedirectRoute,
    adminRedirectSplatRoute,
    studentReportPrintRoute,
    parentShellRoute.addChildren([
      parentRoute,
      parentAssignmentsNewRoute,
      assignmentsRoute,
      profileSettingsRoute,
      subscriptionRoute,
      helpRoute,
      helpTicketsRoute,
      pricingRoute,
      whatsNewRoute,
      privacyRoute,
      notFoundSplatRoute,
    ]),
  ]),
]);

export function createParentRouter(history?: Parameters<typeof createRouter>[0]["history"]) {
  return createRouter({ routeTree, history });
}

export const router = createParentRouter();
