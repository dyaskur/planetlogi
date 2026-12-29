import * as common from "./namespaces/common";
import * as auth from "./namespaces/auth";
import * as dashboard from "./namespaces/dashboard";
import * as dailyOrbit from "./namespaces/daily-orbit";
import * as training from "./namespaces/training";
import * as player from "./namespaces/player";
import * as academy from "./namespaces/academy";
import * as astroQuiz from "./namespaces/astro-quiz";
import * as portals from "./namespaces/portals";
import * as stories from "./namespaces/stories";
import * as social from "./namespaces/social";
import * as brainGalaxy from "./namespaces/brain-galaxy";
import * as teacherAdmin from "./namespaces/teacher-admin";
import * as marketing from "./namespaces/marketing";
import * as reports from "./namespaces/reports";
import * as whatsNew from "./namespaces/whats-new";

export * from "./config";
export * from "./format";

export const resources = {
  en: {
    common: common.en,
    auth: auth.en,
    dashboard: dashboard.en,
    "daily-orbit": dailyOrbit.en,
    training: training.en,
    player: player.en,
    academy: academy.en,
    "astro-quiz": astroQuiz.en,
    portals: portals.en,
    stories: stories.en,
    social: social.en,
    "brain-galaxy": brainGalaxy.en,
    "teacher-admin": teacherAdmin.en,
    marketing: marketing.en,
    reports: reports.en,
    "whats-new": whatsNew.en,
  },
  id: {
    common: common.id,
    auth: auth.id,
    dashboard: dashboard.id,
    "daily-orbit": dailyOrbit.id,
    training: training.id,
    player: player.id,
    academy: academy.id,
    "astro-quiz": astroQuiz.id,
    portals: portals.id,
    stories: stories.id,
    social: social.id,
    "brain-galaxy": brainGalaxy.id,
    "teacher-admin": teacherAdmin.id,
    marketing: marketing.id,
    reports: reports.id,
    "whats-new": whatsNew.id,
  },
} as const;
