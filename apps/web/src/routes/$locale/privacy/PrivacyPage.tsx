import { useTranslation } from "react-i18next";
import { resources, type Locale } from "@planetlogi/i18n";
import { GalaxyCard } from "@planetlogi/ui";
import { PRIVACY_NOTICE_VERSION } from "../../../config/privacyNotice";

/** What parents agree to. A change in meaning needs a new PRIVACY_NOTICE_VERSION. */
export function PrivacyPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("marketing");
  const { sections } = resources[locale].marketing.privacy;
  const date = new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${PRIVACY_NOTICE_VERSION}T00:00:00Z`));

  return (
    <GalaxyCard className="mx-auto max-w-3xl space-y-6 p-6 sm:p-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold text-white">{t("privacy.title")}</h1>
        <p className="text-sm text-slate-300">{t("privacy.version", { date })}</p>
        <p className="text-base leading-relaxed text-slate-100">{t("privacy.intro")}</p>
      </div>
      {Object.entries(sections).map(([key, section]) => (
        <section key={key} aria-labelledby={`privacy-${key}`} className="space-y-2">
          <h2 id={`privacy-${key}`} className="text-xl font-bold text-cyan-200">
            {section.title}
          </h2>
          <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed text-slate-200">
            {Object.entries(section.items).map(([item, text]) => (
              <li key={item}>{text}</li>
            ))}
          </ul>
        </section>
      ))}
    </GalaxyCard>
  );
}
