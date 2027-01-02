import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { AliActor, PALETTES, SpaceStage, sceneClock } from "./stage";
import { BigText, Confetti } from "./props";
import { FOCUS, NumberButtons, TapHere } from "./answerButtons";
import type { MovieCue } from "./timeline";

export function line(id: string, en: string, idText: string): MovieCue {
  return { id, say: { en, id: idText }, min: 5.6, turn: ["predict", "build", "alone"].includes(id) };
}

type Quiz = { answer: number; options: number[]; hint: (choice: number) => string };
export type Model = {
  cues: MovieCue[];
  predict: Quiz;
  alone: Quiz;
  actions: string[];
  // One entry per move. A repeated action can place several objects in succession.
  moves: string[];
  mistake: (step: number, action: string) => string;
  draw: (frame: {
    step: number;
    now: string;
    after: (cue: string) => boolean;
    progress: number;
    label: (key: string) => string;
  }) => ReactNode;
};

function CampScene({ model, ns, ...props }: MovieSceneProps & { model: Model; ns: string }) {
  const { t } = useTranslation("academy");
  const label = (key: string) => t(`movie.${ns}.${key}`);
  const { turn, controls, solve, react, sfx, at, calm, view, wall } = props;
  const { cues, actions, moves, draw } = model;
  const { X, now, hop, since } = sceneClock(props, cues, view);
  const [step, setStep] = useState(0);
  const [wrong, setWrong] = useState<number[]>([]);
  const quiz = turn === "alone" ? model.alone : model.predict;
  function answer(n: number) {
    if (n === quiz.answer) {
      sfx("idea");
      solve();
      return;
    }
    if (!wrong.includes(n)) setWrong([...wrong, n]);
    react(label(quiz.hint(n)));
  }
  function move(action: string) {
    if (action !== moves[step]) {
      react(label(model.mistake(step, action)));
      return;
    }
    sfx("pop", step % 5);
    setStep(step + 1);
    if (step + 1 === moves.length) solve();
  }
  const after = (cue: string) => at(cue) >= 0;
  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X}>
      <g transform="translate(0 104)">
        <AliActor
          {...props}
          cues={cues}
          now={now}
          X={X}
          jump={hop("solved", 2)}
          poses={{ predict: { mood: "puzzled" }, build: { right: 110 }, solved: { right: 155, left: 155 } }}
        />
      </g>
      {draw({ step: after("build") && !turn ? moves.length : step, now, after, progress: calm ? 1 : since(now, 0, 2.4), label })}
      <Confetti e={calm ? 0 : at("solved")} x={220} y={165} />
      {controls && turn
        ? createPortal(
            turn === "build" ? (
              <div className="mx-auto flex max-w-xl flex-wrap gap-2 px-3 pb-2">
                <TapHere buttons />
                {actions.map((action) => (
                  <button
                    type="button"
                    key={action}
                    onClick={() => move(action)}
                    className={`min-h-12 min-w-12 flex-1 rounded-2xl bg-amber-200 px-1 font-extrabold text-slate-950 hover:bg-white ${FOCUS}`}
                  >
                    {label(action)}
                  </button>
                ))}
              </div>
            ) : (
              <NumberButtons options={quiz.options} wrong={wrong} onAnswer={answer} />
            ),
            controls,
          )
        : null}
    </SpaceStage>
  );
}

export type CampMovieMeta = {
  ns: string;
  models: readonly Model[];
};

const CAMP_META = new WeakMap<LessonMovie, CampMovieMeta>();

export function getCampMovieMeta(movie: LessonMovie): CampMovieMeta | undefined {
  return CAMP_META.get(movie);
}

export function campMovie(ns: string, first: Model, ...others: Model[]): LessonMovie {
  const version = (model: Model): LessonMovie => ({
    cues: model.cues,
    poster: { cue: "model", at: 3 },
    Scene: (props) => <CampScene key={`${props.turn}-${props.runs[props.turn ?? ""]}`} {...props} ns={ns} model={model} />,
  });
  const movie: LessonMovie = { ...version(first), replays: others.map(version) };
  CAMP_META.set(movie, { ns, models: [first, ...others] });
  return movie;
}

export function Readout({ children }: { children: ReactNode }) {
  return (
    <g role="status">
      <rect x="142" y="269" width="241" height="57" rx="20" fill="#191542" stroke="#ffc96a" strokeWidth="3" />
      <BigText x={262} y={297} size={25}>
        {children}
      </BigText>
    </g>
  );
}
