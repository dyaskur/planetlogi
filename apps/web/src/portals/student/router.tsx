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
import { DashboardPreviewPage } from "../../routes/$locale/dashboard/DashboardPreviewPage";
import { DailyOrbitPage } from "../../routes/$locale/daily-orbit/DailyOrbitPage";
import { StreakPage } from "../../routes/$locale/streak/StreakPage";
import { TrainingPage } from "../../routes/$locale/training/TrainingPage";
import { parseAcademySearch, parseTrainingSearch } from "../../routes/$locale/training/practiceContext";
import { ReportPage } from "../../routes/$locale/report/ReportPage";
import {
  StudentReportCardPrintPage,
  parseStudentReportPrintSearch,
} from "../../routes/$locale/report/StudentReportCardPrintPage";
import { ExpLevelPage } from "../../routes/$locale/exp-level/ExpLevelPage";
import { SpaceAcademyPage } from "../../routes/$locale/academy/SpaceAcademyPage";
import { AstroQuizPage } from "../../routes/$locale/astro-quiz/AstroQuizPage";
import { AstroQuizPrintPage } from "../../routes/$locale/astro-quiz/AstroQuizPrintPage";
import { AssignmentsPage } from "../../routes/$locale/assignments/AssignmentsPage";
import { ProfileSettingsPage } from "../../routes/$locale/profile-settings/ProfileSettingsPage";
import { HelpPage } from "../../routes/$locale/help/HelpPage";
import { HelpTicketsPage } from "../../routes/$locale/help/HelpTicketsPage";
import { WhatsNewPage } from "../../routes/$locale/whats-new/WhatsNewPage";
import { SuperNovaPage } from "../../routes/$locale/super-nova/SuperNovaPage";
import { PlanetStoriesPage } from "../../routes/$locale/stories/PlanetStoriesPage";
import { AstroBuddyPage } from "../../routes/$locale/astro-buddy/AstroBuddyPage";
import { GalaxyShowcasePage } from "../../routes/$locale/showcase/GalaxyShowcasePage";
import { AchievementBadgesPage } from "../../routes/$locale/achievement/AchievementBadgesPage";
import { StarDuelsPage } from "../../routes/$locale/star-duels/StarDuelsPage";
import { parseStarDuelsSearch } from "../../routes/$locale/star-duels/duelTabs";
import { StarCrewPage } from "../../routes/$locale/star-crew/StarCrewPage";
import { LeaderboardPage } from "../../routes/$locale/leaderboard/LeaderboardPage";
import { EventsPage } from "../../routes/$locale/events/EventsPage";
import { BrainGalaxyPage } from "../../routes/$locale/brain-galaxy/BrainGalaxyPage";
import { PricingPage } from "../../routes/$locale/pricing/PricingPage";
import { AdminPortalRedirectPage } from "../../routes/$locale/admin-redirect/AdminPortalRedirectPage";
import { PortalLocaleLayout, PortalRootLayout } from "../shared/PortalRootLayout";
import { PortalNotFound } from "../shared/PortalNotFound";
import { parseLoginSearch } from "../../config/returnPath";
import { PortalRoleGate } from "../shared/PortalRoleGate";
import { StudentShell } from "./StudentShell";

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
    throw redirect({ to: "/$locale/dashboard", params: { locale: normalizeLocale(params.locale) } });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/login",
  validateSearch: parseLoginSearch,
  component: function StudentLoginView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const { next } = loginRoute.useSearch();
    return <LoginPage locale={normalizeLocale(locale)} portalMode="student" nextPath={next} />;
  },
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/forgot-password",
  component: function StudentForgotPasswordView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <ForgotPasswordPage locale={normalizeLocale(locale)} portalMode="student" />;
  },
});

const adminRedirectRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin",
  component: function StudentAdminRedirectView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const adminRedirectSplatRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/admin/$",
  component: function StudentAdminRedirectSplatView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <AdminPortalRedirectPage locale={normalizeLocale(locale)} />;
  },
});

const astroQuizPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/astro-quiz/print/$paperCode",
  component: function StudentAstroQuizPrintView() {
    const { locale, paperCode } = useParams({ strict: false }) as {
      locale?: string;
      paperCode?: string;
    };
    const normalized = normalizeLocale(locale);
    return (
      <PortalRoleGate
        locale={normalized}
        portal="student"
        allowedRoles={["STUDENT"]}
        hideOnExpiry={false}
      >
        <AstroQuizPrintPage locale={normalized} paperCode={paperCode ?? ""} />
      </PortalRoleGate>
    );
  },
});

const studentReportPrintRoute = createRoute({
  getParentRoute: () => localeRoute,
  path: "/report/print",
  validateSearch: parseStudentReportPrintSearch,
  component: function StudentReportPrintView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const normalized = normalizeLocale(locale);
    const search = studentReportPrintRoute.useSearch();
    return (
      <PortalRoleGate
        locale={normalized}
        portal="student"
        allowedRoles={["STUDENT"]}
        hideOnExpiry={false}
      >
        <StudentReportCardPrintPage locale={normalized} search={search} portalMode="student" />
      </PortalRoleGate>
    );
  },
});

const studentShellRoute = createRoute({
  getParentRoute: () => localeRoute,
  id: "shell",
  component: StudentShell,
});

function withStudentGate(render: (locale: ReturnType<typeof normalizeLocale>) => React.ReactNode) {
  return function StudentProtectedRouteView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    const normalized = normalizeLocale(locale);
    return (
      <PortalRoleGate
        locale={normalized}
        portal="student"
        allowedRoles={["STUDENT"]}
        hideOnExpiry={false}
      >
        {render(normalized)}
      </PortalRoleGate>
    );
  };
}

const dashboardRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/dashboard",
  component: withStudentGate((locale) => <DashboardPreviewPage locale={locale} />),
});
const dailyOrbitRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/daily-orbit",
  component: withStudentGate((locale) => <DailyOrbitPage locale={locale} />),
});
const streakRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/streak",
  component: withStudentGate((locale) => <StreakPage locale={locale} />),
});
const trainingRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/training",
  validateSearch: parseTrainingSearch,
  component: withStudentGate((locale) => <TrainingPage locale={locale} />),
});
const reportRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/report",
  component: withStudentGate((locale) => <ReportPage locale={locale} />),
});
const expLevelRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/exp-level",
  component: withStudentGate((locale) => <ExpLevelPage locale={locale} />),
});
const academyRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/academy",
  validateSearch: parseAcademySearch,
  component: withStudentGate((locale) => <SpaceAcademyPage locale={locale} />),
});
const astroQuizRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/astro-quiz",
  component: withStudentGate((locale) => <AstroQuizPage locale={locale} />),
});
const assignmentsRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/assignments",
  component: withStudentGate((locale) => <AssignmentsPage locale={locale} portalMode="student" />),
});
const profileSettingsRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/profile-settings",
  component: withStudentGate((locale) => <ProfileSettingsPage locale={locale} />),
});
const helpTicketsRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/help/tickets",
  component: withStudentGate((locale) => <HelpTicketsPage locale={locale} />),
});
const superNovaRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/super-nova",
  component: withStudentGate((locale) => <SuperNovaPage locale={locale} />),
});
const storiesRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/stories",
  component: withStudentGate((locale) => <PlanetStoriesPage locale={locale} />),
});
const astroBuddyRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/astro-buddy",
  component: withStudentGate((locale) => <AstroBuddyPage locale={locale} />),
});
const showcaseRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/showcase",
  component: withStudentGate((locale) => <GalaxyShowcasePage locale={locale} />),
});
const achievementRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/achievement",
  component: withStudentGate((locale) => <AchievementBadgesPage locale={locale} />),
});
const starDuelsRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/star-duels",
  validateSearch: parseStarDuelsSearch,
  component: withStudentGate((locale) => <StarDuelsPage locale={locale} />),
});
const starCrewRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/star-crew",
  component: withStudentGate((locale) => <StarCrewPage locale={locale} />),
});
const eventsRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/events",
  component: withStudentGate((locale) => <EventsPage locale={locale} />),
});
const brainGalaxyRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/brain-galaxy",
  component: withStudentGate((locale) => <BrainGalaxyPage locale={locale} />),
});

const helpRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/help",
  component: function StudentHelpView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <HelpPage locale={normalizeLocale(locale)} />;
  },
});
const whatsNewRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/whats-new",
  component: function StudentWhatsNewView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <WhatsNewPage locale={normalizeLocale(locale)} portalMode="student" />;
  },
});
const leaderboardRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/leaderboard",
  component: function StudentLeaderboardView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <LeaderboardPage locale={normalizeLocale(locale)} portalMode="student" />;
  },
});
const pricingRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/pricing",
  component: function StudentPricingView() {
    const { locale } = useParams({ strict: false }) as { locale?: string };
    return <PricingPage locale={normalizeLocale(locale)} portalMode="student" />;
  },
});
const notFoundSplatRoute = createRoute({
  getParentRoute: () => studentShellRoute,
  path: "/$",
  component: function StudentNotFoundView() {
    return <PortalNotFound homeTo="/$locale/dashboard" />;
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
    astroQuizPrintRoute,
    studentReportPrintRoute,
    studentShellRoute.addChildren([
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
      pricingRoute,
      notFoundSplatRoute,
    ]),
  ]),
]);

export function createStudentRouter(history?: Parameters<typeof createRouter>[0]["history"]) {
  return createRouter({ routeTree, history });
}

export const router = createStudentRouter();
