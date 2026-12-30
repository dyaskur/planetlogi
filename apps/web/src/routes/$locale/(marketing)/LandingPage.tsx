import { useEffect, useState } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { buildPortalUrl } from "../../../config/portalUrls";
import { LandingView, checkLandingDemoAnswer } from "./LandingView";

export function LandingPage({
  locale,
  portalMode = "all",
}: {
  locale: Locale;
  portalMode?: "all" | "public";
}) {
  const [demoAnswer, setDemoAnswer] = useState("");
  const [demoState, setDemoState] = useState<"idle" | "correct" | "wrong">("idle");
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
        setDemoState(checkLandingDemoAnswer(demoAnswer) ? "correct" : "wrong");
      }}
    />
  );
}
