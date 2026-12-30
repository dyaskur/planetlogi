import { useEffect, useState } from "react";
import {
  Link,
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useLocation,
  useNavigate,
  useParams,
} from "@tanstack/react-router";
import { normalizeLocale, type Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { useTranslation } from "react-i18next";
import { detectInitialLocale, setAppLocale } from "./i18n/init";
import { TopNavShell } from "./components/shell/TopNavShell";
import { PortalMoveGate } from "./components/portal-move/PortalMoveGate";
import { PortalMoveNotice } from "./components/portal-move/PortalMoveNotice";
import { ParentReauthModal, openParentReauthModal } from "./components/auth/ParentReauthModal";
import { LoginPage } from "./routes/$locale/(auth)/login/LoginPage";
import { RegisterPage } from "./routes/$locale/(auth)/register/RegisterPage";
import { ForgotPasswordPage } from "./routes/$locale/(auth)/forgot-password/ForgotPasswordPage";
import { DashboardPreviewPage } from "./routes/$locale/dashboard/DashboardPreviewPage";
import { DailyOrbitPage } from "./routes/$locale/daily-orbit/DailyOrbitPage";
import { StreakPage } from "./routes/$locale/streak/StreakPage";
import { TrainingPage } from "./routes/$locale/training/TrainingPage";
import { parseAcademySearch, parseTrainingSearch } from "./routes/$locale/training/practiceContext";
import {
  PARENT_ALLOWED_RETURN_PREFIXES,
  parseParentAssignChildId,
  parseParentAssignSkill,
  sanitizeReturnPath,
} from "./config/returnPath";
import { ReportPage } from "./routes/$locale/report/ReportPage";
import {
  StudentReportCardPrintPage,
  parseStudentReportPrintSearch,
} from "./routes/$locale/report/StudentReportCardPrintPage";
import { ClassReportCardPrintPage } from "./routes/$locale/teacher/ClassReportCardPrintPage";
import { ExpLevelPage } from "./routes/$locale/exp-level/ExpLevelPage";
import { SpaceAcademyPage } from "./routes/$locale/academy/SpaceAcademyPage";
import { AstroQuizPage } from "./routes/$locale/astro-quiz/AstroQuizPage";
import { AstroQuizPrintPage } from "./routes/$locale/astro-quiz/AstroQuizPrintPage";
import { AssignmentsPage } from "./routes/$locale/assignments/AssignmentsPage";
import { ProfileSettingsPage } from "./routes/$locale/profile-settings/ProfileSettingsPage";
import { ParentPortalPage } from "./routes/$locale/parent/ParentPortalPage";
import { HelpPage } from "./routes/$locale/help/HelpPage";
import { HelpTicketsPage } from "./routes/$locale/help/HelpTicketsPage";
import { WhatsNewPage } from "./routes/$locale/whats-new/WhatsNewPage";
import { SuperNovaPage } from "./routes/$locale/super-nova/SuperNovaPage";
import { PlanetStoriesPage } from "./routes/$locale/stories/PlanetStoriesPage";
import { AstroBuddyPage } from "./routes/$locale/astro-buddy/AstroBuddyPage";
import { GalaxyShowcasePage } from "./routes/$locale/showcase/GalaxyShowcasePage";
import { AchievementBadgesPage } from "./routes/$locale/achievement/AchievementBadgesPage";
import { StarDuelsPage } from "./routes/$locale/star-duels/StarDuelsPage";
import { parseStarDuelsSearch } from "./routes/$locale/star-duels/duelTabs";
import { StarCrewPage } from "./routes/$locale/star-crew/StarCrewPage";
import { LeaderboardPage } from "./routes/$locale/leaderboard/LeaderboardPage";
import { EventsPage } from "./routes/$locale/events/EventsPage";
import { BrainGalaxyPage } from "./routes/$locale/brain-galaxy/BrainGalaxyPage";
import { TeacherPortalPage } from "./routes/$locale/teacher/TeacherPortalPage";
import { AdminPortalRedirectPage } from "./routes/$locale/admin-redirect/AdminPortalRedirectPage";
import { LandingPage } from "./routes/$locale/(marketing)/LandingPage";
import { PricingPage } from "./routes/$locale/pricing/PricingPage";
import { SubscriptionPage } from "./routes/$locale/profile-settings/subscription/SubscriptionPage";
import { useAuthStore } from "./store/authStore";
import { useHydrateSession } from "./store/useHydrateSession";

function RootLayout() {
  useHydrateSession();
  return <Outlet />;
}

function LocaleLayout() {
  const params = useParams({ from: "/$locale" });
  const locale: Locale = normalizeLocale(params.locale);

  useEffect(() => {
    void setAppLocale(locale);
  }, [locale]);

  return (
    <PortalMoveGate>
      <Outlet />
    </PortalMoveGate>
  );
}

// Shell pages a signed-out visitor may open. Every other shell page shows personal student,
// parent, teacher or admin data, so guests are sent to the login page instead of seeing
// placeholder accounts. The API enforces the same rule with 401 responses.
const GUEST_SHELL_SEGMENTS = new Set(["pricing", "help", "leaderboard", "whats-new"]);

function isGuestShellPath(pathname: string): boolean {
  const [, , segment] = pathname.split("/");
  return segment !== undefined && GUEST_SHELL_SEGMENTS.has(segment);
}

// Redirects once. ShellLayout renders again on every location change, and <Navigate> with a
// search object navigates again on every render, so together they never settle.
function LoginRedirect({ locale }: { locale: Locale }) {
  const navigate = useNavigate();
  const [next] = useState(() =>
    sanitizeReturnPath(`${window.location.pathname}${window.location.search}`, {
      locale,
      allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
    })
  );
  useEffect(() => {
    void navigate({
      to: "/$locale/login",
      params: { locale },
      search: next ? { next } : {},
      replace: true,
    });
  }, [navigate, locale, next]);
  return null;
}

function ShellLayout() {
  const params = useParams({ from: "/$locale" });
  const locale: Locale = normalizeLocale(params.locale);
  const location = useLocation();
  const { user, hydrated, hydrationError, hydrate } = useAuthStore();
  const { t } = useTranslation("common");

  if (!isGuestShellPath(location.pathname)) {
    if (!hydrated && hydrationError) {
      return (
        <TopNavShell locale={locale}>
          <GalaxyCard className="mx-auto max-w-xl space-y-4">
            <p role="alert">{t("sessionError")}</p>
            <GalaxyButton onClick={() => void hydrate()}>{t("sessionRetry")}</GalaxyButton>
          </GalaxyCard>
        </TopNavShell>
      );
    }
    if (!hydrated) return null;
    if (!user) return <LoginRedirect locale={locale} />;
  }

  return (
    <TopNavShell locale={locale}>
      <PortalMoveNotice locale={locale} />
      <Outlet />
      <ParentReauthModal />
    </TopNavShell>
  );
}

function RoleGate({ locale, roles, children }: { locale: Locale; roles: string[]; children: React.ReactNode }) {
  const { user, hydrated, hydrationError, hydrate } = useAuthStore();
  const { t } = useTranslation("common");
  if (!hydrated && hydrationError) return <GalaxyCard className="mx-auto max-w-xl space-y-4"><p role="alert">{t("sessionError")}</p><GalaxyButton onClick={() => void hydrate()}>{t("sessionRetry")}</GalaxyButton></GalaxyCard>;
  if (!hydrated) return null;
  if (!user) return <Navigate to="/$locale/login" params={{ locale }} />;
  if (!roles.includes(user.role)) return <Navigate to="/$locale/dashboard" params={{ locale }} />;
  return children;
}

function NotFoundRoute() {
  const { locale } = useParams({ from: "/$locale/shell/$" });
  const norm = normalizeLocale(locale);
  const { t } = useTranslation("common");
  const user = useAuthStore((s) => s.user);
  const target = user ? "/$locale/dashboard" : "/$locale";

  return (
    <GalaxyCard className="mx-auto max-w-2xl text-center py-12 space-y-4">
      <p className="text-sm font-bold tracking-widest text-cyan-300 uppercase">404</p>
      <h1 className="text-2xl font-extrabold text-white">{t("notFound.title")}</h1>
      <p className="text-sm text-slate-300">{t("notFound.description")}</p>
      <div className="pt-2">
        <Link
          to={target}
          params={{ locale: norm }}
          className={galaxyButtonClass("primary", "md")}
        >
          {t("notFound.backHome")}
        </Link>
      </div>
    </GalaxyCard>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    const locale = detectInitialLocale();
    throw redirect({ to: "/$locale/login", params: { locale } });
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
  validateSearch: (raw: Record<string, unknown>): { next?: string } => ({
    next: typeof raw.next === "string" && raw.next.trim() ? raw.next.trim() : undefined,
  }),
  component: function LoginRouteView() {
    const { locale } = useParams({ from: "/$locale/login" });
    const search = loginRoute.useSearch();
    return <LoginPage locale={normalizeLocale(locale)} nextPath={search.next} />;
  },
});

const registerRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/register",
  component: function RegisterRouteView() {
    const { locale } = useParams({ from: "/$locale/register" });
    return <RegisterPage locale={normalizeLocale(locale)} />;
  },
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/forgot-password",
  component: function ForgotPasswordRouteView() {
    const { locale } = useParams({ from: "/$locale/forgot-password" });
    return <ForgotPasswordPage locale={normalizeLocale(locale)} />;
  },
});

const localeIndexRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/",
  component: function LocaleIndex() {
    const { locale } = useParams({ from: "/$locale" });
    return <LandingPage locale={normalizeLocale(locale)} />;
  },
});

const landingRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/landing",
  component: function LandingRouteView() {
    const { locale } = useParams({ from: "/$locale/landing" });
    return <LandingPage locale={normalizeLocale(locale)} />;
  },
});

// Dedicated chromeless A4 Print Worksheet Route (no dark Galaxy navbar!)
const astroQuizPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/astro-quiz/print/$paperCode",
  component: function AstroQuizPrintView() {
    const { locale, paperCode } = useParams({ from: "/$locale/astro-quiz/print/$paperCode" });
    return <AstroQuizPrintPage locale={normalizeLocale(locale)} paperCode={paperCode} />;
  },
});

// Dedicated chromeless A4 Report Card Print Routes
const studentReportPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/report/print",
  validateSearch: parseStudentReportPrintSearch,
  component: function StudentReportPrintView() {
    const { locale } = useParams({ from: "/$locale/report/print" });
    const search = studentReportPrintRoute.useSearch();
    return <StudentReportCardPrintPage locale={normalizeLocale(locale)} search={search} />;
  },
});

const classReportPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/teacher/classes/$classId/report/print",
  component: function ClassReportPrintView() {
    const { locale, classId } = useParams({
      from: "/$locale/teacher/classes/$classId/report/print",
    });
    return <ClassReportCardPrintPage locale={normalizeLocale(locale)} classId={classId} />;
  },
});

const appShellRoute = createRoute({
  getParentRoute: () => localeRoute,
  id: "shell",
  component: ShellLayout,
});

const dashboardRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/dashboard",
  component: function DashboardRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/dashboard" });
    return <DashboardPreviewPage locale={normalizeLocale(locale)} />;
  },
});

const dailyOrbitRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/daily-orbit",
  component: function DailyOrbitRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/daily-orbit" });
    return <DailyOrbitPage locale={normalizeLocale(locale)} />;
  },
});

const streakRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/streak",
  component: function StreakRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/streak" });
    return <StreakPage locale={normalizeLocale(locale)} />;
  },
});

const trainingRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/training",
  validateSearch: parseTrainingSearch,
  component: function TrainingRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/training" });
    return <TrainingPage locale={normalizeLocale(locale)} />;
  },
});

const reportRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/report",
  component: function ReportRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/report" });
    return <ReportPage locale={normalizeLocale(locale)} />;
  },
});

const expLevelRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/exp-level",
  component: function ExpLevelRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/exp-level" });
    return <ExpLevelPage locale={normalizeLocale(locale)} />;
  },
});

const academyRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/academy",
  validateSearch: parseAcademySearch,
  component: function AcademyRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/academy" });
    return <SpaceAcademyPage locale={normalizeLocale(locale)} />;
  },
});

const astroQuizRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/astro-quiz",
  component: function AstroQuizRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/astro-quiz" });
    return <AstroQuizPage locale={normalizeLocale(locale)} />;
  },
});

const assignmentsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/assignments",
  component: function AssignmentsRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/assignments" });
    return <AssignmentsPage locale={normalizeLocale(locale)} />;
  },
});

const profileSettingsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/profile-settings",
  component: function ProfileSettingsRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/profile-settings" });
    return (
      <ProfileSettingsPage
        locale={normalizeLocale(locale)}
        onReauthRequired={openParentReauthModal}
      />
    );
  },
});

const parentPortalRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/parent",
  component: function ParentPortalRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/parent" });
    return (
      <ParentPortalPage
        locale={normalizeLocale(locale)}
        onReauthRequired={openParentReauthModal}
      />
    );
  },
});

const parentAssignmentsNewRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/parent/assignments/new",
  validateSearch: (raw: Record<string, unknown>): { skill?: string; childId?: string } => ({
    skill: parseParentAssignSkill(raw.skill),
    childId: parseParentAssignChildId(raw.childId),
  }),
  component: function ParentAssignmentsNewRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/parent/assignments/new" });
    const search = parentAssignmentsNewRoute.useSearch();
    return (
      <AssignmentsPage
        locale={normalizeLocale(locale)}
        initialOpenBuilder={true}
        initialSkillCode={search.skill}
        initialChildId={search.childId}
      />
    );
  },
});

const whatsNewRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/whats-new",
  component: function WhatsNewRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/whats-new" });
    return <WhatsNewPage locale={normalizeLocale(locale)} />;
  },
});

const helpRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/help",
  component: function HelpRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/help" });
    return <HelpPage locale={normalizeLocale(locale)} />;
  },
});

const helpTicketsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/help/tickets",
  component: function HelpTicketsRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/help/tickets" });
    return <HelpTicketsPage locale={normalizeLocale(locale)} />;
  },
});

const superNovaRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/super-nova",
  component: function SuperNovaRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/super-nova" });
    return <SuperNovaPage locale={normalizeLocale(locale)} />;
  },
});

const storiesRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/stories",
  component: function StoriesRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/stories" });
    return <PlanetStoriesPage locale={normalizeLocale(locale)} />;
  },
});

const astroBuddyRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/astro-buddy",
  component: function AstroBuddyRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/astro-buddy" });
    return <AstroBuddyPage locale={normalizeLocale(locale)} />;
  },
});

const showcaseRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/showcase",
  component: function ShowcaseRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/showcase" });
    return <GalaxyShowcasePage locale={normalizeLocale(locale)} />;
  },
});

const achievementRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/achievement",
  component: function AchievementRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/achievement" });
    return <AchievementBadgesPage locale={normalizeLocale(locale)} />;
  },
});

const starDuelsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/star-duels",
  validateSearch: parseStarDuelsSearch,
  component: function StarDuelsRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/star-duels" });
    return <StarDuelsPage locale={normalizeLocale(locale)} />;
  },
});

const starCrewRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/star-crew",
  component: function StarCrewRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/star-crew" });
    return <StarCrewPage locale={normalizeLocale(locale)} />;
  },
});

const leaderboardRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/leaderboard",
  component: function LeaderboardRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/leaderboard" });
    return <LeaderboardPage locale={normalizeLocale(locale)} />;
  },
});

const eventsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/events",
  component: function EventsRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/events" });
    return <EventsPage locale={normalizeLocale(locale)} />;
  },
});

const brainGalaxyRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/brain-galaxy",
  component: function BrainGalaxyRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/brain-galaxy" });
    const normalized = normalizeLocale(locale);
    return <RoleGate locale={normalized} roles={["STUDENT"]}><BrainGalaxyPage locale={normalized} /></RoleGate>;
  },
});

const teacherRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/teacher",
  component: function TeacherRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/teacher" });
    const normalized = normalizeLocale(locale);
    return <RoleGate locale={normalized} roles={["TEACHER", "SCHOOL_ADMIN", "ADMIN"]}><TeacherPortalPage locale={normalized} /></RoleGate>;
  },
});

const adminRedirectRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin",
  component: function AdminRedirectRouteView() {
    const { locale } = useParams({ from: "/$locale/admin" });
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const adminRedirectSplatRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin/$",
  component: function AdminRedirectSplatRouteView() {
    const { locale } = useParams({ from: "/$locale/admin/$" });
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const pricingRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/pricing",
  component: function PricingRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/pricing" });
    return <PricingPage locale={normalizeLocale(locale)} />;
  },
});

const subscriptionRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/profile-settings/subscription",
  component: function SubscriptionRouteView() {
    const { locale } = useParams({ from: "/$locale/shell/profile-settings/subscription" });
    return <SubscriptionPage locale={normalizeLocale(locale)} />;
  },
});

const notFoundSplatRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: "/$",
  component: NotFoundRoute,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  localeRoute.addChildren([
    loginRoute,
    registerRoute,
    forgotPasswordRoute,
    adminRedirectRoute,
    adminRedirectSplatRoute,
    localeIndexRoute,
    landingRoute,
    astroQuizPrintRoute,
    studentReportPrintRoute,
    classReportPrintRoute,
    appShellRoute.addChildren([
      dashboardRoute,
      dailyOrbitRoute,
      streakRoute,
      trainingRoute,
      reportRoute,
      expLevelRoute,
      academyRoute,
      astroQuizRoute,
      assignmentsRoute,
      profileSettingsRoute,
      parentPortalRoute,
      parentAssignmentsNewRoute,
      helpRoute,
      helpTicketsRoute,
      whatsNewRoute,
      superNovaRoute,
      storiesRoute,
      astroBuddyRoute,
      showcaseRoute,
      achievementRoute,
      starDuelsRoute,
      starCrewRoute,
      leaderboardRoute,
      eventsRoute,
      brainGalaxyRoute,
      teacherRoute,
      pricingRoute,
      subscriptionRoute,
      notFoundSplatRoute,
    ]),
  ]),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
