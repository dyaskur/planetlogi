import { useRef, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import type { MikoPose } from "./Miko";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import {
  AnswerBubbles, cameraAt, Countdown, flight, GROUND, IdeaBulb, LiftoffSmoke, localPoint, MikoActor, PALETTES, PuzzledMarks,
  Rocket, sceneClock, SpaceStage, type CameraShot, type QuizState,
} from "./stage";
import { BigText, Confetti, HintHand, noise, Pouch, SceneButton, StarRock, Tag, TAP_SLOP } from "./props";
import { backOut, bounce, clamp01, easeInOut, easeOut, lerp, type MovieCue } from "./timeline";

const NUMBER_WORDS = [
  ["One", "Satu"], ["Two", "Dua"], ["Three", "Tiga"], ["Four", "Empat"], ["Five", "Lima"],
  ["Six", "Enam"], ["Seven", "Tujuh"], ["Eight", "Delapan"], ["Nine", "Sembilan"], ["Ten!", "Sepuluh!"],
].map(([en, id]) => ({ en: en!, id: id! }));
const FILL_FROM = 2;
const FILL_STEP = 0.75;
const LIFTOFF = 3.4;

const CUES: MovieCue[] = [
  { id: "hello", say: { en: "Hi! I'm Miko, the star explorer!", id: "Halo! Aku Miko, si penjelajah bintang!" }, sfx: [{ at: 0.2, kind: "whoosh" }] },
  {
    id: "rain",
    say: { en: "Whoa, look up! It's raining star rocks!", id: "Wah, lihat ke atas! Hujan batu bintang!" },
    min: 4,
    sfx: [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75].map((at) => ({ at, kind: "thud" as const })),
  },
  {
    id: "count",
    say: { en: "How many are there? One, two, three, four...", id: "Ada berapa, ya? Satu, dua, tiga, empat..." },
    min: 4.6,
    sfx: [1.6, 2.2, 2.8, 3.4].map((at, step) => ({ at, kind: "pop" as const, step })),
  },
  { id: "lost", say: { en: "Oh no, I lost count! There are too many.", id: "Aduh, aku lupa sampai mana! Terlalu banyak." }, sfx: [{ at: 0.2, kind: "oops" }] },
  {
    id: "idea",
    say: { en: "I have an idea! Let's pack ten rocks into one bag.", id: "Aku punya ide! Kita masukkan sepuluh batu ke satu kantong." },
    sfx: [{ at: 0.2, kind: "idea" }, { at: 1.6, kind: "whoosh" }],
  },
  {
    id: "fill",
    say: { en: "Count with me, all the way to ten!", id: "Ayo hitung bersamaku sampai sepuluh!" },
    min: FILL_FROM + 10 * FILL_STEP + 0.9,
    words: [
      { at: 0.05, say: { en: "Count with me!", id: "Ayo hitung bersamaku!" } },
      ...NUMBER_WORDS.map((say, i) => ({ at: FILL_FROM + i * FILL_STEP, say })),
    ],
    sfx: NUMBER_WORDS.map((_, step) => ({ at: FILL_FROM + step * FILL_STEP, kind: "pop" as const, step })),
  },
  {
    id: "ten",
    say: { en: "One full bag holds ten rocks. We call it one ten.", id: "Satu kantong penuh berisi sepuluh batu. Namanya satu puluhan." },
    sfx: [{ at: 0.2, kind: "zip" }],
  },
  { id: "sweep", turn: true, say: { en: "Your turn! Swipe the rocks to fill the second bag.", id: "Sekarang giliranmu! Usap batunya untuk mengisi kantong kedua." }, sfx: [{ at: 0.4, kind: "whoosh" }] },
  { id: "full", say: { en: "Awesome! The second bag is full!", id: "Hebat! Kantong kedua sudah penuh!" }, min: 3.4, sfx: [{ at: 0.7, kind: "zip" }, { at: 1, kind: "tada" }] },
  { id: "line", say: { en: "Now look. Two bags, and four loose rocks.", id: "Sekarang lihat. Ada dua kantong, dan empat batu lepas." }, min: 4, sfx: [{ at: 0.1, kind: "whoosh" }] },
  { id: "quiz", turn: true, say: { en: "So how many rocks are there altogether? Tap your answer!", id: "Jadi, berapa semua batunya? Sentuh jawabanmu!" }, sfx: [{ at: 0.3, kind: "pop" }] },
  {
    id: "answer",
    say: { en: "Yes! Two tens make twenty. Add four ones, and we get twenty-four!", id: "Betul! Dua puluhan jadi dua puluh. Tambah empat satuan, jadi dua puluh empat!" },
    min: 7,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.6, kind: "pop", step: 4 }, { at: 3.2, kind: "pop", step: 7 }, { at: 4.6, kind: "idea" }],
  },
  { id: "order", say: { en: "A rocket is landing! It needs thirty-five star rocks.", id: "Ada roket mendarat! Ia butuh tiga puluh lima batu bintang." }, min: 5, sfx: [{ at: 0.4, kind: "launch" }] },
  { id: "load", turn: true, say: { en: "Drag bags and rocks into the rocket, then press Launch!", id: "Geser kantong dan batu ke roket, lalu tekan Luncurkan!" } },
  { id: "right", say: { en: "Three tens and five ones. Exactly thirty-five!", id: "Tiga puluhan dan lima satuan. Pas tiga puluh lima!" }, sfx: [{ at: 0.05, kind: "tada" }] },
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
  {
    id: "bye",
    say: { en: "Remember: ten ones make one ten. See you next time!", id: "Ingat ya, sepuluh satuan sama dengan satu puluhan. Sampai jumpa!" },
    min: 6,
    sfx: [{ at: 1.8, kind: "zip" }, { at: 3, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.55, 110, 215],
  rain: [1, 200, 220],
  count: [1.25, 165, 262],
  lost: [1.7, 105, 205],
  idea: [1, 200, 220],
  fill: [1, 200, 220],
  ten: [1.7, 285, 215],
  sweep: [1, 200, 220],
  answer: [1, 200, 220],
};

const TARGET = 35;
const ROCKS = Array.from({ length: 24 }, (_, i) => ({
  x: 30 + (i % 8) * 48.5 + (Math.floor(i / 8) % 2) * 9 + (noise(i, 1) - 0.5) * 18,
  y: 318 + Math.floor(i / 8) * 39 + (noise(i, 2) - 0.5) * 13,
  spin: noise(i, 5) * 72,
}));
/** Miko packs these ten. The learner packs ten of the others. */
const MIKO_ROCKS = [1, 3, 6, 8, 10, 13, 15, 17, 20, 22];
const LEARNER_ROCKS = ROCKS.map((_, i) => i).filter((i) => !MIKO_ROCKS.includes(i));
const COUNTED = [0, 8, 1, 9];
const OPTIONS = [42, 24, 6];

const POSES: Record<string, MikoPose> = {
  rain: { left: 120, right: 120, mood: "wow", look: { x: 0.4, y: -1 } },
  count: { right: 62, look: { x: 0.6, y: 1 } },
  lost: { left: 150, right: 20, mood: "puzzled", look: { x: 0, y: -0.6 } },
  idea: { right: 155, mood: "wow", look: { x: 0.5, y: -0.4 } },
  fill: { right: 78, look: { x: 1, y: 0.2 } },
  ten: { right: 85, look: { x: 1, y: 0 } },
  sweep: { right: 50, look: { x: 0.8, y: 1 } },
  full: { left: 150, right: 150 },
  line: { right: 80, look: { x: 1, y: 0 } },
  quiz: { left: 140, look: { x: 0.6, y: 0.9 } },
  answer: { left: 145, right: 145, look: { x: 0.4, y: -0.8 } },
  order: { left: 30, right: 130, mood: "wow", look: { x: 1, y: -0.8 } },
  load: { right: 75, look: { x: 1, y: 0.2 } },
  right: { left: 150, right: 150 },
  launch: { left: 40, right: 135, mood: "wow", look: { x: 0.9, y: -0.9 } },
};

type Pick = { rock: number; at: number };
type Cargo = { tens: number; ones: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [sweepState, setSweep] = useState<{ run?: number; picks: Pick[] }>({ picks: [] });
  const [quizState, setQuiz] = useState<QuizState>({ wrong: [], at: -9 });
  const [loadState, setLoad] = useState<{ run?: number; cargo: Cargo; at: number }>({ cargo: { tens: 0, ones: 0 }, at: 0 });
  const [drag, setDrag] = useState<{ kind: keyof Cargo; x: number; y: number; fromX: number; fromY: number } | null>(null);
  const lastSpoken = useRef(0);

  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);

  // --- Learner progress -------------------------------------------------
  let picks = sweepState.run === runs.sweep ? sweepState.picks : [];
  if (at("full") >= 0 && picks.length < 10) picks = LEARNER_ROCKS.slice(0, 10).map((rock) => ({ rock, at: -9 }));
  const loose = LEARNER_ROCKS.filter((rock) => !picks.some((p) => p.rock === rock));
  const wrong = quizState.run === runs.quiz ? quizState.wrong : [];
  let cargo = loadState.run === runs.load ? loadState.cargo : { tens: 0, ones: 0 };
  if (at("right") >= 0) cargo = { tens: 3, ones: 5 };
  const total = cargo.tens * 10 + cargo.ones;

  const pickRock = (rock: number) => {
    if (turn !== "sweep" || picks.length >= 10 || picks.some((p) => p.rock === rock)) return;
    const next = [...picks, { rock, at: wall }];
    setSweep({ run: runs.sweep, picks: next });
    sfx("pop", next.length);
    if (next.length >= 10) solve();
    else if (wall - lastSpoken.current > 0.5) {
      lastSpoken.current = wall;
      speak(String(next.length));
    }
  };
  const sweepOver = (event: PointerEvent<SVGGraphicsElement>) => {
    // A mouse that only passes over the rocks does not pick them.
    if (event.type === "pointermove" && event.buttons === 0) return;
    const p = localPoint(event);
    if (!p) return;
    const hit = loose.find((i) => Math.hypot(X(ROCKS[i]!.x) - p.x, ROCKS[i]!.y - p.y) < 25);
    if (hit !== undefined) pickRock(hit);
  };

  const answer = (value: number) => {
    if (turn !== "quiz" || wrong.includes(value)) return;
    if (value === 24) {
      solve();
      return;
    }
    setQuiz({ run: runs.quiz, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(value === 42 ? "movie.starRocks.not42" : "movie.starRocks.not6"));
  };

  const load = (kind: keyof Cargo, by: 1 | -1) => {
    if (turn !== "load") return;
    let next = { ...cargo, [kind]: cargo[kind] + by };
    if (next[kind] < 0) return;
    if (next.tens > 6 || (next.ones === 10 && next.tens === 6)) {
      sfx("oops");
      react(t("movie.starRocks.fullRocket"));
      return;
    }
    if (next.ones === 10) {
      next = { tens: next.tens + 1, ones: 0 };
      sfx("zip");
      react(t("movie.starRocks.bundled"));
    } else {
      sfx("pop", by > 0 ? (kind === "tens" ? next.tens * 2 : next.ones) : 0);
      speak(String(next.tens * 10 + next.ones));
    }
    setLoad({ run: runs.load, cargo: next, at: wall });
  };
  const launch = () => {
    if (turn !== "load") return;
    if (total === TARGET) {
      solve();
      return;
    }
    sfx("oops");
    setLoad({ run: runs.load, cargo, at: wall });
    react(t(total < TARGET ? "movie.starRocks.tooFew" : "movie.starRocks.tooMany", { total, target: TARGET }));
  };

  // --- Camera -----------------------------------------------------------
  const camera = cameraAt({ at, calm }, CUES, CAMERA);
  const quake = calm ? 0 : (at("rain") > 0.7 && at("rain") < 3.2 ? 2.2 : 0) + (at("launch") > LIFTOFF && at("launch") < LIFTOFF + 2 ? 4 : 0);

  // --- Bags -------------------------------------------------------------
  const bagHome = X(312);
  const flown = MIKO_ROCKS.map((_, i) => since("fill", FILL_FROM - 0.6 + i * FILL_STEP, 0.6));
  const inFirst = flown.filter((k) => k >= 1).length;
  const leaving = easeInOut(since("order", 0, 0.7));
  const firstX = lerp(lerp(bagHome, X(204), easeInOut(since("sweep", 0, 0.8))), X(166), easeInOut(since("line", 0, 0.9)));
  const secondX = lerp(bagHome, X(246), easeInOut(since("line", 0, 0.9)));
  const inSecond = picks.filter((p) => wall - p.at > 0.45).length;
  const jump = hop("full", 5) + hop("answer", 4) + hop("right", 6);

  // --- Rocket -----------------------------------------------------------
  const landed = easeOut(since("order", 0.4, 2.6));
  const climb = since("launch", LIFTOFF, 2.4) ** 2;
  const rocketX = X(300);
  const rocketY = GROUND - 4 - (1 - landed) * 620 - climb * 760;
  const flame = at("order") > 0.4 && landed < 0.99 ? 1 - landed * 0.6 : climb > 0 && climb < 1 ? 1.5 : 0;
  const rocketVisible = at("order") > 0.3 && climb < 1;

  const showHint = (since0: number) => wall - since0 > 6;
  const lastPick = picks[picks.length - 1]?.at ?? -99;

  const supply = (kind: keyof Cargo, x: number) => {
    const held = drag?.kind === kind ? drag : null;
    const label = t(kind === "tens" ? "movie.starRocks.addTen" : "movie.starRocks.addOne");
    const art = kind === "tens" ? <g transform="translate(0 36) scale(.78)"><Pouch filled={10} closed={1} /></g> : <StarRock x={0} y={4} r={25} />;
    return (
      <g key={kind}>
        <ellipse cx={x} cy="398" rx="46" ry="13" fill="#0B1026" opacity="0.4" />
        <Tag x={x} y={419} text={`+${kind === "tens" ? 10 : 1}`} color={kind === "tens" ? "#FBBF24" : "#22D3EE"} />
        <g transform={`translate(${x} 354)`} opacity={held ? 0.35 : 1}>{art}</g>
        <SceneButton
          label={label}
          onPress={() => load(kind, 1)}
          onPointerDown={(event) => {
            const p = localPoint(event);
            if (!p) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({ kind, x: p.x, y: p.y, fromX: event.clientX, fromY: event.clientY });
          }}
          onPointerMove={(event) => {
            const p = held && localPoint(event);
            if (p) setDrag({ ...held, x: p.x, y: p.y });
          }}
          onPointerUp={(event) => {
            // A short press is a tap, which the button counts itself. A drag must end on the rocket.
            const p = held && localPoint(event);
            setDrag(null);
            if (!held || !p || Math.hypot(event.clientX - held.fromX, event.clientY - held.fromY) < TAP_SLOP) return;
            if (Math.abs(p.x - rocketX) < 90 && p.y < GROUND + 25) load(kind, 1);
            else sfx("thud");
          }}
          onPointerCancel={() => setDrag(null)}
        >
          <rect x={x - 48} y="302" width="96" height="138" fill="transparent" />
        </SceneButton>
        {held ? <g transform={`translate(${held.x} ${held.y - 8})`} pointerEvents="none">{art}</g> : null}
      </g>
    );
  };

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} quake={quake}>
        {/* Rocket */}
        {rocketVisible ? (
          <g transform={`translate(${rocketX + (flame > 1 ? Math.sin(wall * 60) * 1.5 : 0)} ${rocketY})`}>
            <Rocket flame={flame} wall={wall} screen={String(TARGET)}>
            {Array.from({ length: cargo.tens }, (_, i) => (
              <g key={i} transform={`translate(${((i % 3) - 1) * 33} ${-136 + Math.floor(i / 3) * 33}) scale(.33)`}>
                <Pouch filled={0} closed={1} />
              </g>
            ))}
            <line x1="-46" y1="-98" x2="46" y2="-98" stroke="#818CF8" strokeOpacity="0.5" strokeWidth="2" />
            {Array.from({ length: cargo.ones }, (_, i) => (
              <StarRock key={i} x={((i % 5) - 2) * 19} y={-84 + Math.floor(i / 5) * 20} r={9} tone={i} />
            ))}
            {turn === "load" ? (
              <>
                {cargo.tens > 0 ? (
                  <SceneButton label={t("movie.starRocks.removeTen")} onPress={() => load("tens", -1)}>
                    <rect x="-53" y="-174" width="106" height="74" fill="transparent" />
                  </SceneButton>
                ) : null}
                {cargo.ones > 0 ? (
                  <SceneButton label={t("movie.starRocks.removeOne")} onPress={() => load("ones", -1)}>
                    <rect x="-53" y="-98" width="106" height="54" fill="transparent" />
                  </SceneButton>
                ) : null}
              </>
            ) : null}
            </Rocket>
          </g>
        ) : null}
        <LiftoffSmoke e={at("launch") - LIFTOFF} x={rocketX} y={GROUND} />

        {/* Miko */}
        <MikoActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
          {now === "lost" ? <PuzzledMarks e={at("lost")} wall={wall} /> : null}
          {now === "idea" ? <IdeaBulb e={at("idea")} wall={wall} /> : null}
        </MikoActor>

        {/* Bags */}
        {at("idea") > 1.4 && leaving < 1 ? (
          <g transform={`translate(${firstX} ${GROUND + 12}) scale(${(1 - leaving) * backOut(since("idea", 1.5, 0.5))})`}>
            <Pouch filled={inFirst} closed={easeInOut(since("ten", 0.2, 0.5))} glow={now === "quiz" ? 0.5 + 0.5 * Math.sin(wall * 4) : 0} />
          </g>
        ) : null}
        {at("sweep") > 0.4 && leaving < 1 ? (
          <g transform={`translate(${secondX} ${GROUND + 12}) scale(${(1 - leaving) * backOut(since("sweep", 0.5, 0.5))})`}>
            <Pouch filled={inSecond} closed={easeInOut(since("full", 0.6, 0.45))} glow={turn === "sweep" || now === "quiz" ? 0.5 + 0.5 * Math.sin(wall * 4) : 0} />
            {turn === "sweep" ? (
              <SceneButton label={t("movie.starRocks.addOneToBag")} onPress={() => loose[0] !== undefined && pickRock(loose[0])}>
                <rect x="-46" y="-100" width="92" height="104" fill="transparent" />
              </SceneButton>
            ) : null}
          </g>
        ) : null}

        {/* Loose rocks */}
        {ROCKS.map((rock, i) => {
          const home = { x: X(rock.x), y: rock.y };
          const fall = since("rain", 0.2 + noise(i, 11) * 2, 0.85);
          if (fall <= 0 || leaving >= 1) return null;
          let x = home.x;
          let y = lerp(view.y - 60, home.y, calm ? 1 : bounce(fall));
          let r = 14;
          const mine = MIKO_ROCKS.indexOf(i);
          const picked = picks.find((p) => p.rock === i);
          const k = mine >= 0 ? flown[mine]! : picked ? clamp01((wall - picked.at) / 0.45) : 0;
          if (k >= 1) return null;
          if (k > 0) {
            const to = { x: mine >= 0 ? bagHome : secondX, y: GROUND - 62 };
            ({ x, y } = flight(k, home, to, 46));
            r = lerp(14, 10, k);
          } else if (at("line") > 0) {
            const slot = loose.indexOf(i);
            const move = since("line", 0.2 + slot * 0.15, 0.7);
            ({ x, y } = flight(move, home, { x: X(338) + (slot % 2 ? 18 : -18), y: GROUND - 8 - Math.floor(slot / 2) * 36 }, 40));
            r = lerp(14, 16, move) * (1 - leaving);
          } else if (now === "lost" && !calm) x += Math.sin(wall * 20 + i) * 1.6;
          const wiggle = turn === "sweep" && !calm ? Math.sin(wall * 5 + i * 2) * 9 : 0;
          return <StarRock key={i} x={x} y={y} r={r} spin={rock.spin + wiggle + (1 - fall) * 300 + k * 260} tone={i} />;
        })}

        {now === "count"
          ? COUNTED.map((rock, i) => {
              const s = backOut(since("count", 1.6 + i * 0.6, 0.3));
              return s > 0 ? <BigText key={rock} x={X(ROCKS[rock]!.x)} y={ROCKS[rock]!.y - 27} size={27 * s} color="#22D3EE">{i + 1}</BigText> : null;
            })
          : null}
        {now === "fill" && inFirst > 0 ? (
          <BigText x={bagHome} y={142} size={54 * (0.8 + 0.2 * backOut(since("fill", FILL_FROM + (inFirst - 1) * FILL_STEP, 0.3)))} color="#FBBF24">{inFirst}</BigText>
        ) : null}
        {now === "ten" ? <Tag x={bagHome} y={150} text={t("movie.starRocks.tensLabel", { count: 1 })} color="#FBBF24" scale={backOut(since("ten", 1, 0.45))} /> : null}
        {(turn === "sweep" && at("sweep") > 1) || (now === "full" && at("full") < 2.6) ? (
          <g role="status">
            <BigText x={bagHome} y={142} size={50} color={picks.length >= 10 ? "#34D399" : "#FBBF24"}>{`${picks.length}/10`}</BigText>
          </g>
        ) : null}
        <Confetti e={calm ? 0 : at("full") - 0.8} x={bagHome} y={190} />

        {at("line") > 0 && leaving === 0 ? (
          <>
            <Tag x={X(206)} y={306} text={t("movie.starRocks.tensLabel", { count: 2 })} color="#FBBF24" scale={backOut(since("line", 1.3, 0.4))} />
            <Tag x={X(338)} y={306} text={t("movie.starRocks.onesLabel", { count: 4 })} color="#22D3EE" scale={backOut(since("line", 2.2, 0.4))} />
          </>
        ) : null}

        {/* Challenge 1: swipe */}
        {turn === "sweep" ? (
          <>
            <rect
              x={view.x}
              y={GROUND + 16}
              width={view.w}
              height={view.y + view.h - GROUND - 16}
              fill="transparent"
              className="cursor-pointer"
              data-testid="sweep-area"
              onPointerDown={sweepOver}
              onPointerMove={sweepOver}
            />
            {(picks.length === 0 && at("sweep") > 1.2) || (picks.length > 0 && showHint(lastPick)) ? (
              <HintHand x={X(200 + Math.sin(wall * 1.6) * 120)} y={352 + Math.sin(wall * 3.2) * 16} press={1} />
            ) : null}
          </>
        ) : null}

        {/* Challenge 2: quiz */}
        {turn === "quiz" ? (
          <AnswerBubbles options={OPTIONS} xs={[78, 200, 322].map(X)} y={372} e={at("quiz")} wall={wall} calm={calm} wrong={wrong} wrongAt={quizState.at} onAnswer={answer} />
        ) : null}

        {now === "answer" ? (
          <g>
            {[
              { text: "20", from: X(206), to: 126, delay: 1.5, color: "#FBBF24" },
              { text: "4", from: X(338), to: 262, delay: 3.1, color: "#22D3EE" },
            ].map((part) => {
              const rise = easeOut(since("answer", part.delay, 0.8));
              const merge = easeInOut(since("answer", 4.5, 0.6));
              return rise > 0 && merge < 1 ? (
                <BigText key={part.text} x={lerp(lerp(part.from, part.to, rise), 200, merge)} y={lerp(230, 88, rise)} size={62} color={part.color} opacity={1 - merge}>{part.text}</BigText>
              ) : null;
            })}
            <BigText x={200} y={88} size={46 * backOut(since("answer", 2.8, 0.4))} opacity={1 - since("answer", 4.5, 0.4)}>+</BigText>
            {at("answer") > 4.8 ? (
              <g transform={`translate(200 88) scale(${backOut(since("answer", 4.8, 0.5))})`}>
                <BigText x={-27} y={-6} size={84} color="#FBBF24">2</BigText>
                <BigText x={27} y={-6} size={84} color="#22D3EE">4</BigText>
              </g>
            ) : null}
          </g>
        ) : null}
        <Confetti e={calm ? 0 : at("answer") - 4.8} x={200} y={90} />
        <Confetti e={calm ? 0 : at("right") - 0.1} x={rocketX} y={130} />

        {/* Challenge 3: load the rocket */}
        {turn === "load" ? (
          <>
            <g role="status">
              <BigText x={X(178)} y={186} size={46 * (1 + 0.25 * (1 - clamp01((wall - loadState.at) / 0.3)))} color={total === TARGET ? "#34D399" : "#FFFFFF"}>{total}</BigText>
            </g>
            {supply("tens", X(66))}
            {supply("ones", X(180))}
            <SceneButton label={t("movie.starRocks.launch")} onPress={launch}>
              <rect x={X(312) - 72} y="320" width="144" height="86" fill="transparent" />
              <rect x={X(312) - 68} y="334" width="136" height="66" rx="33" fill="#B91C1C" />
              <rect x={X(312) - 68} y="328" width="136" height="64" rx="32" fill="#EF4444" stroke="#FFFFFF" strokeWidth="3" />
              <text x={X(312)} y="367" textAnchor="middle" fontSize="20" fontWeight="800" fill="#FFFFFF">{t("movie.starRocks.launch")}</text>
            </SceneButton>
            {!drag && total === 0 && at("load") > 1 ? (
              <HintHand
                x={lerp(X(66), rocketX - 20, easeInOut(clamp01((wall % 2.6) / 1.7)))}
                y={lerp(355, 190, easeInOut(clamp01((wall % 2.6) / 1.7)))}
                press={1}
              />
            ) : null}
          </>
        ) : null}

        {now === "launch" ? <Countdown e={at("launch")} x={X(178)} y={150} /> : null}

        {now === "bye" ? (
          <g>
            {Array.from({ length: 10 }, (_, i) => {
              const k = since("bye", 1.2 + i * 0.05, 0.6);
              const from = { x: X(178) + (i % 5) * 34, y: 112 + Math.floor(i / 5) * 36 };
              const p = flight(k, from, { x: X(270), y: 190 }, 30);
              return k < 1 ? <StarRock key={i} x={p.x} y={p.y} r={14 * backOut(since("bye", 0.1 + i * 0.05, 0.3))} tone={i} /> : null;
            })}
            <g transform={`translate(${X(270)} ${GROUND - 20}) scale(${1.25 * backOut(since("bye", 1, 0.5))})`}>
              <Pouch filled={at("bye") > 2.2 ? 10 : 0} closed={easeInOut(since("bye", 2.2, 0.4))} />
            </g>
            <Tag x={X(270)} y={100} text={t("movie.starRocks.recap")} color="#FBBF24" scale={backOut(since("bye", 2.8, 0.45))} />
            <Confetti e={calm ? 0 : at("bye") - 3} x={X(270)} y={170} />
          </g>
        ) : null}
    </SpaceStage>
  );
}

export const STAR_ROCK_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "fill", at: 5 } };
