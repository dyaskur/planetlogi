import { renderToStaticMarkup } from "react-dom/server";
import { resources, type Locale } from "@planetlogi/i18n";
import { LandingView } from "./LandingView";

export interface LandingStaticResult {
  html: string;
  title: string;
  description: string;
  ogLocale: string;
  ogAlternateLocale: string;
}

export function renderLandingStatic(
  locale: Locale,
  options?: { registerHref?: string }
): LandingStaticResult {
  const bundle = resources[locale];
  const landing = bundle.marketing.landing;

  const html = renderToStaticMarkup(
    <LandingView
      locale={locale}
      registerHref={options?.registerHref}
      demoAnswer=""
      demoState="idle"
      demoAttempt={0}
    />
  );

  return {
    html,
    title: landing.seoTitle,
    description: landing.seoDescription,
    ogLocale: locale === "id" ? "id_ID" : "en_US",
    ogAlternateLocale: locale === "id" ? "en_US" : "id_ID",
  };
}
