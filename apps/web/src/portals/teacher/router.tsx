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
import { ForgotPasswordPage } from "../../routes/$locale/(auth)/forgot-password/ForgotPasswordPage";
import { TeacherPortalPage } from "../../routes/$locale/teacher/TeacherPortalPage";
import { ClassReportCardPrintPage } from "../../routes/$locale/teacher/ClassReportCardPrintPage";
import { ProfileSettingsPage } from "../../routes/$locale/profile-settings/ProfileSettingsPage";
import { HelpPage } from "../../routes/$locale/help/HelpPage";
import { HelpTicketsPage } from "../../routes/$locale/help/HelpTicketsPage";
import { WhatsNewPage } from "../../routes/$locale/whats-new/WhatsNewPage";
import { AdminPortalRedirectPage } from "../../routes/$locale/admin-redirect/AdminPortalRedirectPage";
import { PortalLocaleLayout, PortalRootLayout } from "../shared/PortalRootLayout";
import { PortalNotFound } from "../shared/PortalNotFound";
import { parseLoginSearch } from "../../config/returnPath";
import { PortalRoleGate } from "../shared/PortalRoleGate";
import { TeacherShell } from "./TeacherShell";

const TEACHER_ALLOWED_ROLES = ["TEACHER", "SCHOOL_ADMIN", "ADMIN"] as const;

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
    throw redirect({ to: "/$locale/teacher", params: { locale: normalizeLocale(params.locale) } });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/login",
  validateSearch: parseLoginSearch,
  component: function TeacherLoginView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const { next } = loginRoute.useSearch();
    return <LoginPage locale={normalizeLocale(locale)} portalMode="teacher" nextPath={next} />;
  },
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/forgot-password",
  component: function TeacherForgotPasswordView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <ForgotPasswordPage locale={normalizeLocale(locale)} portalMode="teacher" />;
  },
});

const adminRedirectRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin",
  component: function TeacherAdminRedirectView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const adminRedirectSplatRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin/$",
  component: function TeacherAdminRedirectSplatView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const classReportPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/teacher/classes/$classId/report/print",
  component: function TeacherClassReportPrintView() {
    const { locale, classId } = useParams({ strict: false }) as {
      locale?: string;
      classId?: string;
    };
    const normalized = normalizeLocale(locale);
    return (
      <PortalRoleGate
        locale={normalized}
        portal="teacher"
        allowedRoles={TEACHER_ALLOWED_ROLES}
        hideOnExpiry={true}
      >
        <ClassReportCardPrintPage locale={normalized} classId={classId ?? ""} />
      </PortalRoleGate>
    );
  },
});

const teacherShellRoute = createRoute({
  getParentRoute: () => localeRoute,
  id: "shell",
  component: TeacherShell,
});

function withTeacherGate(render: (locale: ReturnType<typeof normalizeLocale>) => React.ReactNode) {
  return function TeacherProtectedRouteView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const normalized = normalizeLocale(locale);
    return (
      <PortalRoleGate
        locale={normalized}
        portal="teacher"
        allowedRoles={TEACHER_ALLOWED_ROLES}
        hideOnExpiry={true}
      >
        {render(normalized)}
      </PortalRoleGate>
    );
  };
}

const teacherRoute = createRoute({
  getParentRoute: () => teacherShellRoute,
  path: "/teacher",
  component: withTeacherGate((locale) => <TeacherPortalPage locale={locale} />),
});
const profileSettingsRoute = createRoute({
  getParentRoute: () => teacherShellRoute,
  path: "/profile-settings",
  component: withTeacherGate((locale) => <ProfileSettingsPage locale={locale} />),
});
const helpTicketsRoute = createRoute({
  getParentRoute: () => teacherShellRoute,
  path: "/help/tickets",
  component: withTeacherGate((locale) => <HelpTicketsPage locale={locale} />),
});
const helpRoute = createRoute({
  getParentRoute: () => teacherShellRoute,
  path: "/help",
  component: function TeacherHelpView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <HelpPage locale={normalizeLocale(locale)} />;
  },
});
const whatsNewRoute = createRoute({
  getParentRoute: () => teacherShellRoute,
  path: "/whats-new",
  component: function TeacherWhatsNewView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <WhatsNewPage locale={normalizeLocale(locale)} portalMode="teacher" />;
  },
});
const notFoundSplatRoute = createRoute({
  getParentRoute: () => teacherShellRoute,
  path: "/$",
  component: function TeacherNotFoundView() {
    return <PortalNotFound homeTo="/$locale/teacher" />;
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  localeRoute.addChildren([
    localeIndexRoute,
    loginRoute,
    forgotPasswordRoute,
    adminRedirectRoute,
    adminRedirectSplatRoute,
    classReportPrintRoute,
    teacherShellRoute.addChildren([
      teacherRoute,
      profileSettingsRoute,
      helpRoute,
      helpTicketsRoute,
      whatsNewRoute,
      notFoundSplatRoute,
    ]),
  ]),
]);

export function createTeacherRouter(history?: Parameters<typeof createRouter>[0]["history"]) {
  return createRouter({ routeTree, history });
}

export const router = createTeacherRouter();
