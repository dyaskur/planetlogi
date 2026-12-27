import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  RotateCcw,
} from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { DiagramRenderer } from "../../../components/question-player/DiagramRenderer";
import { loadWorkedExample } from "./examples/loadWorkedExample";
import type { WorkedExampleDTO } from "./examples/types";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; example: WorkedExampleDTO }
  | { status: "missing" }
  | { status: "error" };

interface ExampleStage {
  kind: "understand" | "step" | "answer";
  label: string;
  body: string;
  stepNumber?: number;
  diagram?: WorkedExampleDTO["diagram"];
}

function buildStages(
  example: WorkedExampleDTO,
  labels: {
    stepUnderstand: string;
    stepSolve: (num: number) => string;
    stepAnswer: string;
    answerReady: string;
  }
): ExampleStage[] {
  const stages: ExampleStage[] = [
    {
      kind: "understand",
      label: labels.stepUnderstand,
      body: example.conceptSummary,
      diagram: example.diagram,
    },
  ];

  example.steps.forEach((step, idx) => {
    stages.push({
      kind: "step",
      label: labels.stepSolve(idx + 1),
      body: step.text,
      stepNumber: idx + 1,
      diagram: step.diagram ?? example.diagram,
    });
  });

  stages.push({
    kind: "answer",
    label: labels.stepAnswer,
    body: example.recap ?? labels.answerReady,
    diagram: example.steps[example.steps.length - 1]?.diagram ?? example.diagram,
  });

  return stages;
}

/**
 * Lazy-loaded, read-only bilingual worked example player.
 * Uses separate EN/ID chunks generated from mathengine (or supplemental
 * authored examples for tiny/fixed-answer pools). Never mutates answers,
 * progress, or rewards.
 */
export function WorkedExamplePlayer({
  lessonCode,
  locale,
  title,
  gradeHint,
  onPractice,
  onMissingChange,
}: {
  lessonCode: string;
  locale: Locale;
  title: string;
  gradeHint?: number;
  onPractice?: () => void;
  onMissingChange?: (missing: boolean) => void;
}) {
  const { t } = useTranslation(["academy", "common"]);
  const baseId = useId();
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const onMissingRef = useRef(onMissingChange);

  useEffect(() => {
    onMissingRef.current = onMissingChange;
  }, [onMissingChange]);

  useEffect(() => {
    let active = true;
    loadWorkedExample(lessonCode, locale, gradeHint)
      .then((example) => {
        if (!active) return;
        if (!example) {
          setLoadState({ status: "missing" });
          onMissingRef.current?.(true);
        } else {
          setLoadState({ status: "ready", example });
          setStepIdx(0);
          onMissingRef.current?.(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setLoadState({ status: "error" });
        onMissingRef.current?.(false);
      });
    return () => {
      active = false;
    };
  }, [lessonCode, locale, gradeHint, attempt]);

  if (loadState.status === "loading") {
    return (
      <div
        role="status"
        className="rounded-2xl border border-indigo-400/25 bg-[#0B1026] p-4 text-sm text-slate-300"
      >
        {t("academy:workedExample.loading")}
      </div>
    );
  }

  if (loadState.status === "error") {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4"
      >
        <p className="text-sm font-bold text-amber-100">{t("academy:workedExample.loadError")}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setLoadState({ status: "loading" });
              setAttempt((prev) => prev + 1);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-amber-300/60 bg-amber-500/20 px-4 text-xs font-extrabold text-amber-100 cursor-pointer hover:bg-amber-500/30"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t("common:common.retry")}
          </button>
          {onPractice ? (
            <button
              type="button"
              onClick={onPractice}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#6366F1] px-4 text-xs font-extrabold text-white cursor-pointer hover:bg-[#5558E6]"
            >
              {t("academy:workedExample.goToPractice")}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (loadState.status === "missing") {
    return null;
  }

  const { example } = loadState;
  const stages = buildStages(example, {
    stepUnderstand: t("academy:workedExample.stepUnderstand"),
    stepSolve: (num) => t("academy:workedExample.stepSolve", { num }),
    stepAnswer: t("academy:workedExample.stepAnswer"),
    answerReady: t("academy:workedExample.answerReady"),
  });
  const total = stages.length;
  const activeIdx = Math.max(0, Math.min(total - 1, stepIdx));
  const activeStage = stages[activeIdx]!;
  const isLast = activeIdx >= total - 1;
  const panelId = `${baseId}-panel`;
  const activeTabId = `${baseId}-tab-${activeIdx}`;
  const regionLabel = title || example.conceptTitle;

  const focusTab = (idx: number) => {
    setStepIdx(idx);
    (tabsRef.current?.children[idx] as HTMLElement | undefined)?.focus();
  };

  return (
    <div
      role="region"
      aria-label={regionLabel}
      data-testid="worked-example-player"
      data-source={example.source}
      className="space-y-3 rounded-2xl border border-indigo-200 bg-[#FAFBFD] p-4 text-[#111827]"
    >
      {/* Header distinguishing worked example from real video (no unearned human-review badges) */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-indigo-800">
              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {t("academy:workedExample.badge")}
            </span>
          </div>
          <p className="text-sm font-extrabold text-slate-900 break-words">{regionLabel}</p>
        </div>
        <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
          {t("academy:workedExample.stepProgress", { current: activeIdx + 1, total })}
        </span>
      </div>

      {/* Explicit read-only note (no answers/progress/rewards changed) */}
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600">
        {t("academy:workedExample.readOnlyNote")}
      </p>

      {/* Distinct example problem prompt */}
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
          {t("academy:workedExample.problemLabel")}
        </p>
        <p className="text-sm font-bold leading-relaxed text-slate-900 break-words">
          {example.stem}
        </p>
        {example.options && example.options.length > 0 ? (
          <ul className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2" aria-label={t("academy:workedExample.optionsLabel")}>
            {example.options.map((opt) => (
              <li
                key={opt.key}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                  activeStage.kind === "answer" && example.answer.startsWith(`${opt.key}.`)
                    ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                <span className="font-extrabold">{opt.key}.</span> {opt.label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Optional diagram rendered via existing DiagramRenderer */}
      {activeStage.diagram ? (
        <div className="flex justify-center overflow-x-auto rounded-xl border border-slate-200 bg-white p-3">
          <DiagramRenderer diagram={activeStage.diagram} />
        </div>
      ) : null}

      {/* Active explanation step linked to the selected tab */}
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        aria-live="polite"
        className={`space-y-1.5 rounded-xl border px-3.5 py-3 ${
          activeStage.kind === "answer"
            ? "border-emerald-300 bg-emerald-50"
            : activeStage.kind === "understand"
              ? "border-amber-200 bg-amber-50"
              : "border-cyan-200 bg-cyan-50"
        }`}
      >
        <p
          className={`flex items-center gap-1.5 text-sm font-extrabold ${
            activeStage.kind === "answer"
              ? "text-emerald-950"
              : activeStage.kind === "understand"
                ? "text-amber-950"
                : "text-cyan-950"
          }`}
        >
          {activeStage.kind === "answer" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : activeStage.kind === "understand" ? (
            <Lightbulb className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          ) : null}
          <span>{activeStage.label}</span>
        </p>

        {activeStage.kind === "answer" ? (
          <div className="rounded-lg border border-emerald-400 bg-white px-3 py-2 text-base font-extrabold text-emerald-800 break-words">
            {t("academy:workedExample.answerLabel")}: {example.answer}
          </div>
        ) : null}

        <p
          className={`text-xs font-medium leading-relaxed break-words ${
            activeStage.kind === "answer"
              ? "text-emerald-900"
              : activeStage.kind === "understand"
                ? "text-amber-900"
                : "text-cyan-900"
          }`}
        >
          {activeStage.body}
        </p>
      </div>

      {/* Step selector tabs with ArrowLeft/ArrowRight/Home/End keyboard navigation */}
      <div
        ref={tabsRef}
        className="flex flex-wrap items-center justify-center gap-2"
        role="tablist"
        aria-label={t("academy:workedExample.stepsLabel")}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            focusTab(activeIdx < total - 1 ? activeIdx + 1 : 0);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            focusTab(activeIdx > 0 ? activeIdx - 1 : total - 1);
          } else if (e.key === "Home") {
            e.preventDefault();
            focusTab(0);
          } else if (e.key === "End") {
            e.preventDefault();
            focusTab(total - 1);
          }
        }}
      >
        {stages.map((st, idx) => (
          <button
            key={`${st.kind}-${idx}`}
            id={`${baseId}-tab-${idx}`}
            type="button"
            role="tab"
            aria-selected={idx === activeIdx}
            aria-controls={panelId}
            aria-label={t("academy:workedExample.stepTabLabel", { num: idx + 1, label: st.label })}
            tabIndex={idx === activeIdx ? 0 : -1}
            onClick={() => setStepIdx(idx)}
            className={`min-h-11 min-w-11 rounded-xl border px-3 text-xs font-extrabold cursor-pointer transition-colors ${
              idx === activeIdx
                ? "border-indigo-600 bg-indigo-600 text-white"
                : idx < activeIdx
                  ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                  : "border-slate-300 bg-white text-slate-700 hover:border-indigo-400"
            }`}
          >
            {idx + 1}
          </button>
        ))}
      </div>

      {/* Back / Next / Guided Practice Controls (>=44px touch targets) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setStepIdx(Math.max(0, activeIdx - 1))}
            disabled={activeIdx === 0}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {t("academy:workedExample.prev")}
          </button>

          <button
            type="button"
            onClick={() => setStepIdx(isLast ? 0 : activeIdx + 1)}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-indigo-600 px-4 text-xs font-extrabold text-white cursor-pointer hover:bg-indigo-700"
          >
            {isLast ? (
              <>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {t("academy:workedExample.replay")}
              </>
            ) : (
              <>
                {t("academy:workedExample.next")}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        {onPractice ? (
          <button
            type="button"
            onClick={onPractice}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-600 px-4 text-xs font-extrabold text-white cursor-pointer hover:bg-emerald-700"
          >
            {t("academy:workedExample.goToPractice")}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
