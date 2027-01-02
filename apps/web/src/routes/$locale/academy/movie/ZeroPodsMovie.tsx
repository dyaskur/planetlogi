import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import { FOCUS, NumberButtons, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { AliActor, cameraAt, flight, LiftoffSmoke, PALETTES, PuzzledMarks, Rocket, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { Landed, Orb } from "./starCountArt";
import { backOut, easeInOut, ramp, type MovieCue } from "./timeline";
import { Board, CRATE, Crate, EmptyPlace, HillFlag, MiniRack, NumberRow, orbPlace, Pod, Rack, RACK_Y, RealZeros, Rover, SLOT, slotX } from "./zeroPodsArt";

type Numbers = {
  /** Hills on the way, and also fuel pods: every hill uses one. */
  pods: number;
  /** Racks to choose from, by how many pods are left: none, one, and what is left after only one hill. */
  racks: readonly [number, number, number];
  /** Numbers to choose from: zero, one, and how many pods there were. */
  digits: readonly [number, number, number];
  /** Energy orbs in the box. All of them go into the rocket. */
  orbs: number;
};

/** The answer is zero each time, so the other numbers and the place of the right button change. */
export const ZERO_NUMBERS: readonly Numbers[] = [
  { pods: 3, racks: [1, 0, 2], digits: [3, 1, 0], orbs: 4 },
  { pods: 4, racks: [0, 3, 1], digits: [1, 0, 4], orbs: 6 },
  { pods: 5, racks: [4, 1, 0], digits: [0, 5, 1], orbs: 7 },
];

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
/** When Ali says each number in "three, two, one, zero". */
const ROW_FROM = 2.1;
const ROW_STEP = 0.65;

const buildCues = ({ pods, orbs }: Numbers, again: boolean): MovieCue[] => {
  const pops = (n: number, from: number, step: number) => upTo(n).map((i) => ({ at: from + i * step, kind: "pop" as const, step: i }));
  return [
    {
      id: "hello",
      say: again
        ? { en: "Hi again, it's Ali! My rover has another box for the rocket!", id: "Assalamualaikum, ini Ali lagi! Roverku membawa satu kotak lagi untuk roket!" }
        : { en: "Hi, it's Ali! My rover has a job today: take this box to my rocket!", id: "Assalamualaikum, ini Ali! Hari ini roverku punya tugas: mengantar kotak ini ke roketku!" },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "hills",
      say: {
        en: `There are ${word("en", pods)} hills on the way. Every hill uses up one fuel pod.`,
        id: `Ada ${word("id", pods)} bukit di jalan. Setiap bukit menghabiskan satu tabung bahan bakar.`,
      },
      min: 4,
      sfx: pops(pods, 0.4, 0.4),
    },
    {
      id: "rack",
      say: { en: `And I have ${word("en", pods)} fuel pods in my rack.`, id: `Di rakku ada ${word("id", pods)} tabung bahan bakar.` },
      min: 3.5,
      sfx: pops(pods, 0.3, 0.35),
    },
    {
      id: "guess",
      turn: true,
      say: { en: "How will my rack look after the last hill? Take a guess!", id: "Setelah bukit terakhir, rakku akan seperti apa? Coba tebak!" },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    { id: "check", say: { en: "Good thinking! Let's drive and find out.", id: "Ide bagus! Ayo jalan dan kita buktikan." }, sfx: [{ at: 0.05, kind: "tada" }] },
    { id: "drive", turn: true, say: { en: "You drive! Tap one fuel pod for each hill.", id: "Kamu yang menyetir! Ketuk satu tabung untuk setiap bukit." } },
    {
      id: "over",
      say: { en: "That was the last hill! Now look at my rack.", id: "Itu tadi bukit terakhir! Sekarang lihat rakku." },
      min: 4,
      sfx: [{ at: 1.6, kind: "thud" }],
    },
    {
      id: "number",
      turn: true,
      say: { en: "How many fuel pods are left? Which number is it?", id: "Berapa tabung yang tersisa? Angka yang mana?" },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "zero",
      say: { en: "Yes, zero! Zero means none. My rack is empty.", id: "Ya, nol! Nol artinya tidak ada. Rakku kosong." },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "versus",
      say: { en: "One means one is still there. Zero means nothing is left!", id: "Satu artinya masih ada satu. Nol artinya tidak ada yang tersisa!" },
      min: 4.5,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.2, kind: "pop", step: 2 }],
    },
    {
      id: "rocket",
      say: { en: "We made it to the rocket! What is in the box?", id: "Kita sampai di roket! Apa isi kotaknya, ya?" },
      min: 3.5,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "orbs",
      say: { en: `${Word("en", orbs)} energy orbs! The rocket needs all of them.`, id: `${Word("id", orbs)} bola energi! Roketnya butuh semuanya.` },
      min: 4.2,
      sfx: [{ at: 0.1, kind: "zip" }, ...pops(orbs, 0.7, 0.35)],
    },
    {
      id: "load",
      say: { en: `In they go, all ${word("en", orbs)}! And the box closes again.`, id: `Ayo masuk, ${word("id", orbs)}-${word("id", orbs)}nya! Lalu kotaknya tertutup lagi.` },
      min: 4.6,
      sfx: [{ at: 0.4, kind: "zip" }, { at: 3.5, kind: "thud" }],
    },
    {
      id: "alone",
      turn: true,
      say: { en: "This one is all yours! How many orbs are left in the box?", id: "Yang ini tugasmu sendiri! Berapa bola energi yang tersisa di kotak?" },
    },
    {
      id: "empty",
      say: {
        en: `Zero! All ${word("en", orbs)} orbs are in the rocket, so the box has none.`,
        id: "Nol! Semua bola energi sudah di roket, jadi di kotak tidak ada lagi.",
      },
      min: 4,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 0.3, kind: "zip" }],
    },
    {
      id: "row",
      say: { en: "Zero comes just before one. Three, two, one, zero!", id: "Nol ada tepat sebelum satu. Tiga, dua, satu, nol!" },
      min: 5.2,
      sfx: pops(4, ROW_FROM, ROW_STEP).map((fx, i) => ({ ...fx, step: 3 - i })),
    },
    {
      id: "real",
      say: {
        en: "You can find zero at home too: zero cookies on an empty plate, or zero points when a game begins!",
        id: "Di rumah juga ada nol: nol kue di piring kosong, atau nol poin saat permainan baru dimulai!",
      },
      sfx: [{ at: 2, kind: "pop" }],
    },
    { id: "test", say: { en: "The rocket is full of energy. Let's test the engine!", id: "Roketnya penuh energi. Ayo kita tes mesinnya!" }, sfx: [{ at: 0.1, kind: "idea" }] },
    { id: "three", say: { en: "Three!", id: "Tiga!" }, sfx: [{ at: 0.05, kind: "pop", step: 3 }] },
    { id: "two", say: { en: "Two!", id: "Dua!" }, sfx: [{ at: 0.05, kind: "pop", step: 2 }] },
    { id: "one", say: { en: "One!", id: "Satu!" }, sfx: [{ at: 0.05, kind: "pop", step: 1 }] },
    { id: "start", say: { en: "Zero! The engine is on!", id: "Nol! Mesinnya menyala!" }, min: 3.6, sfx: [{ at: 0.3, kind: "launch" }] },
    {
      id: "bye",
      say: { en: "Now you know zero! Try some more by yourself. Bye!", id: "Sekarang kamu kenal nol! Coba lagi sendiri, ya. Dadah!" },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const RACK_LOOK = { x: 0.9, y: 1 };
const AHEAD = { x: 1, y: 0.2 };
const UP = { x: 0.8, y: -1 };
const POSES: Record<string, AliPose> = {
  hills: { right: 95, look: AHEAD },
  rack: { right: 50, look: RACK_LOOK },
  guess: { left: 135, mood: "puzzled", look: RACK_LOOK },
  check: { right: 130, look: AHEAD },
  drive: { left: 60, right: 75, look: AHEAD },
  over: { left: 140, right: 110, mood: "wow", look: RACK_LOOK },
  number: { left: 135, mood: "puzzled", look: RACK_LOOK },
  zero: { left: 150, right: 150, mood: "wow", look: RACK_LOOK },
  versus: { right: 140, look: UP },
  rocket: { right: 110, mood: "wow", look: AHEAD },
  orbs: { right: 60, look: RACK_LOOK },
  load: { right: 120, mood: "wow", look: { x: 1, y: -0.3 } },
  alone: { left: 135, mood: "puzzled", look: RACK_LOOK },
  empty: { left: 150, right: 150, mood: "wow", look: RACK_LOOK },
  row: { right: 140, look: UP },
  real: { right: 140, look: UP },
  test: { right: 120, look: AHEAD },
  three: { right: 120, look: AHEAD },
  two: { right: 120, look: AHEAD },
  one: { right: 120, look: AHEAD },
  start: { left: 150, right: 150, mood: "wow", look: AHEAD },
};

/** Where the road stands, and how long the rover needs for a pod to arrive and for one hill. */
const ROAD_Y = 308;
const REFUEL = 0.4;
const CLIMB = 1.1;

/** Pods used so far, with the time of each tap. `run` ties it to one visit of the challenge. */
type Drive = { run?: number; used: { pod: number; wall: number }[] };
type Tries = { run?: number; wrong: number[]; open?: boolean };
const NO_DRIVE: Drive = { used: [] };
const NO_TRIES: Tries = { wrong: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, controls }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [driving, setDriving] = useState(NO_DRIVE);
  const [guessing, setGuessing] = useState(NO_TRIES);
  const [naming, setNaming] = useState(NO_TRIES);
  const [alone, setAlone] = useState(NO_TRIES);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { pods, racks, digits, orbs } = numbers;
  const after = (id: string) => at(id) >= 0;
  /** With reduced motion, things appear at once at full size. */
  const pop = (k: number) => (calm ? Math.ceil(k) : backOut(k));
  const show = (k: number) => (calm ? Math.ceil(k) : k);
  const camera = cameraAt({ at, calm }, cues, {
    hello: [view.w > 500 ? 1.3 : 1.15, view.w > 500 ? 140 : 180, 210],
    hills: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = <T extends { run?: number }>(state: T, id: string, none: T) => (state.run === runs[id] ? state : none);
  const drive = mine(driving, "drive", NO_DRIVE);
  const guess = mine(guessing, "guess", NO_TRIES);
  const named = mine(naming, "number", NO_TRIES);
  const own = mine(alone, "alone", NO_TRIES);

  const miss = (id: string, tries: Tries, set: (tries: Tries) => void, value: number, hint: string) => {
    sfx("oops");
    react(hint);
    set({ ...tries, run: runs[id], wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value] });
  };

  // --- Challenge 1: guess the rack after the last hill ------------------------
  const answerGuess = (left: number) => {
    if (left === 0) solve();
    else miss("guess", guess, setGuessing, left, left === 1 ? t("movie.zeroPods.guessOne") : t("movie.zeroPods.guessMany", { value: pods }));
  };

  // --- Challenge 2: one pod for each hill -------------------------------------
  const spendPod = (pod: number) => {
    const used = [...drive.used, { pod, wall }];
    const left = pods - used.length;
    setDriving({ run: runs.drive, used });
    sfx("zip");
    if (left === 0) solve();
    else react(left === 1 ? t("movie.zeroPods.leftOne") : t("movie.zeroPods.left", { value: left }));
  };
  // After jumping back and forth, the last drive may be unfinished. Past the hills, every pod is used.
  const driven = after("over") && drive.used.length < pods ? upTo(pods).map((pod) => ({ pod, wall: -Infinity })) : after("drive") ? drive.used : [];
  let free = -Infinity;
  let position = 0;
  for (const tap of driven) {
    const start = Math.max(tap.wall + REFUEL, free);
    free = start + CLIMB;
    position += calm || start === -Infinity ? 1 : easeInOut(ramp(wall - start, 0, CLIMB));
  }
  const gone = (pod: number) => driven.find((tap) => tap.pod === pod);
  const left = pods - driven.length;
  // The number never shows before the learner has found it.
  const label = after("zero") ? "0" : left === 0 ? "?" : String(left);

  // --- Challenge 3: the number for an empty rack ------------------------------
  const answerNumber = (value: number) => {
    if (value === 0) solve();
    else miss("number", named, setNaming, value, value === 1 ? t("movie.zeroPods.isOne") : t("movie.zeroPods.had", { value }));
  };

  // --- Challenge 4: all orbs are used -----------------------------------------
  const opened = turn === "alone" && (own.open || own.wrong.length > 1);
  const look = () => {
    setAlone({ ...own, run: runs.alone, open: true });
    sfx("zip");
    react(t("movie.zeroPods.open"));
  };
  const answerAlone = (value: number) => {
    if (value === 0) {
      solve();
      return;
    }
    // A second different wrong answer opens the box. The same one again does not.
    const opens = opened || own.wrong.some((tried) => tried !== value);
    const hint = value === orbs ? t("movie.zeroPods.inRocket", { value }) : opens ? t("movie.zeroPods.open") : value === 1 ? t("movie.zeroPods.oneOrb") : t("movie.zeroPods.look");
    miss("alone", own, setAlone, value, hint);
  };

  // --- The road ---------------------------------------------------------------
  const from = X(146);
  const hill = (X(370) - from) / pods;
  const height = Math.min(36, hill * 0.55);
  const roadY = (p: number) => ROAD_Y - height * Math.sin(Math.PI * p) ** 2;
  const road = upTo(pods * 12 + 1).map((i) => `${from + (i / 12) * hill} ${roadY(i / 12)}`);
  const rover = { x: from + position * hill, y: roadY(position), turn: (Math.atan((-height * Math.PI * Math.sin(2 * Math.PI * position)) / hill) * 180 * 0.6) / Math.PI };

  // --- From the hills to the rocket -------------------------------------------
  const swap = calm ? (after("rocket") ? 1 : 0) : easeInOut(since("rocket", 0.1, 1.2));
  const rocket = { x: X(322), y: 300 };
  const hatch = { x: rocket.x, y: rocket.y - 62 };
  const shut = after("alone") ? (after("empty") ? 1 - show(since("empty", 0.3, 0.5)) : opened ? 0 : 1) : after("load") ? show(since("load", 3.3, 0.4)) : 1 - show(since("orbs", 0.1, 0.4));
  const aboard = (i: number) => {
    const k = since("load", 0.4 + i * 0.3, 0.8);
    return calm ? Math.floor(k) : k;
  };
  const big = ({ three: 3, two: 2, one: 1, start: 0 } as Record<string, number>)[now];
  const burning = after("start") && at("start") > 0.3;
  const shake = !calm && now === "start" && burning && at("start") < 2.6 ? 2 : 0;
  const rowOn = now === "row" && at("row") >= ROW_FROM ? Math.max(0, 3 - Math.floor((at("row") - ROW_FROM) / ROW_STEP)) : null;
  const jump = Math.min(12, hop("zero", 3) + hop("empty", 3) + hop("bye", 2));

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PALETTES.violet} X={X} quake={shake} planet={{ x: 205, y: 46, scale: 0.8 }}>
      {swap < 1 ? (
        <g transform={`translate(${-swap * view.w * 1.2} 0)`}>
          <polygon points={`${from} ${ROAD_Y + 12} ${road.join(" ")} ${X(370)} ${ROAD_Y + 12}`} fill="#8B7BE8" stroke="#C4B5FD" strokeWidth="3" strokeLinejoin="round" />
          {upTo(pods).map((i) => {
            const k = pop(since("hills", 0.4 + i * 0.4, 0.4));
            return k > 0 ? (
              <g key={i} data-testid="flag" transform={`translate(${from + (i + 0.5) * hill} ${roadY(0.5)}) scale(${k})`}>
                <HillFlag done={position > i + 0.6} />
              </g>
            ) : null;
          })}
          <g data-testid="rover" transform={`translate(${rover.x} ${rover.y}) rotate(${rover.turn})`}>
            <Rover />
          </g>
        </g>
      ) : null}
      {swap > 0 ? (
        <g transform={`translate(${(1 - swap) * view.w * 1.2} 0)`}>
          <g transform={`translate(${rocket.x} ${rocket.y}) scale(.62)`}>
            <Rocket flame={burning ? 1 : 0} wall={calm ? 0 : wall} screen={big !== undefined ? String(big) : after("empty") ? "OK!" : "?"}>
              <Landed stars={0} orbs={upTo(orbs).filter((i) => aboard(i) >= 1).length} lit={after("empty") ? 1 : 0} />
            </Rocket>
          </g>
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {now === "guess" ? <PuzzledMarks e={calm ? 9 : at("guess")} wall={calm ? 0 : wall} /> : null}
      </AliActor>

      {after("rack") && swap < 1 ? (
        <g transform={`translate(${-swap * view.w * 1.2} 0)`}>
          <Rack n={pods} label={label}>
            {upTo(pods).map((i) => {
              const k = pop(since("rack", 0.3 + i * 0.35, 0.4));
              const tap = gone(i);
              const art = (
                <g>
                  <EmptyPlace />
                  {k > 0 && !tap ? (
                    <g data-testid="pod" transform={`scale(${k})`}>
                      <Pod />
                    </g>
                  ) : null}
                </g>
              );
              return (
                <g key={i} transform={`translate(${slotX(pods, i)} ${RACK_Y})`}>
                  {turn === "drive" ? (
                    <SceneButton label={t(tap ? "movie.zeroPods.place" : "movie.zeroPods.pod")} onPress={() => (tap ? react(t("movie.zeroPods.placeEmpty")) : spendPod(i))}>
                      <rect x={-SLOT / 2} y="-48" width={SLOT} height="96" fill="transparent" />
                      {art}
                    </SceneButton>
                  ) : (
                    art
                  )}
                </g>
              );
            })}
          </Rack>
          {calm
            ? null
            : driven.map(({ pod, wall: start }) => {
                const k = (wall - start) / REFUEL;
                if (k >= 1) return null;
                const spot = flight(Math.max(0, k), { x: slotX(pods, pod), y: RACK_Y }, { x: rover.x, y: rover.y - 20 }, 20);
                return (
                  <g key={pod} transform={`translate(${spot.x} ${spot.y}) scale(${1 - 0.7 * Math.max(0, k)})`}>
                    <Pod />
                  </g>
                );
              })}
          {turn === "drive" && driven.length === 0 && at("drive") > 1.5 ? <HintHand x={slotX(pods, 0)} y={RACK_Y + 4} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} /> : null}
        </g>
      ) : null}

      {swap > 0 ? (
        <g transform={`translate(${(1 - swap) * view.w * 1.2} 0)`}>
          {turn === "alone" ? (
            <SceneButton label={t("movie.zeroPods.box")} onPress={look}>
              <Crate shut={shut} sign="?" />
            </SceneButton>
          ) : (
            <Crate shut={shut} sign={after("load") ? "?" : ""}>
              {after("orbs") && !after("alone")
                ? upTo(orbs).map((i) => {
                    const k = aboard(i);
                    if (k > 0) return null;
                    const { x, y } = orbPlace(orbs, i);
                    return (
                      <g key={i} data-testid="orb" transform={`translate(${x} ${y}) scale(.72)`}>
                        <Orb mark={now === "orbs" && at("orbs") >= 0.7 + i * 0.35 ? i + 1 : 0} />
                      </g>
                    );
                  })
                : null}
            </Crate>
          )}
          {now === "load"
            ? upTo(orbs).map((i) => {
                const k = aboard(i);
                if (k <= 0 || k >= 1) return null;
                const spot = flight(k, orbPlace(orbs, i), hatch, 30);
                return (
                  <g key={i} transform={`translate(${spot.x} ${spot.y}) scale(${0.72 - 0.3 * k})`}>
                    <Orb mark={0} />
                  </g>
                );
              })
            : null}
          {after("empty") ? <BigText x={CRATE.x} y={CRATE.y} size={66 * pop(since("empty", 0.9, 0.4))} color="#FBBF24">0</BigText> : null}
        </g>
      ) : null}

      {now === "versus" ? (
        <Board opacity={show(since("versus", 0, 0.3))}>
          {[1, 0].map((value, i) => {
            const k = pop(since("versus", 0.3 + i * 1.9, 0.4));
            return k > 0 ? (
              <g key={value} transform={`translate(${i === 0 ? -86 : 86} 0) scale(${k})`}>
                <g transform="translate(-26 0)">
                  <MiniRack n={3} left={value} />
                </g>
                <BigText x={44} y={2} size={48} color="#FBBF24">
                  {value}
                </BigText>
              </g>
            ) : null;
          })}
        </Board>
      ) : null}
      {now === "row" ? (
        <Board opacity={show(since("row", 0, 0.3))}>
          <NumberRow on={rowOn} />
        </Board>
      ) : null}
      {now === "real" ? (
        <Board opacity={show(since("real", 0, 0.3))}>
          <RealZeros />
        </Board>
      ) : null}

      {big !== undefined ? (
        <BigText x={200} y={88} size={104 * pop(since(now, 0, 0.3))} color="#FBBF24">
          {big}
        </BigText>
      ) : null}
      <LiftoffSmoke e={calm ? 0 : at("start") - 0.3} x={rocket.x} y={rocket.y} size={0.8} />
      <Confetti e={calm ? 0 : at("zero")} x={200} y={250} />
      <Confetti e={calm ? 0 : at("empty")} x={200} y={250} />

      {turn && turn !== "drive" && controls
        ? createPortal(
            turn === "guess" ? (
              <RackButtons pods={pods} options={racks} wrong={guess.wrong} onAnswer={answerGuess} />
            ) : turn === "number" ? (
              <NumberButtons options={digits} wrong={named.wrong} onAnswer={answerNumber} />
            ) : (
              <NumberButtons options={upTo(10)} wrong={own.wrong} onAnswer={answerAlone} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

/** Racks to choose from. Tried ones are crossed out. */
function RackButtons({ pods, options, wrong, onAnswer }: { pods: number; options: readonly number[]; wrong: number[]; onAnswer: (left: number) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-3 gap-1.5 px-3 pb-3 short:pb-2">
      <TapHere />
      {options.map((left) => {
        const off = wrong.includes(left);
        return (
          <button
            key={left}
            type="button"
            aria-disabled={off}
            aria-label={left === 0 ? t("movie.zeroPods.rackEmpty") : left === 1 ? t("movie.zeroPods.rackOne") : t("movie.zeroPods.rackMany", { value: left })}
            onClick={() => onAnswer(left)}
            className={`min-h-16 min-w-12 rounded-2xl p-1.5 ${FOCUS} ${off ? "border-2 border-slate-500 bg-slate-800" : "bg-[#FDE68A] hover:bg-white"}`}
          >
            <svg viewBox={`${-pods * 12 - 8} -28 ${pods * 24 + 16} 56`} className="mx-auto h-14 w-full" aria-hidden="true">
              <g opacity={off ? 0.5 : 1}>
                <MiniRack n={pods} left={left} />
              </g>
              {off ? <path d={`M${-pods * 12} 20 L${pods * 12} -20`} stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" /> : null}
            </svg>
          </button>
        );
      })}
    </div>
  );
}

const [firstPlay, ...replays] = ZERO_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "rack", at: 3 } };
});

export const ZERO_PODS_MOVIE: LessonMovie = { ...firstPlay!, replays };
