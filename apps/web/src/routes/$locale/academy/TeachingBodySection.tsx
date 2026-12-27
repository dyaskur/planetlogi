import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AcademyTeachingBody } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { DiagramRenderer } from "../../../components/question-player/DiagramRenderer";

function normalizeAnswer(value: string): string {
  return value.trim().toLowerCase().replaceAll(",", ".").replace(/\s+/g, " ");
}

function parseNumericValue(raw: string): number | null {
  const s = normalizeAnswer(raw);
  if (!s) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  const fracMatch = /^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/.exec(s);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return num / den;
  }
  return null;
}

function answersMatch(userInput: string, candidate: string): boolean {
  const userNorm = normalizeAnswer(userInput);
  const candNorm = normalizeAnswer(candidate);
  if (userNorm === candNorm) return true;
  const userNum = parseNumericValue(userNorm);
  const candNum = parseNumericValue(candNorm);
  if (userNum !== null && candNum !== null) {
    return Math.abs(userNum - candNum) < 1e-9;
  }
  return false;
}

function TryItItem({ item }: { item: AcademyTeachingBody["tryIt"][number] }) {
  const { t } = useTranslation("academy");
  const [value, setValue] = useState("");
  const [state, setState] = useState<"idle" | "hint" | "wrong" | "correct">("idle");
  const accepted = [item.answer, ...(item.accepted ?? [])];
  const normalized = normalizeAnswer(value);

  const checkAnswer = () => {
    if (!normalized) return;
    setState(accepted.some((cand) => answersMatch(normalized, cand)) ? "correct" : "wrong");
  };

  return (
    <div className="space-y-2 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/70 px-3.5 py-3">
      <p className="text-sm font-bold text-white">{item.question}</p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          checkAnswer();
        }}
      >
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (state !== "idle") setState("idle");
          }}
          aria-label={t("teaching.yourAnswer")}
          className="min-h-11 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
        />
        <GalaxyButton type="submit" variant="secondary" disabled={!normalized}>
          {t("teaching.check")}
        </GalaxyButton>
        <GalaxyButton
          type="button"
          variant="secondary"
          onClick={() => {
            if (state !== "correct") setState("hint");
          }}
        >
          {t("teaching.hint")}
        </GalaxyButton>
      </form>
      <div role="status" aria-live="polite" className="min-h-5">
        {state === "hint" ? <p className="text-sm text-cyan-200">{item.hint}</p> : null}
        {state === "correct" ? (
          <p className="text-sm font-bold text-emerald-300">{t("teaching.correct")}</p>
        ) : null}
      </div>
      {state === "wrong" ? (
        <p role="alert" className="text-sm text-amber-200">
          {item.feedbackWrong}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Renders a lesson's authored teaching body (objective, concept,
 * representations, worked examples, misconception, pause-and-try checks,
 * talk/hands-on prompts) before guided practice. Lessons without a body
 * simply don't render this section.
 */
export function TeachingBodySection({ body }: { body: AcademyTeachingBody }) {
  const { t } = useTranslation("academy");
  return (
    <GalaxyCard className="space-y-4">
      <h2 className="text-lg font-extrabold text-white">{t("teaching.title")}</h2>
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase text-cyan-300">{t("teaching.objective")}</p>
        <p className="text-sm text-slate-100">{body.objective}</p>
        <p className="text-xs font-bold uppercase text-slate-400">
          {t("teaching.prerequisite")}
        </p>
        <p className="text-sm text-slate-300">{body.prerequisite}</p>
      </div>
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase text-cyan-300">{t("teaching.concept")}</p>
        <p className="text-sm leading-relaxed text-slate-100">{body.concept}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {body.representations.map((rep) => (
          <div
            key={rep.title}
            className="space-y-2 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/70 px-3.5 py-3"
          >
            <p className="text-sm font-bold text-white">{rep.title}</p>
            {rep.diagram ? <DiagramRenderer diagram={rep.diagram} /> : null}
            <p className="text-sm leading-relaxed text-slate-200">{rep.text}</p>
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase text-cyan-300">
          {t("teaching.workedExamples")}
        </p>
        {body.workedExamples.map((example) => (
          <div
            key={example.prompt}
            className="space-y-1.5 rounded-xl border border-indigo-400/20 bg-[#0B1026]/60 px-3.5 py-3"
          >
            <p className="text-sm font-bold text-white">{example.prompt}</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-200">
              {example.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="text-sm font-bold text-emerald-300">
              {t("teaching.answer")}: {example.answer}
            </p>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3.5 py-3">
        <p className="text-xs font-bold uppercase text-amber-300">
          {t("teaching.misconception")}
        </p>
        <p className="text-sm text-amber-100">{body.misconception.mistake}</p>
        <p className="text-sm leading-relaxed text-slate-100">{body.misconception.correction}</p>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase text-cyan-300">{t("teaching.tryIt")}</p>
        {body.tryIt.map((item) => (
          <TryItItem key={item.question} item={item} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase text-cyan-300">{t("teaching.talk")}</p>
          <p className="text-sm leading-relaxed text-slate-200">{body.talkPrompt}</p>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase text-cyan-300">{t("teaching.handsOn")}</p>
          <p className="text-sm leading-relaxed text-slate-200">{body.handsOn}</p>
        </div>
      </div>
    </GalaxyCard>
  );
}
