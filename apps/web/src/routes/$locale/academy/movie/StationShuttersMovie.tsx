import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { RotateCcw, RotateCw } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti, SceneButton } from "./props";
import {
  DustStorm,
  NAME_OF,
  RealShapes,
  ShapeBoard,
  ShapeIcon,
  ShapeLabel,
  Shutter,
  SHUTTER_COLORS,
  StationWall,
  TURN_PERIOD,
  WindowHole,
  type ShapeName,
  type WindowShape,
} from "./shuttersArt";
import { AliActor, PALETTES, PuzzledMarks, sceneClock, SpaceStage } from "./stage";
import { backOut, easeInOut, type MovieCue } from "./timeline";

type Turned = Exclude<ShapeName, "circle">;
type Guess = Turned | "diamond";
type WallWindow = { shape: WindowShape; turn: number; size?: number };

type Windows = {
  /** Windows that were put in turned. The first one is the guess. */
  turned: readonly { name: Turned; turn: number }[];
  guesses: readonly [Guess, Guess, Guess];
  /** Name to look for on the last wall. */
  wanted: Turned;
  last: readonly WallWindow[];
};

/** One press of a turn button. Every window is a whole number of presses away. */
export const TURN_STEP = 15;

/** The first play is the tilted square. Each replay asks about another turned shape and another wall. */
export const SHUTTER_SETS: readonly Windows[] = [
  {
    turned: [{ name: "square", turn: 45 }, { name: "triangle", turn: 60 }, { name: "rectangle", turn: 30 }],
    guesses: ["diamond", "square", "rectangle"],
    wanted: "square",
    last: [{ shape: "rhombus", turn: 0 }, { shape: "square", turn: 45 }, { shape: "rectangle", turn: 90 }, { shape: "square", turn: 0, size: 0.8 }, { shape: "triangle", turn: 0 }, { shape: "square", turn: 20 }],
  },
  {
    turned: [{ name: "triangle", turn: 60 }, { name: "rectangle", turn: 90 }, { name: "square", turn: 45 }],
    guesses: ["rectangle", "diamond", "triangle"],
    wanted: "triangle",
    last: [{ shape: "triangle", turn: 60 }, { shape: "trapezoid", turn: 0 }, { shape: "sail", turn: 0 }, { shape: "curvy", turn: 0 }, { shape: "triangle", turn: 25, size: 0.85 }, { shape: "square", turn: 45 }],
  },
  {
    turned: [{ name: "rectangle", turn: 120 }, { name: "square", turn: 45 }, { name: "triangle", turn: 90 }],
    guesses: ["rectangle", "square", "diamond"],
    wanted: "rectangle",
    last: [{ shape: "rectangle", turn: 90 }, { shape: "parallelogram", turn: 0 }, { shape: "rhombus", turn: 0 }, { shape: "trapezoid", turn: 0 }, { shape: "plank", turn: 20 }, { shape: "rectangle", turn: 135 }],
  },
];

/** True when a shutter that was turned this far covers the window exactly. */
export const fits = (name: Turned, shutter: number, window: number) => (((shutter - window) % TURN_PERIOD[name]) + TURN_PERIOD[name]) % TURN_PERIOD[name] === 0;

/** Why a window on the last wall does not have the wanted name. */
export function missHint(shape: WindowShape, wanted: Turned) {
  if (shape === "curvy") return "curvy";
  if (shape === "circle") return "round";
  if (NAME_OF[shape] === "triangle") return "threeSides";
  if (wanted === "triangle") return "fourSides";
  if (NAME_OF[shape] === "rectangle") return "longShort";
  return shape === "rhombus" ? "squashed" : "leaning";
}

const SPOKEN: Record<Locale, Record<Turned, string>> = {
  en: { square: "square", triangle: "triangle", rectangle: "rectangle" },
  id: { square: "persegi", triangle: "segitiga", rectangle: "persegi panjang" },
};

const buildCues = ({ wanted }: Windows, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! Another dust storm is on its way, and the station's windows are open again!",
          id: "Assalamualaikum, ini Ali lagi! Badai debu datang lagi, dan jendela stasiun terbuka semua!",
        }
      : {
          en: "Hi, it's Ali! A dust storm is on its way to our space station on Terra Pebble!",
          id: "Assalamualaikum, ini Ali! Badai debu sedang menuju stasiun antariksa kita di Planet Kerikil!",
        },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "windows",
    say: {
      en: "All these windows are open! Each one needs a shutter with exactly the same shape.",
      id: "Semua jendela ini terbuka! Setiap jendela butuh penutup yang bentuknya sama persis.",
    },
    min: 4.5,
  },
  {
    id: "brought",
    say: {
      en: "I have four kinds of shutters. A circle is round. A triangle has three straight sides.",
      id: "Aku punya empat macam penutup. Lingkaran bentuknya bulat. Segitiga punya tiga sisi lurus.",
    },
    min: 5,
    sfx: [
      { at: 2.1, kind: "pop", step: 0 },
      { at: 3.7, kind: "pop", step: 1 },
    ],
  },
  {
    id: "four",
    say: {
      en: "This rectangle has two long sides and two short sides. A square has four sides of the same length.",
      id: "Persegi panjang ini punya dua sisi panjang dan dua sisi pendek. Persegi punya empat sisi yang sama panjang.",
    },
    min: 5.6,
    sfx: [
      { at: 0.3, kind: "pop", step: 2 },
      { at: 3.9, kind: "pop", step: 3 },
    ],
  },
  {
    id: "corners",
    say: {
      en: "And both of them have four square corners, just like the corners of a book.",
      id: "Keduanya juga punya empat sudut siku-siku, seperti sudut buku.",
    },
    min: 4.5,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "guess",
    turn: true,
    say: {
      en: "Now look closely at this window. Someone put it in turned! What shape is it?",
      id: "Sekarang perhatikan jendela ini. Jendelanya dipasang terputar! Bangun apa ini?",
    },
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "guessed",
    say: {
      en: "Good eyes! Let's test it with a shutter. It only closes when the shape is the same.",
      id: "Matamu jeli! Ayo kita uji dengan penutup. Penutupnya hanya bisa menutup kalau bentuknya sama.",
    },
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "turn",
    turn: true,
    say: {
      en: "Turn the shutter until it lines up with the window. Then press Close!",
      id: "Putar penutupnya sampai pas dengan jendela. Lalu tekan Tutup!",
    },
  },
  {
    id: "fitted",
    say: {
      en: "All three are closed! We turned every shutter, and not one of them changed its shape.",
      id: "Ketiganya tertutup! Semua penutup kita putar, dan tidak ada yang berubah bentuk.",
    },
    min: 4.5,
    sfx: [{ at: 0.1, kind: "tada" }],
  },
  {
    id: "still",
    say: {
      en: "So a tilted square is still a square. It keeps its four equal sides and its four square corners.",
      id: "Jadi, persegi yang miring tetap persegi. Keempat sisinya tetap sama panjang dan keempat sudutnya tetap siku-siku.",
    },
    min: 5.5,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "round",
    say: {
      en: "And the circle? It looks the same whichever way you turn it, so it closes right away!",
      id: "Kalau lingkaran? Diputar ke mana pun tetap terlihat sama, jadi langsung bisa ditutup!",
    },
    min: 4.8,
    sfx: [{ at: 1.9, kind: "thud" }],
  },
  {
    id: "storm",
    say: {
      en: "Here comes the storm! Quick, there is one more wall of windows!",
      id: "Badainya datang! Cepat, masih ada satu dinding jendela lagi!",
    },
    min: 3.8,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "alone",
    turn: true,
    say: {
      en: `This one is all yours! Tap every ${SPOKEN.en[wanted]} window, then press Check.`,
      id: `Yang ini tugasmu sendiri! Ketuk semua jendela ${SPOKEN.id[wanted]}, lalu tekan Periksa.`,
    },
  },
  {
    id: "aloneSolved",
    say: {
      en: `You found every ${SPOKEN.en[wanted]}, even the turned ones! I'll close the other windows, and the dust stays out.`,
      id: `Semua ${SPOKEN.id[wanted]} ketemu, yang terputar juga! Jendela lainnya aku tutup, jadi debu tidak bisa masuk.`,
    },
    min: 5,
    sfx: [
      { at: 0.1, kind: "tada" },
      { at: 2.6, kind: "thud" },
    ],
  },
  {
    id: "recap",
    say: {
      en: "To name a shape, count its sides and look at its corners. Turning it never changes its name.",
      id: "Untuk mengenali bangun datar, hitung sisinya dan lihat sudutnya. Walaupun diputar, namanya tetap sama.",
    },
    min: 5.5,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "Look around your home! A floor tile can be a square, a door can be a rectangle, and a plate can be a circle.",
      id: "Coba lihat sekeliling rumahmu! Ubin lantai bisa berbentuk persegi, pintu persegi panjang, dan piring lingkaran.",
    },
    min: 6,
    sfx: [{ at: 0.3, kind: "pop", step: 2 }],
  },
  {
    id: "bye",
    say: {
      en: "Thank you for keeping the station clean! Now name some shapes on your own. Bye!",
      id: "Terima kasih, stasiun kita tetap bersih! Sekarang coba sebutkan nama bangun datar sendiri, ya. Dadah!",
    },
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const AT_WALL = { x: 1, y: 0 };
const AT_BOARD = { x: 0.7, y: -1 };
const POSES: Record<string, AliPose> = {
  windows: { left: 70, right: 70, mood: "wow", look: AT_WALL },
  brought: { right: 140, look: AT_BOARD },
  four: { right: 140, look: AT_BOARD },
  corners: { right: 140, look: AT_BOARD },
  guess: { left: 135, mood: "puzzled", look: AT_WALL },
  guessed: { right: 120, look: AT_WALL },
  turn: { right: 95, look: AT_WALL },
  fitted: { left: 150, right: 150, mood: "wow", look: AT_WALL },
  still: { right: 140, look: AT_BOARD },
  round: { right: 110, look: AT_WALL },
  storm: { left: 80, right: 110, mood: "wow", look: AT_WALL },
  alone: { left: 135, mood: "puzzled", look: AT_WALL },
  aloneSolved: { left: 150, right: 150, mood: "wow", look: AT_WALL },
  recap: { right: 140, look: AT_BOARD },
  real: { right: 140, look: AT_BOARD },
};

const WALL = { x: 264, y: 206 };
/** Time each shutter appears on the board: [cue, seconds]. */
const SHOWN: readonly [ShapeName, string, number][] = [
  ["circle", "brought", 2.1],
  ["triangle", "brought", 3.7],
  ["rectangle", "four", 0.3],
  ["square", "four", 3.9],
];
const BIG = 66;
const CELL = { w: 84, h: 92, r: 34 };

type Tries = { run?: number; wrong: Guess[] };
type Turning = { run?: number; index: number; angle: number; closed: boolean };
type Picking = { run?: number; picked: number[]; asked: number | null };
const NO_TRIES: Tries = { wrong: [] };
const START_TURN: Turning = { index: 0, angle: 0, closed: false };
const NO_PICKS: Picking = { picked: [], asked: null };

const BUTTON = `inline-flex min-h-14 min-w-12 items-center justify-center gap-2 rounded-2xl px-2 text-base font-extrabold leading-tight short:min-h-12 sm:text-lg ${FOCUS}`;
const PLAIN = "bg-[#FDE68A] text-[#111827] hover:bg-white";

function Scene({
  version: { windows, cues },
  at,
  wall,
  view,
  calm,
  talking,
  turn,
  runs,
  solve,
  sfx,
  react,
  controls,
}: MovieSceneProps & { version: { windows: Windows; cues: MovieCue[] } }) {
  const { t } = useTranslation("academy");
  const [guessing, setGuessing] = useState<Tries>(NO_TRIES);
  const [turning, setTurning] = useState<Turning>(START_TURN);
  const [picking, setPicking] = useState<Picking>(NO_PICKS);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { turned, guesses, wanted, last } = windows;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? Math.ceil(k) : k);
  const glide = (id: string, delay: number, length: number) => (calm ? (after(id) ? 1 : 0) : easeInOut(since(id, delay, length)));
  const text = (key: string, vars: Record<string, string> = {}) => t(`movie.stationShutters.${key}`, vars);

  const tries = guessing.run === runs.guess ? guessing : NO_TRIES;
  const own = turning.run === runs.turn ? turning : START_TURN;
  const picks = picking.run === runs.alone ? picking : NO_PICKS;
  const target = turned[0]!.name;

  // --- Challenge 1: name the turned window ------------------------------------
  const answerGuess = (name: Guess) => {
    if (turn !== "guess" || tries.wrong.includes(name)) return;
    if (name === target) {
      solve();
      return;
    }
    sfx("oops");
    setGuessing({ run: runs.guess, wrong: [...tries.wrong, name] });
    if (target === "triangle") react(text("guess.fourSides", { shape: text(`inLine.${name}`) }));
    else react(text(name === "diamond" ? "guess.diamond" : name === "rectangle" ? "guess.longShort" : "guess.equal"));
  };

  // --- Challenge 2: turn the three shutters until they fit ---------------------
  const current = turned[own.index]!;
  const turnBy = (step: number) => {
    if (turn !== "turn" || own.closed) return;
    setTurning({ ...own, run: runs.turn, angle: own.angle + step });
    sfx("pop", Math.abs(own.angle + step) / TURN_STEP % 6);
  };
  const close = () => {
    if (turn !== "turn" || own.closed) return;
    if (!fits(current.name, own.angle, current.turn)) {
      sfx("oops");
      react(text(own.angle === 0 ? "notTurned" : "notYet"));
      return;
    }
    sfx("thud");
    setTurning({ ...own, run: runs.turn, closed: true });
    if (own.index === turned.length - 1) {
      solve();
      return;
    }
    const line = text(`closed.${current.name}`);
    react(line, line);
  };
  const nextWindow = () => {
    if (turn !== "turn" || !own.closed) return;
    setTurning({ run: runs.turn, index: own.index + 1, angle: 0, closed: false });
    sfx("whoosh");
    const line = text("nextLine", { shape: text(`inLine.${turned[own.index + 1]!.name}`) });
    react(line, line);
  };

  // --- Challenge 3: find every window with the wanted name ----------------------
  const wantedName = text(`inLine.${wanted}`);
  const toggle = (i: number) => {
    if (turn !== "alone") return;
    const on = picks.picked.includes(i);
    setPicking({ run: runs.alone, picked: on ? picks.picked.filter((p) => p !== i) : [...picks.picked, i], asked: picks.asked === i ? null : picks.asked });
    sfx("pop", on ? 0 : 3);
  };
  const check = () => {
    if (turn !== "alone") return;
    const wrong = picks.picked.find((i) => NAME_OF[last[i]!.shape] !== wanted);
    const missing = last.some((w, i) => NAME_OF[w.shape] === wanted && !picks.picked.includes(i));
    if (wrong === undefined && !missing) {
      solve();
      return;
    }
    sfx("oops");
    setPicking({ ...picks, run: runs.alone, asked: wrong ?? null });
    if (picks.picked.length === 0) react(text("alone.none", { shape: wantedName }));
    else if (wrong === undefined) react(text("alone.missing", { shape: wantedName }));
    else react(text(`alone.${missHint(last[wrong]!.shape, wanted)}`, { shape: wantedName }));
  };

  // --- What is on screen --------------------------------------------------------
  const wallX = X(WALL.x);
  const away = view.w * 1.2;
  const toBig = glide("guess", 0, 0.7);
  const toLast = glide("storm", 0.2, 0.9);
  const turnDone = after("fitted") || (after("turn") && turn !== "turn");
  const aloneDone = after("aloneSolved") || (after("alone") && turn !== "alone");
  const shownIndex = after("fitted") ? turned.length - 1 : after("turn") ? own.index : 0;
  const big = turned[shownIndex]!;
  const isShut = turnDone || (after("turn") && own.closed);
  const circleTurn = calm ? 0 : Math.max(0, 1 - since("round", 0.3, 1.5)) * 200;
  const circleShut = calm ? (now === "round" ? 1 : 0) : since("round", 1.8, 0.15);
  const storm = after("storm") ? show(since("storm", 0.1, 0.8)) * (calm ? (after("aloneSolved") ? 0 : 1) : 1 - since("aloneSolved", 1.2, 1.4)) : 0;
  const jump = hop("guessed", 2) + hop("fitted", 3) + hop("aloneSolved", 3) + hop("bye", 2);
  const board = (["brought", "four", "corners", "still", "recap", "real"] as const).find((id) => id === now);

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X} planet={{ x: 50, y: 44, scale: 0.6 }}>
      {/* First wall: four open windows, seen from a little further away */}
      {toBig < 1 ? (
        <g transform={`translate(${wallX - toBig * away} ${WALL.y})`}>
          <StationWall w={232} h={196}>
            {[{ name: "circle" as ShapeName, turn: 0 }, ...turned].map(({ name, turn: angle }, i) => (
              <g key={name} transform={`translate(${i % 2 === 0 ? -54 : 54} ${i < 2 ? -44 : 44})`}>
                <WindowHole shape={name} r={35} turn={angle} />
              </g>
            ))}
          </StationWall>
        </g>
      ) : null}

      {/* One big window with its shutter */}
      {toBig > 0 && toLast < 1 ? (
        <g transform={`translate(${wallX + (1 - toBig) * away - toLast * away} ${WALL.y})`}>
          <StationWall w={232} h={208}>
            {now === "round" || (after("round") && toLast < 1) ? (
              <g data-testid="round-window" transform="translate(0 -6)">
                <WindowHole shape="circle" r={BIG + 8} turn={0} />
                <Shutter name="circle" shape="circle" r={BIG + 8} turn={circleTurn} opacity={circleShut || after("storm") ? 1 : 0.72} />
              </g>
            ) : (
              <g data-testid="big-window" data-name={big.name} data-shut={isShut} role="img" aria-label={text(`look.${big.name}`)} transform="translate(0 -6)">
                <WindowHole shape={big.name} r={BIG} turn={big.turn} />
                {after("turn") ? <Shutter name={big.name} shape={big.name} r={BIG} turn={turnDone ? big.turn : own.angle} opacity={isShut ? 1 : 0.72} /> : null}
              </g>
            )}
            {/* One lamp per window */}
            {after("turn") && !after("round")
              ? turned.map((_, i) => {
                  const shut = i < shownIndex || (i === shownIndex && isShut);
                  return (
                    <g key={i} transform={`translate(${(i - 1) * 30} 88)`}>
                      <circle r="9" fill={shut ? "#34D399" : "#334155"} stroke="#F8FAFC" strokeWidth="2" />
                      {shut ? <path d="M-4 0.5 L-1 3.5 L4.5 -3.5" fill="none" stroke="#0B1026" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
                    </g>
                  );
                })
              : null}
          </StationWall>
        </g>
      ) : null}

      {/* Last wall: six windows to choose from */}
      {toLast > 0 ? (
        <g transform={`translate(${wallX + (1 - toLast) * away} ${WALL.y})`}>
          <StationWall w={264} h={208}>
            {last.map(({ shape, turn: angle, size = 1 }, i) => {
              const on = picks.picked.includes(i);
              const right = NAME_OF[shape] === wanted;
              const shut = aloneDone && (right || since("aloneSolved", 2.6, 0.01) > 0);
              const asked = picks.asked === i && turn === "alone";
              const art = (
                <g>
                  <WindowHole shape={shape} r={CELL.r * size} turn={angle} />
                  {shut ? <Shutter name={NAME_OF[shape]} shape={shape} r={CELL.r * size} turn={angle} /> : null}
                  {!aloneDone && on ? (
                    <g data-testid="picked">
                      <rect x={-CELL.w / 2 + 2} y={-CELL.h / 2 + 2} width={CELL.w - 4} height={CELL.h - 4} rx="14" fill="none" stroke={asked ? "#F472B6" : "#FDE047"} strokeWidth="4" strokeDasharray={asked ? "7 5" : undefined} />
                      <g transform={`translate(${CELL.w / 2 - 14} ${-CELL.h / 2 + 14})`}>
                        <circle r="12" fill={asked ? "#F472B6" : "#FDE047"} stroke="#0B1026" strokeWidth="2" />
                        {asked ? (
                          <text y="6" textAnchor="middle" fontSize="17" fontWeight="800" fill="#0B1026">
                            ?
                          </text>
                        ) : (
                          <path d="M-5 0.5 L-1.5 4 L5.5 -4" fill="none" stroke="#0B1026" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                        )}
                      </g>
                    </g>
                  ) : null}
                </g>
              );
              const place = `translate(${((i % 3) - 1) * CELL.w} ${i < 3 ? -CELL.h / 2 : CELL.h / 2})`;
              return turn === "alone" ? (
                <g key={i} transform={place}>
                  <SceneButton label={text("windowLabel", { number: String(i + 1), look: text(`look.${shape}`) })} aria-pressed={on} onPress={() => toggle(i)}>
                    <rect x={-CELL.w / 2 + 1} y={-CELL.h / 2 + 1} width={CELL.w - 2} height={CELL.h - 2} fill="transparent" />
                    {art}
                  </SceneButton>
                </g>
              ) : (
                <g key={i} transform={place}>
                  {art}
                </g>
              );
            })}
          </StationWall>
        </g>
      ) : null}

      <AliActor at={at} wall={calm ? 0 : wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {now === "guess" || now === "alone" ? <PuzzledMarks e={calm ? 9 : at(now)} wall={calm ? 0 : wall} /> : null}
      </AliActor>

      <DustStorm k={storm} wall={wall} view={view} calm={calm} />

      {board ? (
        <ShapeBoard opacity={board === "four" || board === "corners" ? 1 : show(since(board, 0, 0.3))}>
          {board === "brought" || board === "four" || board === "corners"
            ? SHOWN.map(([name, cue, delay], i) => {
                const k = since(cue, delay, 0.35);
                const x = (i - 1.5) * 90;
                return k > 0 ? (
                  <g key={name}>
                    <g transform={`translate(${x} -14) scale(${calm ? 1 : backOut(k)})`}>
                      <ShapeIcon shape={name} r={24} fill={SHUTTER_COLORS[name]} marks={board === "corners" && (name === "square" || name === "rectangle")} />
                    </g>
                    <ShapeLabel x={x} y={25} text={text(`names.${name}`)} />
                  </g>
                ) : null;
              })
            : null}
          {board === "still" ? (
            <g>
              <g transform="translate(-92 -10)">
                <ShapeIcon shape="square" r={30} fill={SHUTTER_COLORS.square} marks />
              </g>
              <g transform="translate(0 -10)" fill="none" stroke="#FDE047" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M-22 6 A26 26 0 0 1 20 2 M22 -12 L21 3 L7 1" />
              </g>
              <g transform="translate(92 -10)">
                <ShapeIcon shape="square" r={30} turn={calm ? 45 : 45 * easeInOut(since("still", 0.5, 1))} fill={SHUTTER_COLORS.square} marks />
              </g>
              <ShapeLabel x={-92} y={36} text={text("names.square")} />
              <ShapeLabel x={92} y={36} text={text("names.square")} />
            </g>
          ) : null}
          {board === "recap" ? (
            <g>
              <g transform="translate(-142 4)">
                <ShapeIcon shape="triangle" r={27} turn={20} fill={SHUTTER_COLORS.triangle} />
              </g>
              {(["sides", "corners", "name"] as const).map((rule, i) => (
                <g key={rule} transform={`translate(-94 ${i * 27 - 27})`} opacity={show(since("recap", [0.9, 2.3, 4][i]!, 0.3))}>
                  <circle r="10" fill="#34D399" />
                  <text y="5" textAnchor="middle" fontSize="14" fontWeight="800" fill="#0B1026">
                    {i + 1}
                  </text>
                  <text x="20" y="5.5" fontSize="16" fontWeight="800" fill="#F8FAFC">
                    {text(`rules.${rule}`)}
                  </text>
                </g>
              ))}
            </g>
          ) : null}
          {board === "real" ? <RealShapes tile={text("real.tile")} door={text("real.door")} plate={text("real.plate")} /> : null}
        </ShapeBoard>
      ) : null}

      <Confetti e={calm ? 0 : at("fitted") - 0.05} x={wallX} y={WALL.y} />
      <Confetti e={calm ? 0 : at("aloneSolved") - 0.05} x={wallX} y={WALL.y} />

      {turn && controls
        ? createPortal(
            turn === "guess" ? (
              <div className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
                <TapHere />
                <div className="grid grid-cols-3 gap-2">
                  {guesses.map((name) => {
                    const off = tries.wrong.includes(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-disabled={off}
                        onClick={() => answerGuess(name)}
                        className={`${BUTTON} ${off ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4" : PLAIN}`}
                      >
                        {text(`names.${name}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : turn === "turn" ? (
              <div className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
                <TapHere buttons />
                <div className="grid grid-cols-3 gap-2">
                  {own.closed ? (
                    <button type="button" onClick={nextWindow} className={`${BUTTON} col-span-3 bg-[#34D399] text-[#0B1026] hover:bg-[#6EE7B7]`}>
                      {text("next")}
                    </button>
                  ) : (
                    <>
                      <button type="button" aria-label={text("turnLeft")} onClick={() => turnBy(-TURN_STEP)} className={`${BUTTON} ${PLAIN}`}>
                        <RotateCcw className="h-7 w-7" aria-hidden="true" />
                      </button>
                      <button type="button" onClick={close} className={`${BUTTON} bg-[#34D399] text-[#0B1026] hover:bg-[#6EE7B7]`}>
                        {text("close")}
                      </button>
                      <button type="button" aria-label={text("turnRight")} onClick={() => turnBy(TURN_STEP)} className={`${BUTTON} ${PLAIN}`}>
                        <RotateCw className="h-7 w-7" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex max-w-xl justify-center px-3 pb-3 short:pb-2">
                <button type="button" onClick={check} className={`${BUTTON} w-full max-w-xs bg-[#34D399] text-[#0B1026] hover:bg-[#6EE7B7]`}>
                  {text("check")}
                </button>
              </div>
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = SHUTTER_SETS.map((windows, i): LessonMovie => {
  const version = { windows, cues: buildCues(windows, i > 0) };
  // The start picture shows the open windows, before any shape is named.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "windows", at: 2 } };
});

export const STATION_SHUTTERS_MOVIE: LessonMovie = { ...firstPlay!, replays };
