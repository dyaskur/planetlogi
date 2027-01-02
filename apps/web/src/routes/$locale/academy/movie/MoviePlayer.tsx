import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Maximize, Pause, Play, RotateCcw, Star, Volume2, VolumeX, X } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { pickText } from "../conceptWalkthroughs";
import { warmTtsCapability } from "../../../../components/ttsAudio";
import type { Ambience } from "./ambience";
import { MovieAudio } from "./movieAudio";
import {
  advance,
  buildTimeline,
  clamp01,
  cueIndexAt,
  readingSeconds,
  seekLimit,
  type MovieCue,
  type SfxKind,
} from "./timeline";
import { useFocusMode } from "./useFocusMode";

export type MovieView = { x: number; y: number; w: number; h: number };

export type MovieSceneProps = {
  /** Seconds since a cue started. Negative before it starts. */
  at: (cueId: string) => number;
  /** Runs while the movie plays, also during challenges. Drives idle motion. */
  wall: number;
  view: MovieView;
  calm: boolean;
  talking: boolean;
  /** Id of the challenge the learner is on, if any. */
  turn: string | null;
  /** How many times each challenge has started, so a replay starts clean. */
  runs: Readonly<Record<string, number>>;
  solve: () => void;
  sfx: (kind: SfxKind, step?: number) => void;
  /**
   * Ali says something outside the script, for example a hint. When a challenge has a next step, `next` is the line
   * that takes over from here. Ali reads it out afterwards, unless the learner is already on the way.
   */
  react: (text: string, next?: string) => void;
  /** Speaks a short count without changing the subtitle. */
  speak: (text: string) => void;
  /** Box under the subtitles where a scene can portal buttons. */
  controls: HTMLElement | null;
};

export type LessonMovie = {
  cues: MovieCue[];
  Scene: ComponentType<MovieSceneProps>;
  /** Frame shown behind the start button. */
  poster: { cue: string; at: number };
  recordings?: Partial<Record<Locale, Record<string, string>>>;
  /** Quiet sounds of the place, for as long as the movie plays. */
  ambience?: Ambience;
  /** The same lesson with other numbers. "Watch again" plays the next one, then starts over with this movie. */
  replays?: LessonMovie[];
};

const STAGE_HEIGHT = 440;
const STAGE_WIDTH = 400;

type Engine = {
  /** Which set of numbers plays: 0 is the movie itself, 1 its first replay. It only changes on "Watch again". */
  version: number;
  t: number;
  wall: number;
  playing: boolean;
  started: boolean;
  cueIdx: number;
  /** Wall time at which to start the current cue's narration, after a seek. */
  sayAt: number | null;
  solved: Set<string>;
  unlocked: Set<string>;
  runs: Record<string, number>;
  reaction: string | null;
  reactionUntil: number;
  /** Replaces the line of the open challenge, for its next step. */
  nextLine: string | null;
  /** The next line still has to be read out. */
  nextDue: boolean;
};

const newEngine = (): Engine => ({
  version: 0,
  t: 0,
  wall: 0,
  playing: false,
  started: false,
  cueIdx: -1,
  sayAt: null,
  solved: new Set(),
  unlocked: new Set(),
  runs: {},
  reaction: null,
  reactionUntil: 0,
  nextLine: null,
  nextDue: false,
});

export function MoviePlayer({
  movie,
  locale,
  title,
  recordings,
  onFinish,
}: {
  movie: LessonMovie;
  locale: Locale;
  title: string;
  /** Optional lazily loaded recording map (exact narration text -> audio URL) for this movie and locale. */
  recordings?: Readonly<Record<string, string>>;
  /** Takes the learner on to the exercises. */
  onFinish?: () => void;
}) {
  const { t } = useTranslation("academy");
  const versions = useMemo(() => [movie, ...(movie.replays ?? [])], [movie]);
  const timelines = useMemo(() => versions.map((v) => buildTimeline(v.cues, locale)), [versions, locale]);
  // Versions share most lines, so they share recordings. The movie itself wins when both recorded the same line,
  // and lazily loaded external recordings layer on top for newly recorded lessons.
  const mergedRecordings = useMemo<Readonly<Record<string, string>>>(
    () => Object.assign({}, ...versions.map((v) => v.recordings?.[locale]).reverse(), recordings),
    [versions, locale, recordings]
  );
  const [audio] = useState(() => new MovieAudio(mergedRecordings));
  const engine = useRef<Engine | null>(null);
  const [frame, setFrame] = useState(() => ({ ...newEngine(), speaking: false }));
  const [muted, setMuted] = useState(false);
  const [calm] = useState(
    () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
  const shellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [controls, setControls] = useState<HTMLDivElement | null>(null);
  const [aspect, setAspect] = useState(STAGE_WIDTH / STAGE_HEIGHT);

  const update = useCallback(
    (change?: (e: Engine) => void) => {
      const e = (engine.current ??= newEngine());
      change?.(e);
      setFrame({ ...e, runs: { ...e.runs }, unlocked: new Set(e.unlocked), speaking: audio.speaking });
      return e;
    },
    [audio]
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box && box.width > 0 && box.height > 0) setAspect(box.width / box.height);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    audio.setRecordings(mergedRecordings);
    // Warm the opening recorded clips once available (never fires neural TTS before Play is tapped).
    const firstCues = timelines[0]?.cues.slice(0, 3) ?? [];
    const lines: string[] = [];
    for (const c of firstCues) {
      if (c.words) {
        for (const w of c.words) lines.push(pickText(w.say, locale));
      } else {
        lines.push(pickText(c.say, locale));
      }
    }
    audio.prefetch(lines, locale, { recordedOnly: true });
  }, [audio, locale, mergedRecordings, timelines]);

  useEffect(() => {
    void warmTtsCapability();
    return () => audio.dispose();
  }, [audio]);

  const pause = useCallback(() => {
    audio.silence();
    update((e) => {
      e.playing = false;
    });
  }, [audio, update]);

  /** The movie only plays while it fills the screen, so its buttons are always in view and swipes on the page scroll. */
  const { boxRef, dialogRef, playRef, openRef, focused, enter: enterFocus, leave: leaveFocus } = useFocusMode(pause);

  // Reading an exercise aloud pauses the movie, so they do not talk over each other.
  useEffect(() => audio.whenTurnTaken(pause), [audio, pause]);

  useEffect(() => {
    const onHide = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [pause]);

  const begin = useCallback(
    (e: Engine, idx: number) => {
      const cue = timelines[e.version]!.cues[idx]!;
      e.cueIdx = idx;
      e.reaction = null;
      e.nextLine = null;
      e.nextDue = false;
      if (cue.turn) {
        e.solved.delete(cue.id);
        e.runs[cue.id] = (e.runs[cue.id] ?? 0) + 1;
      }
    },
    [timelines]
  );

  useEffect(() => {
    if (frame.playing && !muted && movie.ambience) return audio.startAmbience(movie.ambience);
  }, [audio, frame.playing, movie.ambience, muted]);

  const prefetchFrom = useCallback(
    (e: Engine, idx: number) => {
      const lines: string[] = [];
      for (const cue of timelines[e.version]!.cues.slice(idx, idx + 3)) {
        if (cue.words) {
          for (const w of cue.words) lines.push(pickText(w.say, locale));
        } else {
          lines.push(pickText(cue.say, locale));
        }
      }
      audio.prefetch(lines, locale);
    },
    [audio, locale, timelines]
  );

  const narrate = useCallback(
    (e: Engine, idx: number) => {
      const cue = timelines[e.version]!.cues[idx]!;
      if (cue.words) audio.hush();
      else audio.say(pickText(cue.say, locale), locale);
      prefetchFrom(e, idx + 1);
    },
    [audio, locale, prefetchFrom, timelines]
  );

  const enter = useCallback(
    (e: Engine, idx: number) => {
      begin(e, idx);
      narrate(e, idx);
    },
    [begin, narrate]
  );

  // The movie clock. Runs once per screen refresh while playing.
  useEffect(() => {
    if (!frame.playing) return;
    let raf = 0;
    let last: number | null = null;

    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      const e = update((s) => {
        const timeline = timelines[s.version]!;
        s.wall += dt;
        if (s.sayAt !== null) {
          if (s.wall < s.sayAt) return;
          s.sayAt = null;
          narrate(s, s.cueIdx);
        }
        if (s.nextLine !== null && s.nextDue && s.wall >= s.reactionUntil && !audio.speaking) {
          s.nextDue = false;
          audio.say(s.nextLine, locale);
        }
        const before = s.t;
        const cue = timeline.cues[cueIndexAt(timeline, before)]!;
        const open = Boolean(cue.turn) && !s.solved.has(cue.id);
        s.t = cue.turn && !open ? cue.end : advance(timeline, before, dt, open || audio.speaking);
        const idx = cueIndexAt(timeline, s.t);
        if (idx !== s.cueIdx) enter(s, idx);
        const current = timeline.cues[idx]!;
        const passed = (at: number) => current.start + at > before && current.start + at <= s.t;
        current.sfx?.forEach((fx) => {
          if (passed(fx.at)) audio.sfx(fx.kind, fx.step);
        });
        current.words?.forEach((word) => {
          if (passed(word.at)) audio.say(pickText(word.say, locale), locale, false);
        });
        if (s.t >= timeline.duration && !audio.speaking) s.playing = false;
      });
      if (e.playing) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audio, enter, frame.playing, locale, narrate, timelines, update]);

  /** The line on screen, or the last word of a counted line. */
  const sayCurrentLine = (e: Engine) => {
    const timeline = timelines[e.version]!;
    const cue = timeline.cues[cueIndexAt(timeline, e.t)]!;
    const word = cue.words?.filter((w) => cue.start + w.at <= e.t).pop();
    e.nextDue = false;
    audio.say(e.nextLine ?? pickText(word?.say ?? cue.say, locale), locale);
  };

  const play = () => {
    enterFocus();
    audio.unlock();
    update((e) => {
      const timeline = timelines[e.version]!;
      if (e.t >= timeline.duration) e.t = 0;
      e.started = true;
      e.playing = true;
      const idx = cueIndexAt(timeline, e.t);
      e.sayAt = null;
      // Speak now, not on the next frame: iPhones and iPads stay silent until a tap itself starts speech.
      // It also repeats the line that pausing cut off. An open challenge keeps its progress.
      if (timeline.cues[idx]!.turn && e.cueIdx === idx) sayCurrentLine(e);
      else enter(e, idx);
      prefetchFrom(e, idx);
    });
  };

  const replay = () => {
    update((e) => {
      e.t = 0;
      e.cueIdx = -1;
      if (versions.length === 1) return;
      e.version = (e.version + 1) % versions.length;
      // Other numbers mean new questions, so the answers are not open yet.
      e.solved.clear();
      e.unlocked.clear();
    });
    play();
  };

  const seek = (to: number) => {
    audio.hush();
    update((e) => {
      const timeline = timelines[e.version]!;
      e.t = Math.min(to, seekLimit(timeline, e.unlocked));
      // The challenge is ready at once, so it keeps what the learner does right after the jump.
      begin(e, cueIndexAt(timeline, e.t));
      e.sayAt = e.wall + 0.25;
    });
  };

  const toggleMuted = () => {
    const next = !muted;
    setMuted(next);
    audio.setMuted(next);
    if (next || !frame.playing) return;
    audio.unlock();
    if (engine.current) sayCurrentLine(engine.current);
  };

  const react = (text: string, next?: string) => {
    audio.say(text, locale);
    update((e) => {
      e.nextLine = next ?? e.nextLine;
      e.nextDue = next !== undefined && next !== text;
      e.reaction = text;
      e.reactionUntil = e.wall + readingSeconds(text) + 0.6;
    });
  };

  const timeline = timelines[frame.version]!;
  const showT = frame.started
    ? frame.t
    : (timeline.cues.find((c) => c.id === movie.poster.cue)?.start ?? 0) + movie.poster.at;
  const cueIdx = cueIndexAt(timeline, showT);
  const cue = timeline.cues[cueIdx]!;
  const turn = frame.started && cue.turn && !frame.solved.has(cue.id) ? cue.id : null;
  const ended = frame.started && !frame.playing && frame.t >= timeline.duration;
  const reaction = frame.reaction && (frame.wall < frame.reactionUntil || frame.nextDue) ? frame.reaction : null;
  const line = reaction ?? frame.nextLine ?? pickText(cue.say, locale);
  const words = line.split(" ");
  const local = showT - cue.start;
  const shown =
    reaction || frame.nextLine
      ? words.length
      : Math.ceil(words.length * clamp01((local + 0.35) / (readingSeconds(line) - 0.7)));
  const talking = frame.playing && (frame.speaking || Boolean(reaction) || (!turn && shown < words.length));

  const w = Math.max(STAGE_WIDTH, STAGE_HEIGHT * aspect);
  const h = Math.max(STAGE_HEIGHT, STAGE_WIDTH / aspect);
  const view: MovieView = { x: STAGE_WIDTH / 2 - w / 2, y: STAGE_HEIGHT - h, w, h };
  const starts = new Map(timeline.cues.map((c) => [c.id, c.start]));
  const canFullscreen = typeof document !== "undefined" && Boolean(document.fullscreenEnabled);
  const { Scene } = versions[frame.version]!;
  // Leaving the tab pauses the movie. Working on an open challenge starts it again.
  const resume = () => {
    audio.unlock();
    if (turn && !engine.current?.playing) play();
  };
  const roundButton =
    "inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--pl-fg,#FFFFFF)] cursor-pointer focus-visible:outline-3 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]";

  return (
    <div ref={boxRef}>
      <dialog
        ref={dialogRef}
        // On the page it is a part of the lesson. Only the screen-filling one is a dialog.
        role={focused ? undefined : "group"}
        aria-label={title}
        onCancel={(event) => {
          event.preventDefault();
          leaveFocus();
        }}
        onClose={(event) => {
          if (!event.currentTarget.open) leaveFocus();
        }}
        className={
          focused
            ? "fixed inset-0 z-50 m-0 block h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-[var(--pl-bg-solid,#0B1026)] p-0 text-[var(--pl-fg,#FFFFFF)] select-none"
            : "static m-0 mx-auto block w-full max-w-none overflow-hidden rounded-3xl border border-[var(--pl-border,rgba(129,140,248,0.3))] bg-[var(--pl-bg-solid,#0B1026)] p-0 text-[var(--pl-fg,#FFFFFF)] select-none sm:max-w-[calc((100dvh-17rem)*1.78)]"
        }
      >
        <div
          ref={shellRef}
          className={`flex flex-col bg-[var(--pl-bg-solid,#0B1026)] ${
            focused
              ? "h-full pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] short-wide:flex-row"
              : ""
          }`}
        >
          <div
            ref={stageRef}
            data-theme-keep-dark=""
            className={`relative w-full overflow-hidden text-white ${focused ? "min-h-0 min-w-0 flex-1" : "aspect-[10/11] sm:aspect-[16/9]"}`}
          >
            {/* The scene takes no input on the page, where the movie is paused. */}
            <div className="absolute inset-0" inert={!focused}>
              <svg
                viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
                className="absolute inset-0 h-full w-full"
                // Drags in a challenge must not become a scroll. Browsers ignore this on shapes inside the SVG.
                // It is safe for the whole drawing, because nothing scrolls while the movie fills the screen.
                style={{ touchAction: focused && turn ? "none" : undefined }}
                role="group"
                aria-label={title}
                onPointerDownCapture={resume}
                onClickCapture={resume}
                onKeyDownCapture={(event) => {
                  if (!["Tab", "Shift", "Escape"].includes(event.key)) resume();
                }}
              >
                <Scene
                  at={(id) => showT - (starts.get(id) ?? Infinity)}
                  wall={frame.wall}
                  view={view}
                  calm={calm}
                  talking={talking}
                  turn={turn}
                  runs={frame.runs}
                  solve={() =>
                    update((e) => {
                      e.solved.add(cue.id);
                      e.unlocked.add(cue.id);
                      e.reaction = null;
                      e.nextLine = null;
                      e.nextDue = false;
                    })
                  }
                  sfx={(kind, step) => audio.sfx(kind, step)}
                  react={react}
                  speak={(text) => {
                    audio.say(text, locale);
                    update((e) => {
                      e.nextDue = false;
                    });
                  }}
                  controls={controls}
                />
              </svg>
            </div>

            {turn && focused ? (
              <p className="pointer-events-none absolute left-3 top-3 whitespace-nowrap rounded-full bg-[#FBBF24] px-4 py-1.5 short:left-2 short:top-2 short:px-3 short:py-1 text-sm font-extrabold text-[#111827] shadow-lg motion-safe:animate-bounce">
                {t("movie.yourTurn")}
              </p>
            ) : null}

            {!focused && !ended ? (
              <button
                ref={openRef}
                type="button"
                onClick={play}
                className="absolute inset-0 flex w-full cursor-pointer flex-col items-center justify-center gap-4 bg-[#0B1026]/45 p-6 text-center"
              >
                <span className="flex h-24 w-24 items-center justify-center rounded-full bg-[#FBBF24] text-[#111827] shadow-2xl motion-safe:animate-pulse">
                  <Play className="ml-1.5 h-12 w-12 fill-current" aria-hidden="true" />
                </span>
                <span className="text-2xl font-extrabold text-balance drop-shadow-lg">{title}</span>
                <span className="rounded-full bg-[#0B1026]/75 px-4 py-1.5 text-sm font-bold">
                  {frame.started
                    ? t("movie.continue")
                    : t("movie.about", { count: timeline.cues.filter((c) => c.turn).length })}
                </span>
              </button>
            ) : null}

            {ended ? (
              <div className="absolute inset-0 flex flex-col items-center justify-end gap-3 bg-gradient-to-t from-[#0B1026]/90 to-transparent p-6">
                {onFinish ? (
                  <button
                    type="button"
                    onClick={() => leaveFocus(onFinish)}
                    className="min-h-14 w-full max-w-xs cursor-pointer rounded-2xl bg-[#FBBF24] px-6 text-lg font-extrabold text-[#111827]"
                  >
                    {t("movie.practice")}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={replay}
                  className="inline-flex min-h-12 w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-white/60 bg-[#0B1026]/70 px-6 font-extrabold"
                >
                  <RotateCcw className="h-5 w-5" aria-hidden="true" />
                  {t("movie.replay")}
                </button>
              </div>
            ) : null}
          </div>

          <div
            className={
              focused
                ? "shrink-0 short-wide:flex short-wide:w-72 short-wide:flex-col short-wide:justify-end short-wide:overflow-y-auto"
                : ""
            }
          >
            {/* Screen readers get the whole line once. The visible one changes word by word. */}
            <p className="sr-only" aria-live="polite">
              {frame.started && focused ? line : ""}
            </p>
            <p
              className={
                focused
                  ? "flex min-h-[5.25rem] items-center justify-center px-4 py-2 text-center text-lg font-extrabold leading-snug text-balance sm:text-xl short:min-h-[4.5rem] short:py-1 short:text-base short-wide:flex-1 short-wide:px-3"
                  : "hidden"
              }
              aria-hidden="true"
            >
              <span>
                {frame.started
                  ? words.map((word, i) => (
                      <span
                        key={`${cue.id}-${i}`}
                        className={`transition-colors duration-200 ${i < shown ? "text-[var(--pl-fg,#FFFFFF)]" : "text-[var(--pl-fg-subtle,rgba(255,255,255,0.5))]"} ${reaction ? "text-[var(--pl-gold-text,#FBBF24)]" : ""}`}
                      >
                        {word}{" "}
                      </span>
                    ))
                  : t("movie.start")}
              </span>
            </p>

            <div ref={setControls} className={focused ? "" : "hidden"} />

            <div
              className={focused ? "mx-auto flex w-full max-w-5xl items-center gap-2 px-3 pb-3 short:pb-2" : "hidden"}
            >
              <button
                ref={playRef}
                type="button"
                onClick={ended ? replay : frame.playing ? pause : play}
                aria-label={ended ? t("movie.replay") : frame.playing ? t("movie.pause") : t("movie.play")}
                className={`${roundButton} bg-[var(--pl-primary,#6366F1)] hover:bg-[var(--pl-primary-hover,#818CF8)] text-[var(--pl-primary-fg,#FFFFFF)] planetlogi-keep-white`}
              >
                {ended ? (
                  <RotateCcw className="h-6 w-6" aria-hidden="true" />
                ) : frame.playing ? (
                  <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 h-6 w-6 fill-current" aria-hidden="true" />
                )}
              </button>

              <div className="relative h-12 min-w-0 flex-1 rounded-xl has-focus-visible:outline-3 has-focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]">
                <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-[var(--pl-border-strong,rgba(255,255,255,0.2))]">
                  <div
                    className="h-full rounded-full bg-[var(--pl-accent,#22D3EE)]"
                    style={{ width: `${(frame.t / timeline.duration) * 100}%` }}
                  />
                </div>
                {timeline.cues.map((c) =>
                  c.turn ? (
                    <span
                      key={c.id}
                      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                      style={{ left: `${(c.start / timeline.duration) * 100}%` }}
                    >
                      <Star
                        className={`h-6 w-6 stroke-[#0B1026] stroke-2 ${frame.unlocked.has(c.id) ? "fill-[#FBBF24]" : "fill-slate-400"}`}
                        aria-hidden="true"
                      />
                    </span>
                  ) : null
                )}
                <input
                  type="range"
                  min={0}
                  max={timeline.duration}
                  step={0.1}
                  value={frame.t}
                  disabled={!frame.started}
                  onChange={(e) => seek(Number(e.target.value))}
                  aria-label={t("movie.seek")}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                />
              </div>

              <button
                type="button"
                onClick={toggleMuted}
                aria-pressed={muted}
                aria-label={muted ? t("movie.unmute") : t("movie.mute")}
                className={`${roundButton} hover:bg-[var(--pl-ghost-hover,rgba(255,255,255,0.1))]`}
              >
                {muted ? (
                  <VolumeX className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-6 w-6" aria-hidden="true" />
                )}
              </button>
              {canFullscreen ? (
                <button
                  type="button"
                  onClick={() => {
                    if (document.fullscreenElement) void document.exitFullscreen();
                    else void shellRef.current?.requestFullscreen().catch(() => {});
                  }}
                  aria-label={t("movie.fullscreen")}
                  className={`${roundButton} hover:bg-[var(--pl-ghost-hover,rgba(255,255,255,0.1))] short-wide:hidden`}
                >
                  <Maximize className="h-6 w-6" aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => leaveFocus()}
                aria-label={t("movie.close")}
                className={`${roundButton} bg-[var(--pl-secondary-bg,rgba(255,255,255,0.2))] hover:bg-[var(--pl-secondary-hover,rgba(255,255,255,0.3))] text-[var(--pl-secondary-fg,#FFFFFF)]`}
              >
                <X className="h-7 w-7" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </div>
  );
}
