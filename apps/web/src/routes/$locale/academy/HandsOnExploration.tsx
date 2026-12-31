import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
  Sparkles,
  Star,
} from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import {
  getExplorationConfig,
  type CountingExplorationConfig,
  type NumberLineExplorationConfig,
  type PictureGraphExplorationConfig,
} from "./explorationConfigs";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2";

const FEEDBACK_NEUTRAL = "border-indigo-200 bg-indigo-50 text-indigo-900";
const FEEDBACK_SUCCESS = "border-emerald-300 bg-emerald-50 text-emerald-900";
const FEEDBACK_WARN = "border-amber-300 bg-amber-50 text-amber-900";

export function HandsOnExploration({
  skillCode,
  lessonCode = "",
  locale,
  onSkip,
}: {
  skillCode: string | null | undefined;
  lessonCode?: string;
  locale: Locale;
  onSkip?: () => void;
}) {
  const { t } = useTranslation("academy");
  const config = getExplorationConfig(skillCode);
  const [resetVersion, setResetVersion] = useState(0);
  const [replayTick, setReplayTick] = useState(0);
  const shellRef = useRef<HTMLElement>(null);
  const headingId = useId();

  useEffect(() => {
    if (replayTick === 0) return;
    const primary = shellRef.current?.querySelector<HTMLElement>(
      "[data-exploration-primary]",
    );
    primary?.focus();
  }, [replayTick]);

  if (!config) return null;

  const title =
    config.kind === "counting"
      ? t("exploration.counting.title")
      : config.kind === "number_line"
        ? t("exploration.numberLine.title")
        : t("exploration.pictureGraph.title");

  return (
    <section
      ref={shellRef}
      aria-labelledby={headingId}
      data-exploration-kind={config.kind}
      className="space-y-3 rounded-2xl border border-cyan-200 bg-[#FAFBFD] p-4 text-[#111827]"
    >
      <div className="min-w-0">
        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-cyan-900">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {t("exploration.badge")}
        </span>
        <h3 id={headingId} className="mt-1 text-sm font-extrabold text-slate-900">
          {title}
        </h3>
        <p className="mt-0.5 text-xs font-semibold leading-relaxed text-slate-600">
          {t("exploration.localOnlyNote")}
        </p>
      </div>

      <div
        key={`${lessonCode}:${skillCode ?? ""}:${locale}:${resetVersion}`}
        className="space-y-3"
      >
        {config.kind === "counting" ? (
          <CountingExploration config={config} />
        ) : config.kind === "number_line" ? (
          <NumberLineExploration config={config} />
        ) : (
          <PictureGraphExploration config={config} />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setResetVersion((version) => version + 1)}
            className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-800 cursor-pointer hover:border-indigo-400 ${FOCUS_RING}`}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t("exploration.reset")}
          </button>
          <button
            type="button"
            onClick={() => {
              setResetVersion((version) => version + 1);
              setReplayTick((tick) => tick + 1);
            }}
            className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-extrabold text-indigo-900 cursor-pointer hover:bg-indigo-100 ${FOCUS_RING}`}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {t("exploration.replay")}
          </button>
        </div>
        <button
          type="button"
          onClick={() => onSkip?.()}
          className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-extrabold text-white cursor-pointer hover:bg-indigo-700 ${FOCUS_RING}`}
        >
          {t("exploration.skipToDoLearn")}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

type StarPlacement = "tray" | "blue" | "gold";

function readDroppedStarId(event: DragEvent<HTMLDivElement>, total: number): number | null {
  try {
    const raw = event.dataTransfer?.getData("text/plain");
    if (!raw) return null;
    const id = Number(raw);
    if (!Number.isInteger(id) || id < 1 || id > total) return null;
    return id;
  } catch {
    return null;
  }
}

function CountingExploration({ config }: { config: CountingExplorationConfig }) {
  const { t } = useTranslation("academy");
  const [placements, setPlacements] = useState<StarPlacement[]>(() =>
    Array.from({ length: config.totalObjects }, () => "tray"),
  );
  const ids = Array.from({ length: config.totalObjects }, (_, index) => index);
  const blueIds = ids.filter((id) => placements[id] === "blue");
  const goldIds = ids.filter((id) => placements[id] === "gold");
  const trayIds = ids.filter((id) => placements[id] === "tray");
  const blueCount = blueIds.length;
  const goldCount = goldIds.length;
  const trayCount = trayIds.length;
  const isSuccess = blueCount === config.leftTarget && goldCount === config.rightTarget;
  const overTarget = blueCount > config.leftTarget || goldCount > config.rightTarget;

  const cycle = (id: number) => {
    setPlacements((previous) =>
      previous.map((placement, index) => {
        if (index !== id) return placement;
        if (placement === "tray") return "blue";
        if (placement === "blue") return "gold";
        return "tray";
      }),
    );
  };

  const moveTo = (id: number, placement: StarPlacement) => {
    setPlacements((previous) =>
      previous.map((current, index) => (index === id ? placement : current)),
    );
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, id: number) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      cycle(id);
    }
  };

  const onDropTo = (placement: StarPlacement) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const droppedId = readDroppedStarId(event, config.totalObjects);
    if (droppedId === null) return;
    moveTo(droppedId - 1, placement);
  };

  const onDragStart = (event: DragEvent<HTMLDivElement>, id: number) => {
    try {
      event.dataTransfer?.setData("text/plain", String(id + 1));
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    } catch {
      // Some embedded browsers block drag transfer; tap and keyboard still work.
    }
  };

  const renderStar = (id: number) => {
    const placement = placements[id] ?? "tray";
    const number = id + 1;
    const label =
      placement === "blue"
        ? t("exploration.counting.objectInBlue", { number, count: blueCount })
        : placement === "gold"
          ? t("exploration.counting.objectInGold", { number, count: goldCount })
          : t("exploration.counting.objectOnTray", { number });
    const tone =
      placement === "blue"
        ? "border-sky-400 bg-sky-100 text-sky-600"
        : placement === "gold"
          ? "border-amber-400 bg-amber-100 text-amber-600"
          : "border-slate-300 bg-white text-slate-400";
    return (
      <div
        key={id}
        role="button"
        tabIndex={0}
        draggable
        data-object-id={number}
        data-exploration-primary={id === 0 ? "true" : undefined}
        aria-label={label}
        onClick={() => cycle(id)}
        onKeyDown={(event) => handleKeyDown(event, id)}
        onDragStart={(event) => onDragStart(event, id)}
        className={`inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center rounded-xl border-2 p-2 shadow-sm transition hover:scale-105 motion-reduce:transition-none motion-reduce:hover:scale-100 ${tone} ${FOCUS_RING}`}
      >
        <Star className="h-6 w-6 fill-current" aria-hidden="true" />
      </div>
    );
  };

  const feedback = isSuccess
    ? t("exploration.counting.success", {
        left: blueCount,
        right: goldCount,
        total: blueCount + goldCount,
      })
    : overTarget
      ? t("exploration.counting.tooMany", {
          left: blueCount,
          leftTarget: config.leftTarget,
          right: goldCount,
          rightTarget: config.rightTarget,
        })
      : t("exploration.counting.progress", {
          left: blueCount,
          leftTarget: config.leftTarget,
          right: goldCount,
          rightTarget: config.rightTarget,
        });

  const feedbackTone = isSuccess
    ? FEEDBACK_SUCCESS
    : overTarget
      ? FEEDBACK_WARN
      : FEEDBACK_NEUTRAL;

  return (
    <div className="space-y-2.5">
      <p className="text-sm font-bold text-slate-900">
        {t("exploration.counting.prompt", {
          leftTarget: config.leftTarget,
          rightTarget: config.rightTarget,
        })}
      </p>

      <div
        role="group"
        aria-label={t("exploration.counting.trayLabel", { count: trayCount })}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDropTo("tray")}
        className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
            {t("exploration.counting.trayTitle")}
          </p>
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-700">
            {t("exploration.counting.countLabel", { count: trayCount })}
          </span>
        </div>
        <div className="mt-2 flex min-h-16 flex-wrap items-center gap-2">
          {trayIds.length === 0 ? (
            <p className="text-xs font-semibold text-slate-500">{t("exploration.counting.emptyTray")}</p>
          ) : (
            trayIds.map(renderStar)
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div
          role="group"
          aria-label={t("exploration.counting.blueLabel", {
            count: blueCount,
            target: config.leftTarget,
          })}
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDropTo("blue")}
          className="rounded-xl border-2 border-sky-300 bg-sky-50 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wide text-sky-800">
              {t("exploration.counting.blueTitle")}
            </p>
            <span className="rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-extrabold text-sky-900">
              {t("exploration.counting.podCountLabel", {
                count: blueCount,
                target: config.leftTarget,
              })}
            </span>
          </div>
          <div className="mt-2 flex min-h-16 flex-wrap items-center gap-2">
            {blueIds.length === 0 ? (
              <p className="text-xs font-semibold text-sky-700/80">{t("exploration.counting.emptyPod")}</p>
            ) : (
              blueIds.map(renderStar)
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label={t("exploration.counting.goldLabel", {
            count: goldCount,
            target: config.rightTarget,
          })}
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDropTo("gold")}
          className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wide text-amber-800">
              {t("exploration.counting.goldTitle")}
            </p>
            <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-900">
              {t("exploration.counting.podCountLabel", {
                count: goldCount,
                target: config.rightTarget,
              })}
            </span>
          </div>
          <div className="mt-2 flex min-h-16 flex-wrap items-center gap-2">
            {goldIds.length === 0 ? (
              <p className="text-xs font-semibold text-amber-700/80">{t("exploration.counting.emptyPod")}</p>
            ) : (
              goldIds.map(renderStar)
            )}
          </div>
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`rounded-xl border px-3 py-2 text-xs font-bold leading-relaxed ${feedbackTone}`}
      >
        {feedback}
      </p>
    </div>
  );
}

function NumberLineExploration({ config }: { config: NumberLineExplorationConfig }) {
  const { t } = useTranslation("academy");
  const [position, setPosition] = useState(config.start);
  const target = config.start + config.hops;
  const ticks = Array.from(
    { length: config.max - config.min + 1 },
    (_, index) => config.min + index,
  );
  const span = Math.max(1, config.max - config.min);
  const xFor = (value: number) => 24 + ((value - config.min) / span) * 372;

  const hop = (delta: number) => {
    setPosition((current) =>
      Math.max(config.min, Math.min(config.max, current + delta)),
    );
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      hop(1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      hop(-1);
    }
  };

  const landed = position === target;
  const tooFar = position > target;
  const remaining = Math.abs(target - position);
  const blueCount = Math.min(position, config.start);
  const goldCount = position > config.start ? position - config.start : 0;

  const lineLabel = t("exploration.numberLine.lineLabel", {
    min: config.min,
    max: config.max,
    position,
    start: config.start,
    hops: config.hops,
  });

  const feedback = landed
    ? t("exploration.numberLine.landed", {
        start: config.start,
        hops: config.hops,
        target,
      })
    : tooFar
      ? t("exploration.numberLine.tooFar", { position, remaining })
      : t("exploration.numberLine.progress", { position, remaining });

  const feedbackTone = landed
    ? FEEDBACK_SUCCESS
    : tooFar
      ? FEEDBACK_WARN
      : FEEDBACK_NEUTRAL;
  const hopButtonClass = `inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-800 cursor-pointer hover:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

  return (
    <div className="space-y-2.5">
      <p className="text-sm font-bold text-slate-900">
        {t("exploration.numberLine.prompt", { start: config.start, hops: config.hops })}
      </p>

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div
          role="slider"
          tabIndex={0}
          data-exploration-primary="true"
          aria-label={lineLabel}
          aria-valuemin={config.min}
          aria-valuemax={config.max}
          aria-valuenow={position}
          aria-valuetext={t("exploration.numberLine.positionLabel", { position })}
          onKeyDown={handleKeyDown}
          className={`rounded-xl p-1 ${FOCUS_RING}`}
        >
          <svg viewBox="0 0 420 112" className="w-full" aria-hidden="true">
            <line
              x1="16"
              y1="76"
              x2="404"
              y2="76"
              stroke="#334155"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {ticks.map((tick) => {
              // Marking the answer before the child lands on it would give it away.
              const isTarget = landed && tick === target;
              const isStart = tick === config.start;
              return (
                <g key={tick}>
                  <line
                    x1={xFor(tick)}
                    y1="68"
                    x2={xFor(tick)}
                    y2="84"
                    stroke="#64748B"
                    strokeWidth="2"
                  />
                  <text
                    x={xFor(tick)}
                    y="102"
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight={isTarget || isStart ? "800" : "600"}
                    fill={isTarget ? "#047857" : isStart ? "#4338CA" : "#334155"}
                  >
                    {tick}
                  </text>
                </g>
              );
            })}
            <circle
              cx={xFor(position)}
              cy="76"
              r="11"
              fill="#4F46E5"
              stroke="#FFFFFF"
              strokeWidth="2.5"
            />
            <text
              x={xFor(position)}
              y="81"
              textAnchor="middle"
              fontSize="12"
              fontWeight="800"
              fill="#FFFFFF"
            >
              ★
            </text>
          </svg>
        </div>

        <p className="mt-1 text-center text-xs font-semibold text-slate-500">
          {t("exploration.numberLine.keyboardHint")}
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={position <= config.min}
            onClick={() => hop(-1)}
            aria-label={t("exploration.numberLine.hopBackLabel", { position })}
            className={hopButtonClass}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {t("exploration.numberLine.hopBack")}
          </button>

          <span className="inline-flex min-h-12 min-w-24 items-center justify-center rounded-xl bg-[#131B3A] px-3 font-mono text-sm font-extrabold text-[#FBBF24]">
            {`${config.start} + ${config.hops} = ${landed ? target : "?"}`}
          </span>

          <button
            type="button"
            disabled={position >= config.max}
            onClick={() => hop(1)}
            aria-label={t("exploration.numberLine.hopForwardLabel", { position })}
            className={hopButtonClass}
          >
            {t("exploration.numberLine.hopForward")}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div
          role="img"
          aria-label={t("exploration.numberLine.matchLabel", {
            blue: blueCount,
            gold: goldCount,
            total: position,
          })}
          className="mt-3 flex min-h-10 flex-wrap items-center justify-center gap-1.5"
        >
          {Array.from({ length: blueCount }, (_, index) => (
            <Star
              key={`blue-${index}`}
              className="h-5 w-5 fill-sky-400 text-sky-500"
              aria-hidden="true"
            />
          ))}
          {Array.from({ length: goldCount }, (_, index) => (
            <Star
              key={`gold-${index}`}
              className="h-5 w-5 fill-amber-400 text-amber-500"
              aria-hidden="true"
            />
          ))}
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`rounded-xl border px-3 py-2 text-xs font-bold leading-relaxed ${feedbackTone}`}
      >
        {feedback}
      </p>
    </div>
  );
}

type GraphChoice = "left" | "right" | "equal";

function PictureGraphExploration({ config }: { config: PictureGraphExplorationConfig }) {
  const { t } = useTranslation("academy");
  const [roundIndex, setRoundIndex] = useState(0);
  const [answer, setAnswer] = useState<GraphChoice | null>(null);
  const round = config.rounds[roundIndex] ?? config.rounds[0];

  if (!round) return null;

  const leftLabel = t("exploration.pictureGraph.leftLabel");
  const rightLabel = t("exploration.pictureGraph.rightLabel");
  const correct: GraphChoice =
    round.leftCount > round.rightCount
      ? "left"
      : round.leftCount < round.rightCount
        ? "right"
        : "equal";
  const isCorrect = answer !== null && answer === correct;

  const feedback =
    answer === null
      ? ""
      : isCorrect
        ? correct === "left"
          ? t("exploration.pictureGraph.correctLeft", {
              leftLabel,
              left: round.leftCount,
              rightLabel,
              right: round.rightCount,
            })
          : correct === "right"
            ? t("exploration.pictureGraph.correctRight", {
                rightLabel,
                right: round.rightCount,
                leftLabel,
                left: round.leftCount,
              })
            : t("exploration.pictureGraph.correctEqual", { count: round.leftCount })
        : t("exploration.pictureGraph.wrong", {
            leftLabel,
            left: round.leftCount,
            rightLabel,
            right: round.rightCount,
          });

  const feedbackTone =
    answer === null ? "border-slate-200 bg-white text-slate-600" : isCorrect ? FEEDBACK_SUCCESS : FEEDBACK_WARN;

  const choices: Array<{ choice: GraphChoice; label: string; ariaLabel: string }> = [
    {
      choice: "left",
      label: t("exploration.pictureGraph.chooseLeft"),
      ariaLabel: t("exploration.pictureGraph.chooseLeftLabel", {
        left: round.leftCount,
        right: round.rightCount,
      }),
    },
    {
      choice: "right",
      label: t("exploration.pictureGraph.chooseRight"),
      ariaLabel: t("exploration.pictureGraph.chooseRightLabel", {
        right: round.rightCount,
        left: round.leftCount,
      }),
    },
    {
      choice: "equal",
      label: t("exploration.pictureGraph.chooseEqual"),
      ariaLabel: t("exploration.pictureGraph.chooseEqualLabel", {
        left: round.leftCount,
        right: round.rightCount,
      }),
    },
  ];

  const renderColumn = (label: string, count: number, tone: "blue" | "gold") => (
    <div
      role="img"
      aria-label={t("exploration.pictureGraph.columnLabel", { label, count })}
      className={`rounded-xl border-2 p-3 ${
        tone === "blue" ? "border-sky-300 bg-sky-50" : "border-amber-300 bg-amber-50"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p
          className={`text-xs font-extrabold uppercase tracking-wide ${
            tone === "blue" ? "text-sky-800" : "text-amber-800"
          }`}
        >
          {label}
        </p>
        <span
          className={`rounded-lg px-2 py-1 text-[11px] font-extrabold ${
            tone === "blue" ? "bg-sky-100 text-sky-900" : "bg-amber-100 text-amber-900"
          }`}
        >
          {t("exploration.pictureGraph.countLabel", { count })}
        </span>
      </div>
      <div className="mt-2 flex min-h-28 flex-col-reverse items-center justify-start gap-1">
        {count === 0 ? (
          <p className="pt-6 text-xs font-semibold text-slate-400">
            {t("exploration.pictureGraph.emptyColumn")}
          </p>
        ) : (
          Array.from({ length: count }, (_, index) => (
            <Star
              key={index}
              className={`h-6 w-6 ${
                tone === "blue"
                  ? "fill-sky-400 text-sky-500"
                  : "fill-amber-400 text-amber-500"
              }`}
              aria-hidden="true"
            />
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
      <p className="text-sm font-bold text-slate-900">{t("exploration.pictureGraph.prompt")}</p>

      {config.rounds.length > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-600">
            {t("exploration.pictureGraph.roundProgress", {
              current: roundIndex + 1,
              total: config.rounds.length,
            })}
          </span>
          <div className="flex gap-1.5">
            {config.rounds.map((_, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={index === roundIndex}
                aria-label={t("exploration.pictureGraph.roundTab", {
                  current: index + 1,
                  total: config.rounds.length,
                })}
                onClick={() => {
                  setRoundIndex(index);
                  setAnswer(null);
                }}
                className={`min-h-12 min-w-12 rounded-xl border text-xs font-extrabold cursor-pointer ${
                  index === roundIndex
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:border-indigo-400"
                } ${FOCUS_RING}`}
              >
                {index + 1}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5">
        {renderColumn(leftLabel, round.leftCount, "blue")}
        {renderColumn(rightLabel, round.rightCount, "gold")}
      </div>

      <div className="flex flex-wrap gap-2">
        {choices.map(({ choice, label, ariaLabel }, index) => {
          const selected = answer === choice;
          const selectedTone = selected
            ? choice === correct
              ? "border-emerald-500 bg-emerald-100 text-emerald-900"
              : "border-amber-500 bg-amber-100 text-amber-900"
            : "border-indigo-300 bg-white text-slate-800 hover:border-indigo-400";
          return (
            <button
              key={choice}
              type="button"
              data-exploration-primary={index === 0 ? "true" : undefined}
              aria-pressed={selected}
              aria-label={ariaLabel}
              onClick={() => setAnswer(choice)}
              className={`inline-flex min-h-12 items-center justify-center rounded-xl border px-3 text-xs font-extrabold cursor-pointer ${selectedTone} ${FOCUS_RING}`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`min-h-10 rounded-xl border px-3 py-2 text-xs font-bold leading-relaxed ${feedbackTone}`}
      >
        {feedback}
      </p>
    </div>
  );
}
