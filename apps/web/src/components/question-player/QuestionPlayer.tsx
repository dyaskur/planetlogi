import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Flag, HelpCircle, PlayCircle, Sparkles, Volume2 } from "lucide-react";
import type { RenderedQuestion, WorkedSolution } from "@planetlogi/api-client";
import { DifficultyMeter, GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { endSpeechTurn, takeSpeechTurn } from "../speechTurn";
import { ConfirmDialog } from "../ConfirmDialog";
import {
  isNeuralTtsReady,
  playAudioUrl,
  prefetchTts,
  speakWebSpeech,
  stopSharedAudio,
  unlockSharedAudio,
  warmTtsCapability,
} from "../ttsAudio";
import { answerText, formatAnswerForLocale } from "./answerText";
import { DiagramRenderer } from "./DiagramRenderer";
import { QuestionReportDialog } from "./QuestionReportDialog";
import { MathToolsDrawer } from "./tools/MathToolsDrawer";

export type PlayerMode = "DAILY_ORBIT" | "GALAXY_TRAINING" | "SPACE_ACADEMY" | "ASTRO_QUIZ";

export interface QuestionPlayerProps {
  mode: PlayerMode;
  question: RenderedQuestion;
  locale: "en" | "id";
  locked?: boolean;
  isCorrect?: boolean | null;
  initialRetryUnlocked?: boolean;
  submittedAnswer?: Record<string, string>;
  workedSolution?: WorkedSolution | null;
  /** Shown above the result, where a child looks after sending an answer. */
  resultNote?: string;
  submitting?: boolean;
  saving?: boolean;
  /** AstroQuiz: the shown answer is stored on the server. */
  answerSaved?: boolean;
  onSubmit: (answers: Record<string, string>) => Promise<void> | void;
  onSkip?: () => Promise<void> | void;
  onNext?: () => void;
  nextLabel?: string;
  /** May return a promise; "Saved" is shown only after it resolves, unless it resolves to false. */
  onSaveDraft?: (answers: Record<string, string>) => void | Promise<unknown>;
  onDraftChange?: (answers: Record<string, string>) => void;
  initialHintStage?: number;
  assisted?: boolean;
  /** Independent mastery checks disable all hint controls and panels. */
  hintsEnabled?: boolean;
  /** Academy uses this to reveal one server-tracked stage at a time. */
  onRevealHint?: (expectedStage: number) => Promise<number | void> | number | void;
  extraHeaderActions?: React.ReactNode;
}

const stopReading = () => {
  stopSharedAudio();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
};

export function QuestionPlayer(props: QuestionPlayerProps) {
  return <QuestionPlayerInner key={props.question.id} {...props} />;
}

function QuestionPlayerInner({
  mode,
  question,
  locale,
  locked = false,
  isCorrect = null,
  initialRetryUnlocked = false,
  submittedAnswer,
  workedSolution,
  resultNote,
  submitting = false,
  saving = false,
  answerSaved = false,
  onSubmit,
  onSkip,
  onNext,
  nextLabel,
  onSaveDraft,
  onDraftChange,
  initialHintStage = 0,
  assisted = false,
  hintsEnabled = true,
  onRevealHint,
  extraHeaderActions,
}: QuestionPlayerProps) {
  const { t } = useTranslation("player");
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string> | null>(null);
  const [showHint, setShowHint] = useState(false);
  const stagedHints = question.stagedHints ?? [];
  const clampedInitialHintStage = Math.min(
    stagedHints.length,
    Math.max(0, initialHintStage)
  );
  const [hintStage, setHintStage] = useState(clampedInitialHintStage);
  const effectiveHintStage = Math.min(
    stagedHints.length,
    Math.max(hintStage, clampedInitialHintStage)
  );
  const [hintRevealing, setHintRevealing] = useState(false);
  const hintRevealLockRef = useRef(false);
  const hintRevealLastAtRef = useRef(0);
  const hintPanelRef = useRef<HTMLDivElement | null>(null);
  const focusHintPanelRef = useRef(false);
  const [showSkipConfirm, setShowSkipConfirm] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [retryUnlocked, setRetryUnlocked] = useState(
    () => mode === "SPACE_ACADEMY" && initialRetryUnlocked
  );
  const [answerRequired, setAnswerRequired] = useState(false);
  const draftRevision = useRef(0);
  const speechGenRef = useRef(0);
  const answerRefs = useRef<Record<string, HTMLInputElement | HTMLButtonElement | null>>({});
  const reportButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    void warmTtsCapability();
    const stopSelf = () => {
      speechGenRef.current += 1;
      stopReading();
    };
    return () => {
      stopSelf();
      endSpeechTurn(stopSelf);
    };
  }, []);

  const answerLocked =
    locked && !(mode === "SPACE_ACADEMY" && retryUnlocked && isCorrect === false);
  const effectiveLocked = answerLocked || submitting;
  const answers = (answerLocked ? submittedAnswer : draftAnswers ?? submittedAnswer) ?? {};
  const graded = locked && isCorrect !== null;
  const correctChoiceKey = graded ? workedSolution?.correctAnswers?.choice : undefined;
  // The child's own answer stays as typed; only the correct one follows the locale.
  const submittedAnswerText = answerText(question, submittedAnswer);

  // An AstroQuiz answer is saved now and graded only when the whole paper is submitted.
  const submitLabelKey =
    mode === "SPACE_ACADEMY"
      ? "checkAnswer"
      : mode !== "ASTRO_QUIZ"
        ? "submitAnswer"
        : onNext
          ? "saveAndNext"
          : answerSaved
            ? "saved"
            : "saveAnswer";

  const hasStagedHints = stagedHints.length > 0;
  const stagedHintsExhausted = hasStagedHints && effectiveHintStage >= stagedHints.length;
  const hintUsed = assisted || effectiveHintStage > 0;
  const hintRevealDisabled =
    !hintsEnabled || Boolean(locked && (isCorrect === true || workedSolution));

  useEffect(() => {
    if (!focusHintPanelRef.current || !stagedHintsExhausted) return;
    focusHintPanelRef.current = false;
    hintPanelRef.current?.focus();
  }, [effectiveHintStage, stagedHintsExhausted]);

  async function revealStagedHint(event?: React.MouseEvent<HTMLButtonElement>) {
    if (!hintsEnabled || !hasStagedHints || stagedHintsExhausted || hintRevealDisabled) return;
    if (event && event.detail > 1) return;
    const expectedStage = effectiveHintStage;
    if (!onRevealHint) {
      const now = Date.now();
      if (now - hintRevealLastAtRef.current < 250) return;
      hintRevealLastAtRef.current = now;
      const next = Math.min(stagedHints.length, expectedStage + 1);
      if (next >= stagedHints.length) focusHintPanelRef.current = true;
      setHintStage(next);
      return;
    }
    if (hintRevealLockRef.current) return;
    hintRevealLockRef.current = true;
    setHintRevealing(true);
    try {
      const nextStage = await onRevealHint(expectedStage);
      const resolved =
        typeof nextStage === "number"
          ? Math.min(stagedHints.length, Math.max(expectedStage, nextStage))
          : Math.min(stagedHints.length, expectedStage + 1);
      if (resolved >= stagedHints.length) focusHintPanelRef.current = true;
      setHintStage(resolved);
    } catch {
      // Keep the current hint stage and draft intact when the reveal request fails.
    } finally {
      setHintRevealing(false);
      hintRevealLockRef.current = false;
    }
  }

  function speakQuestion() {
    if (typeof window === "undefined") return;
    unlockSharedAudio();
    const text = question.ttsText || question.stem;
    const rate = question.grade <= 2 ? 0.92 : 1.0;
    const stopSelf = () => {
      speechGenRef.current += 1;
      stopReading();
    };
    const gen = ++speechGenRef.current;
    takeSpeechTurn(stopSelf);
    stopReading();
    if (isNeuralTtsReady()) {
      void prefetchTts(text, locale).then((url) => {
        if (speechGenRef.current !== gen) return;
        if (url) {
          playAudioUrl(url, {
            onError: () => {
              if (speechGenRef.current !== gen) return;
              speakWebSpeech(text, locale, { rate });
            },
          });
        } else {
          speakWebSpeech(text, locale, { rate });
        }
      });
      return;
    }
    speakWebSpeech(text, locale, { rate });
  }

  function handleFieldChange(key: string, val: string) {
    const next = { ...answers, [key]: val };
    draftRevision.current += 1;
    setSavedNotice(false);
    setAnswerRequired(false);
    setDraftAnswers(next);
    onDraftChange?.(next);
  }

  const parts =
    question.parts && question.parts.length > 0 ? question.parts : [{ key: "answer" }];

  const segments = question.stem.split(/_{2,}|□/u);
  const inline = question.inputType === "multi_numeric" && segments.length === parts.length + 1;

  function answerInput(part: (typeof parts)[number], index: number) {
    return (
      <input
        id={`ans-${part.key}`}
        aria-label={part.label || t("answerInputLabel", { index: index + 1 })}
        type="text"
        inputMode={question.inputType === "fraction" ? "text" : "decimal"}
        disabled={effectiveLocked}
        ref={(el) => {
          answerRefs.current[part.key] = el;
        }}
        value={answers[part.key] ?? ""}
        onChange={(e) => handleFieldChange(part.key, e.target.value)}
        placeholder={question.inputType === "fraction" ? t("fractionPlaceholder") : "?"}
        className={`${inline ? "mx-1 w-20" : "w-36"} min-h-12 rounded-xl border-2 border-slate-300 bg-white px-4 text-lg font-extrabold text-slate-900 planetlogi-tabular focus:border-[#6366F1] focus:outline-none disabled:bg-slate-100`}
      />
    );
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (effectiveLocked || submitting) return;
    if (question.inputType === "mcq" && question.options) {
      const choice = (answers.choice ?? "").trim();
      if (!choice || !question.options.some((opt) => opt.key === choice)) {
        setAnswerRequired(true);
        const firstKey = question.options[0]?.key;
        if (firstKey) answerRefs.current[`choice:${firstKey}`]?.focus();
        return;
      }
    } else {
      const missing = parts.find((part) => (answers[part.key] ?? "").trim() === "");
      if (missing) {
        setAnswerRequired(true);
        answerRefs.current[missing.key]?.focus();
        return;
      }
    }
    setAnswerRequired(false);
    setRetryUnlocked(false);
    try {
      await onSubmit(answers);
    } catch {
      // Caller mutation handles error state & auth modals; keep draft intact.
    }
  }

  return (
    <div className="space-y-4">
      {/* Crisp Light Study Surface for glare-free elementary reading (>14:1 contrast) */}
      <GalaxyCard surface="paper" className="space-y-5 p-5 sm:p-7">
        {/* Question Header Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-800">
              {question.skillName}
            </span>
            <span className="font-mono text-xs text-slate-500">{question.id}</span>
            <DifficultyMeter
              level={(Math.min(5, Math.max(1, question.difficulty)) as 1 | 2 | 3 | 4 | 5)}
              label={t("common:a11y.difficulty", {
                level: Math.min(5, Math.max(1, question.difficulty)),
              })}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={speakQuestion}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-indigo-50 cursor-pointer"
            >
              <Volume2 className="h-4 w-4 text-[#6366F1]" aria-hidden="true" />
              <span>{t("readAloud")}</span>
            </button>
            {hasStagedHints && !stagedHintsExhausted && !hintRevealDisabled ? (
              <button
                type="button"
                disabled={hintRevealing}
                aria-expanded={effectiveHintStage > 0}
                aria-controls={effectiveHintStage > 0 ? "question-hint-panel" : undefined}
                onClick={(event) => void revealStagedHint(event)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-60 cursor-pointer"
              >
                <HelpCircle className="h-4 w-4 text-amber-500" aria-hidden="true" />
                <span>{effectiveHintStage > 0 ? t("nextHint") : t("hint")}</span>
              </button>
            ) : !hasStagedHints && !hintRevealDisabled && question.hints && question.hints.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowHint((h) => !h)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
              >
                <HelpCircle className="h-4 w-4 text-amber-500" aria-hidden="true" />
                <span>{t("hint")}</span>
              </button>
            ) : null}
            {question.videoTutorialId && mode !== "SPACE_ACADEMY" ? (
              <a
                href={`/${locale}/academy?grade=${question.grade}&lesson=${encodeURIComponent(question.videoTutorialId)}`}
                className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-cyan-50"
              >
                <PlayCircle className="h-4 w-4 text-cyan-600" aria-hidden="true" />
                <span>{t("videoTutorial")}</span>
              </a>
            ) : null}
            {extraHeaderActions}
            <button
              ref={reportButtonRef}
              type="button"
              onClick={() => setShowFeedback(true)}
              className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-200 px-2.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("reportQuestion")}</span>
            </button>
          </div>
        </div>

        {/* HOTS Recommended Heuristic Tag */}
        {question.heuristicName ? (
          <div className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-purple-800">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("recommendedHeuristic", { name: question.heuristicName })}</span>
          </div>
        ) : null}

        <form onSubmit={handleFormSubmit} className="space-y-4">
          {/* Question Stem */}
          <p className="text-lg sm:text-xl font-semibold leading-relaxed text-[#111827]">
            {inline ? segments.map((text, index) => {
              const part = parts[index];
              return (
                <span key={index}>
                  {text}
                  {part ? (
                    <span className="inline-flex items-baseline gap-1 align-baseline">
                      {part.label ? (
                        <label
                          htmlFor={`ans-${part.key}`}
                          className="text-xs font-bold uppercase text-slate-600"
                        >
                          {part.label}
                        </label>
                      ) : null}
                      {part.prefix ? (
                        <span className="text-base font-bold text-slate-700">{part.prefix}</span>
                      ) : null}
                      {answerInput(part, index)}
                      {part.suffix ? (
                        <span className="text-base font-semibold text-slate-700">{part.suffix}</span>
                      ) : null}
                    </span>
                  ) : null}
                </span>
              );
            }) : question.stem}
          </p>

          {/* Optional Visual Diagram */}
          {question.diagram ? <DiagramRenderer diagram={question.diagram} /> : null}

          {/* Optional Hint Box */}
          {hintsEnabled && hasStagedHints && effectiveHintStage > 0 ? (
            <div
              ref={hintPanelRef}
              id="question-hint-panel"
              role="status"
              aria-live="polite"
              tabIndex={-1}
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
                {t("hintProgress", { current: effectiveHintStage, total: stagedHints.length })}
                {hintUsed ? ` • ${t("hintUsed")}` : ""}
              </p>
              <ol className="list-decimal pl-5 space-y-1">
                {stagedHints.slice(0, effectiveHintStage).map((hint, idx) => (
                  <li key={idx}>{hint}</li>
                ))}
              </ol>
            </div>
          ) : hintsEnabled && !hasStagedHints && showHint && question.hints.length > 0 ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              💡 {question.hints[0]}
            </div>
          ) : null}

          {inline ? null : question.inputType === "mcq" && question.options ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {question.options.map((opt) => {
                const selected = answers.choice === opt.key;
                const isCorrectOption =
                  correctChoiceKey != null &&
                  opt.key.toUpperCase() === correctChoiceKey.toUpperCase();
                const isChosenWrong = graded && selected && !isCorrectOption;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={effectiveLocked}
                    ref={(el) => {
                      answerRefs.current[`choice:${opt.key}`] = el;
                    }}
                    aria-pressed={selected}
                    onClick={() => handleFieldChange("choice", opt.key)}
                    className={`min-h-14 rounded-xl border-2 px-4 py-3 text-left text-base font-bold transition-colors cursor-pointer ${
                      isCorrectOption
                        ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                        : isChosenWrong
                          ? "border-red-400 bg-red-50 text-red-950"
                          : selected
                            ? "border-[#6366F1] bg-indigo-50 text-indigo-950"
                            : "border-slate-300 bg-white text-slate-900 hover:border-indigo-300"
                    }`}
                  >
                    <span className="mr-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-xs font-extrabold">
                      {opt.key}
                    </span>
                    {opt.label}
                    {isCorrectOption ? (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-extrabold text-white">
                        <span aria-hidden="true">✓</span>
                        <span>{t("correctAnswer")}</span>
                      </span>
                    ) : isChosenWrong ? (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-extrabold text-white">
                        <span aria-hidden="true">✕</span>
                        <span>{t("yourAnswer")}</span>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-4">
              {parts.map((part, index) => (
                <div key={part.key} className="space-y-1">
                  {part.label ? (
                    <label
                      htmlFor={`ans-${part.key}`}
                      className="block text-xs font-bold uppercase text-slate-600"
                    >
                      {part.label}
                    </label>
                  ) : null}
                  <div className="flex items-center gap-2">
                    {part.prefix ? (
                      <span className="text-base font-bold text-slate-700">{part.prefix}</span>
                    ) : null}
                    {answerInput(part, index)}
                    {part.suffix ? (
                      <span className="text-base font-semibold text-slate-700">{part.suffix}</span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {answerRequired && !effectiveLocked ? (
            <p
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900"
            >
              {t("answerRequired")}
            </p>
          ) : null}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {!effectiveLocked ? (
              <GalaxyButton type="submit" size="lg" disabled={submitting}>
                {t(submitLabelKey)}
              </GalaxyButton>
            ) : null}

            {mode === "SPACE_ACADEMY" && locked && isCorrect === false && !retryUnlocked ? (
              <>
                <GalaxyButton
                  type="button"
                  variant="gold"
                  size="lg"
                  onClick={() => setRetryUnlocked(true)}
                >
                  {t("tryAgain")}
                </GalaxyButton>
                {hasStagedHints && !stagedHintsExhausted && !hintRevealDisabled ? (
                  <button
                    type="button"
                    disabled={hintRevealing}
                    aria-expanded={effectiveHintStage > 0}
                    aria-controls={effectiveHintStage > 0 ? "question-hint-panel" : undefined}
                    onClick={(event) => void revealStagedHint(event)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 text-sm font-bold text-amber-900 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-60 cursor-pointer"
                  >
                    <HelpCircle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    <span>{effectiveHintStage > 0 ? t("nextHint") : t("hint")}</span>
                  </button>
                ) : hintsEnabled &&
                  !hasStagedHints &&
                  question.hints &&
                  question.hints.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={showHint}
                    onClick={() => setShowHint((h) => !h)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 text-sm font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                  >
                    <HelpCircle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    <span>{t("hint")}</span>
                  </button>
                ) : null}
              </>
            ) : null}

            {mode === "SPACE_ACADEMY" && onSaveDraft ? (
              <GalaxyButton
                type="button"
                variant="secondary"
                disabled={submitting || saving}
                onClick={async () => {
                  const revision = draftRevision.current;
                  setSavedNotice(false);
                  try {
                    const saved = await onSaveDraft(answers);
                    if (saved !== false && draftRevision.current === revision) setSavedNotice(true);
                  } catch {
                    // Keep "Save draft" available; the page shows the error.
                  }
                }}
              >
                {savedNotice ? t("saved") : t("saveDraft")}
              </GalaxyButton>
            ) : null}

            {!effectiveLocked && onSkip && (mode !== "DAILY_ORBIT" || !hasStagedHints || stagedHintsExhausted) ? (
              <button
                type="button"
                onClick={() => setShowSkipConfirm(true)}
                className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {t(mode === "DAILY_ORBIT" ? "orbitShowAnswer" : "showAnswer")}
              </button>
            ) : null}

            {locked && onNext ? (
              <GalaxyButton type="button" variant="gold" size="lg" onClick={onNext}>
                {nextLabel ?? t("nextQuestion")} →
              </GalaxyButton>
            ) : null}
          </div>
        </form>

        {/* Feedback Banner & Worked Solution */}
        {locked && isCorrect !== null ? (
          <div
            className={`rounded-2xl border-2 p-4 space-y-3 ${
              isCorrect
                ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                : "border-amber-400 bg-amber-50 text-amber-950"
            }`}
          >
            {resultNote ? (
              <p role="status" className="text-sm font-bold">
                {resultNote}
              </p>
            ) : null}
            <p className="text-base font-extrabold">
              {isCorrect
                ? `🎉 ${t("correctBanner")}`
                : `✨ ${t(workedSolution ? "wrongBanner" : "wrongBannerRetry")}`}
            </p>
            {workedSolution ? (
              <div className="space-y-2 border-t border-black/10 pt-3">
                <p className="text-xs font-bold uppercase tracking-wider opacity-80">
                  {t("workedSolution")}
                </p>
                {!isCorrect && submittedAnswerText ? (
                  <p className="text-sm font-bold">
                    {t("yourAnswer")}:{" "}
                    <span className="font-mono">{submittedAnswerText}</span>
                  </p>
                ) : null}
                <p className="text-sm font-bold">
                  {t("correctAnswer")}:{" "}
                  <span className="font-mono">
                    {answerText(question, workedSolution.correctAnswers, {
                      formatValue: (value) => formatAnswerForLocale(value, locale),
                    })}
                  </span>
                </p>
                <ol className="list-decimal pl-5 space-y-2 text-sm">
                  {workedSolution.steps.map((step, idx) => (
                    <li key={idx} className="space-y-2">
                      <span>{step.text}</span>
                      {step.diagram ? <DiagramRenderer diagram={step.diagram} /> : null}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        ) : null}
      </GalaxyCard>

      {/* 4 Interactive On-Screen Math Working Tools */}
      <MathToolsDrawer />

      {/* Skip Confirmation Modal */}
      <ConfirmDialog
        open={showSkipConfirm}
        title={t("skipConfirmTitle")}
        description={t("skipConfirmBody")}
        cancelLabel={t("cancel")}
        confirmLabel={t("confirmSkip")}
        confirmVariant="danger"
        onCancel={() => setShowSkipConfirm(false)}
        onConfirm={async () => {
          setShowSkipConfirm(false);
          try {
            await onSkip?.();
          } catch {
            // Caller mutation handles error state & auth modals.
          }
        }}
      />

      <QuestionReportDialog
        question={question}
        mode={mode}
        open={showFeedback}
        onClose={() => {
          setShowFeedback(false);
          reportButtonRef.current?.focus();
        }}
      />
    </div>
  );
}
