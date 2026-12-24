import { useEffect, useState } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { LandingView, checkLandingDemoAnswer } from "./LandingView";

export function LandingPage({ locale }: { locale: Locale }) {
  const [demoAnswer, setDemoAnswer] = useState("");
  const [demoState, setDemoState] = useState<"idle" | "correct" | "wrong">("idle");
  const [demoAttempt, setDemoAttempt] = useState(0);

  const { seoTitle, seoDescription } = resources[locale].marketing.landing;
  useEffect(() => {
    document.title = seoTitle;
    document.querySelector('meta[name="description"]')?.setAttribute("content", seoDescription);
  }, [seoTitle, seoDescription]);

  return (
    <LandingView
      locale={locale}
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
