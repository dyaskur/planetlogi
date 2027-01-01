import { useEffect, useState } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { ThemeSwitcher } from "../../../components/theme/ThemeSwitcher";
import { buildPortalUrl } from "../../../config/portalUrls";
import { LandingView, checkLandingDemoAnswer, type LandingDemoState } from "./LandingView";

export function LandingPage({
  locale,
  portalMode = "all",
}: {
  locale: Locale;
  portalMode?: "all" | "public";
}) {
  const [demoAnswer, setDemoAnswer] = useState("");
  const [demoState, setDemoState] = useState<LandingDemoState>("idle");
  const [demoAttempt, setDemoAttempt] = useState(0);
  const registerHref =
    buildPortalUrl("parent", locale, "register", {
      allowDevDefault: portalMode === "public",
    }) ?? `/${locale}/register`;

  const { seoTitle, seoDescription } = resources[locale].marketing.landing;
  useEffect(() => {
    document.title = seoTitle;
    document.querySelector('meta[name="description"]')?.setAttribute("content", seoDescription);
  }, [seoTitle, seoDescription]);

  return (
    <LandingView
      locale={locale}
      registerHref={registerHref}
      headerAccessory={<ThemeSwitcher variant="popover" />}
      demoAnswer={demoAnswer}
      demoState={demoState}
      demoAttempt={demoAttempt}
      onDemoAnswerChange={(value) => {
        setDemoAnswer(value);
        if (demoState !== "idle") {
          setDemoState("idle");
        }
      }}
      onDemoSubmit={() => {
        setDemoAttempt((prev) => prev + 1);
        if (!demoAnswer.trim()) setDemoState("empty");
        else setDemoState(checkLandingDemoAnswer(demoAnswer) ? "correct" : "wrong");
      }}
    />
  );
}
