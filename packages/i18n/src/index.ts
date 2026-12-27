import enCommon from "../locales/en/common.json";
import enAuth from "../locales/en/auth.json";
import enDashboard from "../locales/en/dashboard.json";
import enDailyOrbit from "../locales/en/daily-orbit.json";
import enTraining from "../locales/en/training.json";
import enPlayer from "../locales/en/player.json";
import enAcademy from "../locales/en/academy.json";
import enAstroQuiz from "../locales/en/astro-quiz.json";
import enPortals from "../locales/en/portals.json";
import enStories from "../locales/en/stories.json";
import enSocial from "../locales/en/social.json";
import enBrainGalaxy from "../locales/en/brain-galaxy.json";
import enTeacherAdmin from "../locales/en/teacher-admin.json";
import enMarketing from "../locales/en/marketing.json";
import enReports from "../locales/en/reports.json";
import enWhatsNew from "../locales/en/whats-new.json";
import idCommon from "../locales/id/common.json";
import idAuth from "../locales/id/auth.json";
import idDashboard from "../locales/id/dashboard.json";
import idDailyOrbit from "../locales/id/daily-orbit.json";
import idTraining from "../locales/id/training.json";
import idPlayer from "../locales/id/player.json";
import idAcademy from "../locales/id/academy.json";
import idAstroQuiz from "../locales/id/astro-quiz.json";
import idPortals from "../locales/id/portals.json";
import idStories from "../locales/id/stories.json";
import idSocial from "../locales/id/social.json";
import idBrainGalaxy from "../locales/id/brain-galaxy.json";
import idTeacherAdmin from "../locales/id/teacher-admin.json";
import idMarketing from "../locales/id/marketing.json";
import idReports from "../locales/id/reports.json";
import idWhatsNew from "../locales/id/whats-new.json";

export * from "./config";
export * from "./format";

export const resources = {
  en: {
    common: enCommon,
    auth: enAuth,
    dashboard: enDashboard,
    "daily-orbit": enDailyOrbit,
    training: enTraining,
    player: enPlayer,
    academy: enAcademy,
    "astro-quiz": enAstroQuiz,
    portals: enPortals,
    stories: enStories,
    social: enSocial,
    "brain-galaxy": enBrainGalaxy,
    "teacher-admin": enTeacherAdmin,
    marketing: enMarketing,
    reports: enReports,
    "whats-new": enWhatsNew,
  },
  id: {
    common: idCommon,
    auth: idAuth,
    dashboard: idDashboard,
    "daily-orbit": idDailyOrbit,
    training: idTraining,
    player: idPlayer,
    academy: idAcademy,
    "astro-quiz": idAstroQuiz,
    portals: idPortals,
    stories: idStories,
    social: idSocial,
    "brain-galaxy": idBrainGalaxy,
    "teacher-admin": idTeacherAdmin,
    marketing: idMarketing,
    reports: idReports,
    "whats-new": idWhatsNew,
  },
} as const;
