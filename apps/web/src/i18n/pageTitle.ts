import { useEffect } from "react";
import { useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n/config";

/** Text key of the page name for each path after the locale. The longest match wins. */
export const PAGE_TITLE_KEYS: Record<string, string> = {
  login: "common:nav.signIn",
  register: "auth:register.title",
  "forgot-password": "auth:resetPassword.title",
  dashboard: "common:nav.home",
  "daily-orbit": "common:apps.dailyOrbit",
  streak: "common:nav.streak",
  training: "common:apps.galaxyTraining",
  report: "common:nav.report",
  "report/print": "reports:studentCard.title",
  "exp-level": "training:expLevel.title",
  academy: "common:apps.spaceAcademy",
  "astro-quiz": "common:apps.astroQuiz",
  assignments: "common:apps.assignments",
  "profile-settings": "common:nav.profileSettings",
  "profile-settings/subscription": "common:nav.mySubscription",
  help: "common:nav.help",
  "help/tickets": "portals:help.tickets.title",
  "super-nova": "common:apps.superNova",
  stories: "common:apps.planetStories",
  "astro-buddy": "stories:customization.buddyTitle",
  showcase: "common:apps.showcase",
  achievement: "stories:badges.title",
  "star-duels": "common:apps.starDuels",
  "star-crew": "common:apps.starCrew",
  events: "social:events.title",
  "brain-galaxy": "common:apps.brainGalaxy",
  "whats-new": "common:nav.whatsNew",
  leaderboard: "common:nav.leaderboard",
  pricing: "marketing:pricing.title",
  privacy: "marketing:privacy.title",
  parent: "common:nav.parentPortal",
  "parent/assignments/new": "portals:assignments.builderTitle",
  teacher: "common:nav.teacherPortal",
  "teacher/classes": "reports:classCard.title",
  admin: "common:nav.adminCms",
  portals: "portals:portalChooser.title",
};

/** The landing page sets its own title, and "/" only redirects. */
const OWN_TITLE = new Set(["", "landing"]);

/** Text key for a path such as "/id/help/tickets", or null when the page sets its own title. */
export function pageTitleKey(pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean).slice(1);
  if (OWN_TITLE.has(segments.join("/"))) return null;
  for (let length = segments.length; length > 0; length -= 1) {
    const key = PAGE_TITLE_KEYS[segments.slice(0, length).join("/")];
    if (key) return key;
  }
  return "common:notFound.title";
}

/** Puts the name of the page in the browser tab, in the language of the page. */
export function usePageTitle(locale: Locale): void {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { i18n } = useTranslation();
  const key = pageTitleKey(pathname);

  useEffect(() => {
    if (key) document.title = `${i18n.t(key, { lng: locale })} — PlanetLogi`;
  }, [i18n, key, locale]);
}
