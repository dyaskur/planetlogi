import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { formatClock, minutesBetween, shiftTime, turnMinuteHand } from "./clockMath";
import type { MikoPose } from "./Miko";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, HintHand, Tag } from "./props";
import {
  AnswerBubbles, cameraAt, Countdown, GROUND, LiftoffSmoke, localPoint, MikoActor, PALETTES, PuzzledMarks, Rocket, sceneClock,
  SpaceStage, type CameraShot, type QuizState,
} from "./stage";
import { backOut, clamp01, easeInOut, lerp, type MovieCue } from "./timeline";

// Times are minutes since 12:00, as in clockMath.
const NINE = 9 * 60;
const FUEL_START = NINE + 10;
const FUEL_END = NINE + 35;
const LAUNCH_WAIT = 15;
const LAUNCH = FUEL_END + LAUNCH_WAIT;
const HOP_FROM = 0.5;
const HOP_STEP = 1.05;
const LIFTOFF = 3.4;

const FIVES = [
  { en: "Five", id: "Lima" }, { en: "Ten", id: "Sepuluh" }, { en: "Fifteen", id: "Lima belas" },
  { en: "Twenty", id: "Dua puluh" }, { en: "Twenty-five", id: "Dua puluh lima" }, { en: "Thirty", id: "Tiga puluh" },
];
const hops = (count: number, from: number) => ({
  words: FIVES.slice(0, count).map((say, i) => ({ at: from + i * HOP_STEP, say })),
  sfx: FIVES.slice(0, count).map((_, i) => ({ at: from + i * HOP_STEP, kind: "pop" as const, step: i * 2 })),
});
const FIVE_WORDS = hops(6, 3.6);
const ANSWER_WORDS = hops(5, HOP_FROM + 1.2);

const CUES: MovieCue[] = [
  { id: "hello", say: { en: "Hi, it's Miko! My rocket launches today!", id: "Halo, ini Miko! Hari ini roketku akan meluncur!" }, sfx: [{ at: 0.2, kind: "whoosh" }] },
  { id: "late", say: { en: "But what time is it? This clock confuses me!", id: "Tapi, sekarang jam berapa? Aku bingung membaca jam ini!" }, sfx: [{ at: 0.2, kind: "oops" }] },
  { id: "short", say: { en: "The short hand shows the hour. It points to nine.", id: "Jarum pendek menunjukkan jam. Sekarang di angka sembilan." }, sfx: [{ at: 0.4, kind: "pop" }] },
  { id: "long", say: { en: "The long hand shows the minutes. At twelve, it means zero minutes.", id: "Jarum panjang menunjukkan menit. Di angka dua belas, artinya nol menit." }, sfx: [{ at: 0.4, kind: "pop", step: 4 }] },
  {
    id: "fives",
    say: { en: "From one number to the next is five minutes. Count along!", id: "Dari satu angka ke angka berikutnya, lima menit. Ayo hitung!" },
    min: 10.4,
    words: [{ at: 0.05, say: { en: "From one number to the next is five minutes.", id: "Dari satu angka ke angka berikutnya, lima menit." } }, ...FIVE_WORDS.words],
    sfx: FIVE_WORDS.sfx,
  },
  { id: "setStart", turn: true, say: { en: "Your turn! Refuelling starts at nine ten. Turn the long hand!", id: "Giliranmu! Bahan bakar diisi mulai pukul sembilan lewat sepuluh. Putar jarum panjangnya!" } },
  {
    id: "fuel",
    say: { en: "Perfect! Fill it up! It is full at nine thirty-five.", id: "Tepat sekali! Isi bahan bakarnya! Penuhnya pukul sembilan lewat tiga puluh lima." },
    min: 6.4,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.2, kind: "zip" }, { at: 5, kind: "idea" }],
  },
  { id: "quiz", turn: true, say: { en: "How many minutes did that take? Tap your answer!", id: "Jadi, berapa menit lamanya? Sentuh jawabanmu!" }, sfx: [{ at: 0.3, kind: "pop" }] },
  {
    id: "answer",
    say: { en: "Yes! Five, ten, fifteen, twenty, twenty-five minutes!", id: "Betul! Lima, sepuluh, lima belas, dua puluh, dua puluh lima menit!" },
    min: 8,
    words: [{ at: 0.05, say: { en: "Yes!", id: "Betul!" } }, ...ANSWER_WORDS.words],
    sfx: [{ at: 0.05, kind: "tada" }, ...ANSWER_WORDS.sfx],
  },
  { id: "setLaunch", turn: true, say: { en: "Launch is fifteen minutes from now. Turn the hand to launch time!", id: "Lima belas menit lagi roket meluncur. Putar jarumnya ke waktu peluncuran!" } },
  { id: "right", say: { en: "Nine fifty! Three hops of five make fifteen minutes.", id: "Pukul sembilan lewat lima puluh! Tiga lompatan lima menit jadi lima belas menit." }, sfx: [{ at: 0.05, kind: "tada" }] },
  {
    id: "launch",
    say: { en: "Three, two, one... blast off!", id: "Tiga, dua, satu... meluncur!" },
    min: 6.4,
    words: [
      { at: 0.1, say: { en: "Three", id: "Tiga" } },
      { at: 1.2, say: { en: "Two", id: "Dua" } },
      { at: 2.3, say: { en: "One", id: "Satu" } },
      { at: LIFTOFF, say: { en: "Blast off!", id: "Meluncur!" } },
    ],
    sfx: [{ at: 0.1, kind: "pop" }, { at: 1.2, kind: "pop" }, { at: 2.3, kind: "pop" }, { at: LIFTOFF, kind: "launch" }],
  },
  { id: "bye", say: { en: "Remember: each number on the clock is five minutes. See you!", id: "Ingat ya, setiap angka pada jam berarti lima menit. Sampai jumpa!" }, min: 5, sfx: [{ at: 0.3, kind: "tada" }] },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.35, 140, 230],
  late: [1.6, 105, 200],
  short: [1.45, 258, 165],
  long: [1.45, 258, 165],
  fives: [1.12, 240, 190],
  setStart: [1, 200, 220],
  setLaunch: [1, 200, 220],
};

const POSES: Record<string, MikoPose> = {
  late: { left: 150, right: 20, mood: "puzzled", look: { x: 0.9, y: -0.6 } },
  short: { right: 100, look: { x: 1, y: -0.5 } },
  long: { right: 125, look: { x: 1, y: -0.8 } },
  fives: { right: 105, look: { x: 1, y: -0.4 } },
  setStart: { right: 80, look: { x: 1, y: -0.3 } },
  fuel: { left: 140, right: 140, mood: "wow", look: { x: 1, y: 0.6 } },
  quiz: { left: 140, look: { x: 1, y: -0.2 } },
  answer: { left: 145, right: 145, look: { x: 1, y: -0.4 } },
  setLaunch: { right: 80, look: { x: 1, y: -0.3 } },
  right: { left: 150, right: 150 },
  launch: { left: 40, right: 135, mood: "wow", look: { x: 1, y: -0.2 } },
};

const DIAL_X = 262;
const DIAL_Y = 152;
const DIAL_R = 106;
const HAND = 76;
const OPTIONS = [35, 25, 5];

/** Point on the dial at a minute position, measured from the centre. */
function onDial(minute: number, radius: number) {
  const angle = (minute * Math.PI) / 30;
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

/** Arc over the dial edge between two minute positions, for one hop. */
function hopPath(fromMinute: number, toMinute: number) {
  const a = onDial(fromMinute, DIAL_R - 4);
  const b = onDial(toMinute, DIAL_R - 4);
  const peak = onDial((fromMinute + toMinute) / 2, DIAL_R + 26);
  return `M${a.x} ${a.y} Q${peak.x} ${peak.y} ${b.x} ${b.y}`;
}

function sectorPath(from: number, to: number, r: number) {
  const a = onDial(from, r);
  const b = onDial(to, r);
  return `M0 0 L${a.x} ${a.y} A${r} ${r} 0 ${to - from > 30 ? 1 : 0} 1 ${b.x} ${b.y} Z`;
}

type Dial = { run?: number; time: number; touched: boolean; at: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [startDial, setStartDial] = useState<Dial>({ time: NINE, touched: false, at: 0 });
  const [launchDial, setLaunchDial] = useState<Dial>({ time: FUEL_END, touched: false, at: 0 });
  const [dragging, setDragging] = useState(false);
  const [quizState, setQuiz] = useState<QuizState>({ wrong: [], at: -9 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);
  const cx = X(DIAL_X);

  // --- What the clock shows ----------------------------------------------
  const settingStart = turn === "setStart";
  const setting = settingStart || turn === "setLaunch";
  const target = settingStart ? FUEL_START : LAUNCH;
  const base = settingStart ? NINE : FUEL_END;
  const dial = settingStart ? startDial : launchDial;
  const fresh = dial.run === (settingStart ? runs.setStart : runs.setLaunch);
  const learnerTime = fresh ? dial.time : base;
  const fuelled = easeInOut(since("fuel", 1.2, 3.8));

  let time = NINE;
  if (at("fives") >= 0) {
    // The hand hops along while Miko counts, then goes back to 12 for the learner.
    const back = easeInOut(since("fives", 9.6, 0.7));
    time = NINE + FIVES.reduce((sum, _, i) => sum + 5 * easeInOut(since("fives", 3.4 + i * HOP_STEP, 0.4)), 0) * (1 - back);
  }
  if (at("fuel") >= 0) time = lerp(FUEL_START, FUEL_END, fuelled);
  if (at("right") >= 0) time = LAUNCH;
  if (setting) time = learnerTime;
  const minute = time % 60;
  const minuteTip = onDial(minute, HAND);
  const hourTip = onDial(time / 12, 48);

  // Only the long hand has to be right, so the target minute always shows the target hour.
  // Before that, the launch dial follows the real time, so it can tell "too far" from "backwards".
  const show = (turned: number) => {
    const next = settingStart || turned % 60 === LAUNCH % 60 ? NINE + (turned % 60) : turned;
    const state = { run: settingStart ? runs.setStart : runs.setLaunch, time: next, touched: true, at: wall };
    if (settingStart) setStartDial(state);
    else setLaunchDial(state);
    if (next !== learnerTime) sfx("pop", (next % 60) / 5);
  };
  const check = (shown: number) => {
    if (shown === target) {
      solve();
      return;
    }
    sfx("oops");
    if (settingStart) react(t("movie.clock.notYet", { time: formatClock(shown), target: formatClock(target) }));
    else {
      const passed = minutesBetween(FUEL_END, shown);
      if (passed === 0) react(t("movie.clock.notMoved", { time: formatClock(FUEL_END) }));
      else react(passed > 0 ? t("movie.clock.passed", { count: passed, target: LAUNCH_WAIT }) : t("movie.clock.earlier", { time: formatClock(FUEL_END) }));
    }
  };
  const turnTo = (event: PointerEvent<SVGGraphicsElement>) => {
    const p = localPoint(event);
    if (p) show(turnMinuteHand(learnerTime, p.x, p.y));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") check(learnerTime);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") show(shiftTime(learnerTime, 5));
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") show(shiftTime(learnerTime, -5));
    else return;
    event.preventDefault();
  };

  const wrong = quizState.run === runs.quiz ? quizState.wrong : [];
  const answer = (value: number) => {
    if (turn !== "quiz" || wrong.includes(value)) return;
    if (value === FUEL_END - FUEL_START) {
      solve();
      return;
    }
    setQuiz({ run: runs.quiz, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(value === 35 ? "movie.clock.not35" : "movie.clock.not5"));
  };

  // --- Decorations on the dial --------------------------------------------
  const waited = turn === "setLaunch" ? minutesBetween(FUEL_END, learnerTime) : now === "right" ? LAUNCH_WAIT : 0;
  const shaded = at("fuel") >= 0 && at("setLaunch") < 0 ? [10, minute] : waited > 0 && waited < 60 ? [35, 35 + waited] : null;
  const hopsShown =
    now === "fives" ? FIVES.map((_, i) => ({ from: i * 5, k: since("fives", 3.6 + i * HOP_STEP, 0.3) * (1 - since("fives", 9.4, 0.4)) }))
    : now === "answer" ? FIVES.slice(0, 5).map((_, i) => ({ from: 10 + i * 5, k: since("answer", HOP_FROM + 1.2 + i * HOP_STEP, 0.3) }))
    : now === "right" ? [0, 1, 2].map((i) => ({ from: 35 + i * 5, k: since("right", 0.8 + i * 0.5, 0.3) }))
    : [];

  // --- Rocket ---------------------------------------------------------------
  const climb = since("launch", LIFTOFF, 2.4) ** 2;
  const rocketX = X(338);
  const rocketY = 424 - climb * 760;
  const flame = climb > 0 && climb < 1 ? 1.5 : 0;
  const quake = !calm && at("launch") > LIFTOFF && at("launch") < LIFTOFF + 2 ? 4 : 0;
  const shortPulse = now === "short" ? 1 + 0.18 * Math.abs(Math.sin(wall * 4)) : 1;
  const longPulse = now === "long" ? 1 + 0.18 * Math.abs(Math.sin(wall * 4)) : 1;
  const jump = hop("fuel", 3) + hop("answer", 3) + hop("right", 5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.tropica} X={X} quake={quake} planet={{ x: 112, y: 74, scale: 0.7 }}>
      {/* Clock tower */}
      <rect x={cx - 13} y={DIAL_Y + 90} width="26" height={GROUND - DIAL_Y - 74} fill="#7C4A21" />
      <ellipse cx={cx} cy={GROUND + 17} rx="42" ry="9" fill="#0B1026" opacity="0.35" />
      <rect x={cx - 32} y={GROUND + 4} width="64" height="13" rx="6" fill="#9A5B2A" />
      <g transform={`translate(${cx} ${DIAL_Y})`}>
        <circle r={DIAL_R + 9} fill="#F59E0B" />
        <circle r={DIAL_R} fill="#FFFDF5" />
        {shaded && shaded[1]! > shaded[0]! ? <path d={sectorPath(shaded[0]!, shaded[1]!, DIAL_R - 26)} fill="#22D3EE" opacity="0.4" /> : null}
        {Array.from({ length: 60 }, (_, i) => {
          const a = onDial(i, DIAL_R - 3);
          const b = onDial(i, DIAL_R - (i % 5 === 0 ? 11 : 7));
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#334155" strokeWidth={i % 5 === 0 ? 3 : 1.2} />;
        })}
        {Array.from({ length: 12 }, (_, i) => {
          const n = i + 1;
          const p = onDial(n * 5, DIAL_R - 25);
          const lit = (now === "short" && n === 9) || (now === "long" && n === 12);
          return (
            <text key={n} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={lit ? 25 : 19} fontWeight="800" fill={lit ? "#DB2777" : "#1E293B"}>
              {n}
            </text>
          );
        })}
        {hopsShown.map(({ from, k }, i) =>
          k > 0 ? (
            <g key={from} opacity={clamp01(k)}>
              <path d={hopPath(from, from + 5)} fill="none" stroke="#F97316" strokeWidth="4" strokeLinecap="round" />
              <BigText {...onDial(from + 5, DIAL_R + 24)} size={23 * backOut(k)} color="#FDE047">
                {(i + 1) * 5}
              </BigText>
            </g>
          ) : null
        )}
        <line x1="0" y1="0" x2={hourTip.x * shortPulse} y2={hourTip.y * shortPulse} stroke="#DB2777" strokeWidth={10 * shortPulse} strokeLinecap="round" />
        <line x1="0" y1="0" x2={minuteTip.x} y2={minuteTip.y} stroke="#4338CA" strokeWidth={6.5 * longPulse} strokeLinecap="round" />
        <circle r="8" fill="#1E293B" />
        {setting ? (
          <>
            <circle cx={minuteTip.x} cy={minuteTip.y} r={dragging ? 17 : 14 + (calm ? 0 : Math.sin(wall * 5) * 2)} fill="#4338CA" stroke="#FFFFFF" strokeWidth="4" />
            <circle
              r={DIAL_R}
              fill="transparent"
              tabIndex={0}
              role="slider"
              aria-label={t("movie.clock.hand")}
              aria-valuemin={0}
              aria-valuemax={55}
              aria-valuenow={minute}
              aria-valuetext={formatClock(learnerTime)}
              data-testid="dial"
              className="cursor-grab [outline:none] focus-visible:[outline:3px_solid_#FBBF24]"
              onKeyDown={onKeyDown}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setDragging(true);
                turnTo(event);
              }}
              onPointerMove={(event) => {
                if (dragging) turnTo(event);
              }}
              onPointerUp={() => {
                if (!dragging) return;
                setDragging(false);
                check(learnerTime);
              }}
              onPointerCancel={() => setDragging(false)}
            />
            {(!fresh || !dial.touched) && at(turn!) > 1.2 ? (
              <HintHand
                {...onDial((base % 60) + 10 * easeInOut(clamp01((wall % 2.4) / 1.6)), HAND)}
                press={1}
              />
            ) : null}
          </>
        ) : null}
      </g>

      {setting ? <Tag x={X(150)} y={306} text={settingStart ? formatClock(FUEL_START) : t("movie.clock.wait", { count: LAUNCH_WAIT })} color="#FBBF24" scale={backOut(since(turn!, 0.3, 0.4)) * 1.35} /> : null}
      {now === "quiz" || now === "answer" || (now === "fuel" && at("fuel") > 5) ? (
        <Tag x={X(150)} y={306} text={`${formatClock(FUEL_START)} → ${formatClock(FUEL_END)}`} color="#22D3EE" scale={now === "fuel" ? backOut(since("fuel", 5, 0.4)) : 1} />
      ) : null}
      {now === "right" ? <Tag x={X(150)} y={306} text={`${formatClock(FUEL_END)} → ${formatClock(LAUNCH)}`} color="#22D3EE" /> : null}

      {/* Rocket on the launch pad, in front of the clock */}
      <ellipse cx={rocketX} cy="426" rx="50" ry="10" fill="#0B1026" opacity="0.4" />
      {climb < 1 ? (
        <g transform={`translate(${rocketX + (flame > 0 ? Math.sin(wall * 60) * 1.5 : 0)} ${rocketY}) scale(.52)`}>
          <Rocket flame={flame} wall={wall} screen={at("right") >= 0 ? formatClock(LAUNCH) : "…"}>
            <rect x="-46" y={-57 - 110 * fuelled} width="92" height={110 * fuelled} rx="8" fill="#22C55E" />
            {fuelled > 0 && fuelled < 1
              ? [0, 1, 2, 3].map((i) => <circle key={i} cx={-30 + i * 20} cy={-60 - ((wall * 60 + i * 31) % Math.max(8, 105 * fuelled))} r="5" fill="#BBF7D0" opacity="0.8" />)
              : null}
            <path d="M8 -142 L-18 -106 H-2 L-9 -78 L19 -117 H3 Z" fill="#FDE047" stroke="#713F12" strokeWidth="2.5" strokeLinejoin="round" />
          </Rocket>
        </g>
      ) : null}
      <LiftoffSmoke e={at("launch") - LIFTOFF} x={rocketX} y={424} size={0.7} />

      <MikoActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
        {now === "late" ? <PuzzledMarks e={at("late")} wall={wall} /> : null}
      </MikoActor>

      {turn === "quiz" ? (
        <AnswerBubbles options={OPTIONS} xs={[54, 146, 238].map(X)} y={376} r={40} e={at("quiz")} wall={wall} calm={calm} wrong={wrong} wrongAt={quizState.at} onAnswer={answer} />
      ) : null}
      <Confetti e={calm ? 0 : at("fuel") - 0.05} x={cx} y={DIAL_Y} />
      <Confetti e={calm ? 0 : at("answer") - 6.2} x={cx} y={DIAL_Y} />
      <Confetti e={calm ? 0 : at("right") - 0.05} x={cx} y={DIAL_Y} />
      {now === "answer" ? <BigText x={X(150)} y={352} size={42 * backOut(since("answer", 6.2, 0.45))} color="#FBBF24">{t("movie.clock.minutes", { count: 25 })}</BigText> : null}
      {now === "launch" ? <Countdown e={at("launch")} x={X(190)} y={350} /> : null}
      {now === "bye" ? <Tag x={X(200)} y={330} text={t("movie.clock.recap")} color="#FBBF24" scale={1.2 * backOut(since("bye", 0.8, 0.45))} /> : null}
    </SpaceStage>
  );
}

export const CLOCK_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "fives", at: 6 } };
