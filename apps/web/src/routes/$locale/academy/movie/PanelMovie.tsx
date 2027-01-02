import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import type { AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, HintHand, Tag } from "./props";
import {
  AnswerBubbles, cameraAt, GROUND, IdeaBulb, localPoint, AliActor, PALETTES, PuzzledMarks, sceneClock, SpaceStage,
  type CameraShot, type QuizState,
} from "./stage";
import { backOut, clamp01, easeInOut, lerp, type MovieCue } from "./timeline";

type Size = { length: number; width: number };

const SMALL: Size = { length: 4, width: 3 };
const NEEDED = 24;
const MAX: Size = { length: 8, width: 6 };
const ROW_FROM = 4;
const ROW_STEP = 1.3;
const EDGE_FROM = 3.6;
const EDGE_STEP = 1.15;
const ANSWER_FROM = 1.4;
const ANSWER_STEP = 0.9;

const CUES: MovieCue[] = [
  { id: "hello", say: { en: "Hi, it's Ali! Welcome to planet Aquaris!", id: "Assalamualaikum, ini Ali! Selamat datang di planet Akuaris!" }, sfx: [{ at: 0.2, kind: "whoosh" }] },
  { id: "dark", say: { en: "Oh no, my house went dark! It needs electricity.", id: "Aduh, rumahku jadi gelap! Lampunya butuh listrik." }, sfx: [{ at: 0.3, kind: "oops" }] },
  { id: "idea", say: { en: "I have an idea! Let's build a solar panel.", id: "Aku punya ide! Kita pasang panel surya." }, sfx: [{ at: 0.2, kind: "idea" }, { at: 1.6, kind: "whoosh" }] },
  {
    id: "area",
    say: { en: "Area is how many squares are inside. Let's count them!", id: "Luas itu banyaknya kotak di dalam panel. Ayo hitung!" },
    min: ROW_FROM + 3 * ROW_STEP + 2,
    words: [
      { at: 0.05, say: { en: "Area is how many squares are inside.", id: "Luas itu banyaknya kotak di dalam panel." } },
      { at: ROW_FROM, say: { en: "Four", id: "Empat" } },
      { at: ROW_FROM + ROW_STEP, say: { en: "Eight", id: "Delapan" } },
      { at: ROW_FROM + 2 * ROW_STEP, say: { en: "Twelve squares!", id: "Dua belas kotak!" } },
    ],
    sfx: [0, 1, 2].map((i) => ({ at: ROW_FROM + i * ROW_STEP, kind: "pop" as const, step: i * 3 })),
  },
  {
    id: "edge",
    say: { en: "Perimeter is the walk around the edge. Follow the light!", id: "Keliling itu panjang jalan di tepinya. Ikuti cahayanya!" },
    min: EDGE_FROM + 4 * EDGE_STEP + 2.2,
    words: [
      { at: 0.05, say: { en: "Perimeter is the walk around the edge.", id: "Keliling itu panjang jalan di tepinya." } },
      { at: EDGE_FROM + EDGE_STEP, say: { en: "Four", id: "Empat" } },
      { at: EDGE_FROM + 2 * EDGE_STEP, say: { en: "Seven", id: "Tujuh" } },
      { at: EDGE_FROM + 3 * EDGE_STEP, say: { en: "Eleven", id: "Sebelas" } },
      { at: EDGE_FROM + 4 * EDGE_STEP, say: { en: "Fourteen centimetres!", id: "Empat belas sentimeter!" } },
    ],
    sfx: [1, 2, 3, 4].map((i) => ({ at: EDGE_FROM + i * EDGE_STEP, kind: "pop" as const, step: i * 2 })),
  },
  { id: "size", turn: true, say: { en: "Your turn! My house needs twenty-four squares. Drag the corner!", id: "Giliranmu! Rumahku butuh dua puluh empat kotak. Tarik sudut panelnya!" } },
  { id: "lit", say: { en: "Exactly twenty-four squares! My house is bright again!", id: "Pas, dua puluh empat kotak! Rumahku terang lagi!" }, min: 4.6, sfx: [{ at: 0.05, kind: "tada" }, { at: 1.8, kind: "zip" }] },
  { id: "quiz", turn: true, say: { en: "Now let's put lights around the edge. What is the perimeter?", id: "Sekarang kita pasang lampu di tepinya. Berapa kelilingnya?" }, sfx: [{ at: 0.3, kind: "pop" }] },
  {
    id: "answer",
    say: { en: "Yes! Add all four sides until you are back at the start.", id: "Betul! Tambahkan keempat sisinya sampai kembali ke awal." },
    min: ANSWER_FROM + 4 * ANSWER_STEP + 1.8,
    sfx: [{ at: 0.05, kind: "tada" }, ...[1, 2, 3, 4].map((i) => ({ at: ANSWER_FROM + i * ANSWER_STEP, kind: "pop" as const, step: i * 2 }))],
  },
  { id: "other", turn: true, say: { en: "Last one! Make a different shape that still has twenty-four squares.", id: "Tantangan terakhir! Buat bentuk lain yang tetap punya dua puluh empat kotak." } },
  { id: "compare", say: { en: "Look! The area is the same, but the perimeter is different!", id: "Lihat! Luasnya sama, tapi kelilingnya berbeda!" }, min: 6.5, sfx: [{ at: 0.05, kind: "tada" }, { at: 2.4, kind: "pop" }, { at: 3.6, kind: "pop", step: 5 }] },
  { id: "bye", say: { en: "Remember: area is inside, perimeter is around the edge. Bye!", id: "Ingat ya, luas itu isi di dalam, keliling itu jalan di tepi. Dadah!" }, min: 5.5 },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.35, 145, 230],
  dark: [1.05, 195, 235],
  idea: [1, 200, 220],
  area: [1.1, 205, 195],
  size: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  dark: { left: 150, right: 60, mood: "puzzled", look: { x: 1, y: 0.8 } },
  idea: { right: 155, mood: "wow", look: { x: 0.7, y: -0.5 } },
  area: { right: 95, look: { x: 1, y: -0.4 } },
  edge: { right: 110, look: { x: 1, y: -0.6 } },
  size: { right: 75, look: { x: 1, y: -0.2 } },
  lit: { left: 150, right: 150, look: { x: 0.8, y: 0.8 } },
  quiz: { left: 140, look: { x: 1, y: -0.3 } },
  answer: { left: 145, right: 145, look: { x: 1, y: -0.5 } },
  other: { right: 75, look: { x: 1, y: -0.2 } },
  compare: { left: 60, right: 100, mood: "wow", look: { x: 1, y: -0.6 } },
};

const CELL = 27;
const PANEL_X = 166;
const PANEL_Y = 62;
const areaOf = ({ length, width }: Size) => length * width;
const perimeterOf = ({ length, width }: Size) => 2 * (length + width);

/** Point after walking `distance` squares clockwise from the top left corner. */
function walkEdge({ length, width }: Size, distance: number, cell: number) {
  const d = Math.min(distance, 2 * (length + width));
  if (d <= length) return { x: d * cell, y: 0 };
  if (d <= length + width) return { x: length * cell, y: (d - length) * cell };
  if (d <= 2 * length + width) return { x: (2 * length + width - d) * cell, y: width * cell };
  return { x: 0, y: (2 * (length + width) - d) * cell };
}

/** Solar panel with its top left corner at (0, 0). `walked` is how far the light strip goes. */
function SolarPanel({
  size,
  cell = CELL,
  lit = 0,
  numbers = false,
  walked = 0,
  wall,
}: {
  size: Size;
  cell?: number;
  /** How many squares glow, counted row by row. */
  lit?: number;
  numbers?: boolean;
  walked?: number;
  wall: number;
}) {
  const { length, width } = size;
  const runner = walkEdge(size, walked, cell);
  const w = length * cell;
  const h = width * cell;
  return (
    <g>
      <rect x="-5" y="-5" width={w + 10} height={h + 10} rx="6" fill="#E2E8F0" />
      {Array.from({ length: length * width }, (_, i) => {
        const x = (i % length) * cell;
        const y = Math.floor(i / length) * cell;
        const on = i < lit;
        return (
          <g key={i}>
            <rect x={x + 1} y={y + 1} width={cell - 2} height={cell - 2} rx="3" fill={on ? "#FBBF24" : "#1D4ED8"} />
            {on ? null : <path d={`M${x + 3} ${y + cell - 5} L${x + cell - 5} ${y + 3}`} stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="3" />}
            {on && numbers ? (
              <text x={x + cell / 2} y={y + cell / 2 + 0.5} textAnchor="middle" dominantBaseline="central" fontSize={cell * 0.5} fontWeight="800" fill="#0B1026">
                {i + 1}
              </text>
            ) : null}
          </g>
        );
      })}
      {walked > 0 ? (
        <g>
          <path
            d={`M0 0 H${w} V${h} H0 Z`}
            fill="none"
            stroke="#F472B6"
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={`${walked * cell} 9999`}
          />
          {walked < 2 * (length + width) ? (
            <g>
              <circle cx={runner.x} cy={runner.y} r={15 + Math.sin(wall * 14) * 3} fill="#FDE68A" opacity="0.5" />
              <circle cx={runner.x} cy={runner.y} r="8" fill="#FFFFFF" />
            </g>
          ) : null}
        </g>
      ) : null}
    </g>
  );
}

function House({ power, wall }: { power: number; wall: number }) {
  const glass = power > 0.5 ? "#FDE047" : "#1E293B";
  return (
    <g>
      <ellipse cx="0" cy="2" rx="74" ry="11" fill="#0B1026" opacity="0.4" />
      {power > 0 ? <ellipse cx="0" cy="-34" rx={104 + Math.sin(wall * 3) * 4} ry="74" fill="#FDE68A" opacity={0.28 * power} /> : null}
      <path d="M-60 0 V-26 A60 52 0 0 1 60 -26 V0 Z" fill="#F1F5F9" />
      <path d="M-60 -26 A60 52 0 0 1 60 -26 Z" fill="#F97316" />
      <path d="M-13 0 V-27 A13 13 0 0 1 13 -27 V0 Z" fill={power > 0.5 ? "#FEF9C3" : "#334155"} />
      <circle cx="-37" cy="-17" r="11" fill={glass} stroke="#CBD5E1" strokeWidth="4" />
      <circle cx="37" cy="-17" r="11" fill={glass} stroke="#CBD5E1" strokeWidth="4" />
      <rect x="-4" y="-92" width="8" height="16" fill="#CBD5E1" />
      <circle cx="0" cy="-94" r="7" fill={power > 0.5 ? "#FDE047" : "#475569"} />
    </g>
  );
}

const STEP_BUTTON =
  "inline-flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[#6366F1] text-white hover:bg-[#818CF8] focus-visible:outline-3 focus-visible:outline-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-40";

/** Buttons for learners who cannot drag the corner. */
function SizeButtons({ size, onResize, onCheck }: { size: Size; onResize: (length: number, width: number) => void; onCheck: () => void }) {
  const { t } = useTranslation("academy");
  const { length, width } = size;
  const sides = [
    { side: "length", value: length, max: MAX.length, less: "shorter", more: "longer", set: (n: number) => onResize(n, width) },
    { side: "width", value: width, max: MAX.width, less: "narrower", more: "wider", set: (n: number) => onResize(length, n) },
  ];
  return (
    <div className="flex flex-wrap items-end justify-center gap-2.5 px-3 pb-3 sm:gap-6">
      {sides.map(({ side, value, max, less, more, set }) => (
        <div key={side} className="grid grid-cols-2 gap-1.5">
          <span className="col-span-2 text-center text-sm font-extrabold">{t(`movie.panel.${side}`)}</span>
          <button type="button" className={STEP_BUTTON} aria-label={t(`movie.panel.${less}`)} disabled={value <= 1} onClick={() => set(value - 1)}>
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" className={STEP_BUTTON} aria-label={t(`movie.panel.${more}`)} disabled={value >= max} onClick={() => set(value + 1)}>
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={onCheck}
        className="min-h-12 cursor-pointer rounded-xl bg-[#FBBF24] px-3 font-extrabold sm:px-6 text-[#111827] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]"
      >
        {t("movie.panel.check")}
      </button>
    </div>
  );
}

type Draft = { run?: number; size: Size; touched: boolean; misses: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [firstDraft, setFirst] = useState<Draft>({ size: SMALL, touched: false, misses: 0 });
  const [secondDraft, setSecond] = useState<Draft>({ size: SMALL, touched: false, misses: 0 });
  const [dragging, setDragging] = useState(false);
  const [quizState, setQuiz] = useState<QuizState>({ wrong: [], at: -9 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  // --- Panel sizes ----------------------------------------------------------
  const firstFresh = firstDraft.run === runs.size;
  const first = firstFresh && areaOf(firstDraft.size) === NEEDED ? firstDraft.size : { length: 6, width: 4 };
  const secondFresh = secondDraft.run === runs.other;
  const second =
    secondFresh && areaOf(secondDraft.size) === NEEDED && perimeterOf(secondDraft.size) !== perimeterOf(first)
      ? secondDraft.size
      : first.length === 8 ? { length: 6, width: 4 } : { length: 8, width: 3 };
  const resizing = turn === "size" || turn === "other";
  const draft: Draft =
    turn === "other"
      ? secondFresh ? secondDraft : { size: first, touched: false, misses: 0 }
      : firstFresh ? firstDraft : { size: SMALL, touched: false, misses: 0 };
  const size = resizing ? draft.size : at("compare") >= 0 ? second : at("lit") >= 0 ? first : SMALL;
  const perimeter = perimeterOf(size);

  const save = (next: Draft) => {
    if (turn === "other") setSecond({ ...next, run: runs.other });
    else setFirst({ ...next, run: runs.size });
  };
  const resize = (length: number, width: number) => {
    const next = { length: Math.min(MAX.length, Math.max(1, length)), width: Math.min(MAX.width, Math.max(1, width)) };
    if (next.length !== draft.size.length || next.width !== draft.size.width) sfx("pop", areaOf(next) / 3);
    save({ ...draft, size: next, touched: true });
  };
  const check = () => {
    const area = areaOf(draft.size);
    const { length, width } = draft.size;
    const same = turn === "other" && area === NEEDED && perimeterOf(draft.size) === perimeterOf(first);
    if (area === NEEDED && !same) {
      solve();
      return;
    }
    const misses = draft.misses + 1;
    save({ ...draft, touched: true, misses });
    sfx("oops");
    if (same) react(t(length === first.length ? "movie.panel.samePanel" : "movie.panel.turnedPanel"));
    else if (misses >= 3) react(t("movie.panel.hint", { width: turn === "other" ? second.width : 4, area: NEEDED }));
    else react(t(area < NEEDED ? "movie.panel.tooSmall" : "movie.panel.tooBig", { length, width, area, target: NEEDED }));
  };

  const px = X(PANEL_X);
  const toPointer = (event: PointerEvent<SVGGraphicsElement>) => {
    const p = localPoint(event);
    if (p) resize(Math.round((p.x - px) / CELL), Math.round((p.y - PANEL_Y) / CELL));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const { length, width } = draft.size;
    if (event.key === "Enter" || event.key === " ") check();
    else if (event.key === "ArrowRight") resize(length + 1, width);
    else if (event.key === "ArrowLeft") resize(length - 1, width);
    else if (event.key === "ArrowDown") resize(length, width + 1);
    else if (event.key === "ArrowUp") resize(length, width - 1);
    else return;
    event.preventDefault();
  };

  const wrong = quizState.run === runs.quiz ? quizState.wrong : [];
  const answer = (value: number) => {
    if (turn !== "quiz" || wrong.includes(value)) return;
    if (value === perimeterOf(first)) {
      solve();
      return;
    }
    setQuiz({ run: runs.quiz, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(value === NEEDED ? "movie.panel.thatIsArea" : "movie.panel.onlyTwoSides"));
  };

  // --- What the panel shows ---------------------------------------------------
  const rows = [0, 1, 2].map((i) => since("area", ROW_FROM - 0.3 + i * ROW_STEP, 0.6));
  const lit =
    now === "area" ? rows.reduce((sum, k) => sum + Math.ceil(k * SMALL.length), 0)
    : now === "lit" ? Math.ceil(since("lit", 0.2, 1.6) * NEEDED)
    : 0;
  const walkSides = (id: string, from: number, step: number) => {
    const sides = [size.length, size.width, size.length, size.width];
    return sides.reduce((sum, side, i) => sum + side * easeInOut(since(id, from + i * step, step)), 0);
  };
  const walked = now === "edge" ? walkSides("edge", EDGE_FROM, EDGE_STEP) : now === "answer" ? walkSides("answer", ANSWER_FROM, ANSWER_STEP) : at("answer") >= 0 && now !== "other" ? perimeter : 0;
  const corners = [size.length, size.length + size.width, 2 * size.length + size.width, perimeter];
  const showCorners = now === "edge" || now === "answer";
  const comparing = at("compare") >= 0;
  const shrink = easeInOut(since("compare", 0, 0.9));
  const right = px + size.length * CELL;
  const bottom = PANEL_Y + size.width * CELL;
  const power = at("dark") < 0.5 ? 1 : at("lit") >= 0 ? clamp01(since("lit", 1.8, 0.3)) : at("dark") < 1.6 && Math.sin(wall * 40) > 0 ? 1 : 0;
  const houseX = X(322);
  const appear = backOut(since("idea", 1.5, 0.5));
  const jump = hop("lit", 5) + hop("answer", 3) + hop("compare", 3);
  const sideLabels = at("size") >= 0 && !comparing;

  const mini = (panel: Size, x: number, delay: number, color: string) => {
    const cell = 16;
    const w = panel.length * cell;
    return (
      <g transform={`translate(${x} 96)`} opacity={shrink}>
        <g transform={`translate(${-w / 2} ${-((panel.width * cell) / 2)})`}>
          <SolarPanel size={panel} cell={cell} lit={NEEDED} walked={perimeterOf(panel)} wall={wall} />
        </g>
        <Tag x={0} y={72} text={t("movie.panel.area", { value: NEEDED })} color="#FBBF24" scale={0.74 * backOut(since("compare", 1.4, 0.4))} />
        <Tag x={0} y={100} text={t("movie.panel.perimeter", { value: perimeterOf(panel) })} color={color} scale={0.74 * backOut(since("compare", delay, 0.4))} />
      </g>
    );
  };

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.aquaris} X={X} planet={{ x: 34, y: 84, scale: 0.55 }}>
      {/* Panel on its stand, with a cable to the house */}
      {at("idea") > 1.4 && !comparing ? (
        <g>
          <path
            d={`M${px + 54} ${GROUND + 12} C${px + 60} 330 ${houseX - 60} 330 ${houseX - 30} 408`}
            fill="none"
            stroke={power > 0.5 && at("lit") >= 0 ? "#FDE047" : "#0B1026"}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={at("lit") >= 0 ? "12 8" : undefined}
            strokeDashoffset={-wall * 40}
            opacity={appear}
          />
          <rect x={px + 48} y={bottom} width="12" height={Math.max(0, GROUND + 12 - bottom)} fill="#94A3B8" opacity={clamp01(appear)} />
          <g transform={`translate(${px + (1 - appear) * 54} ${PANEL_Y + (1 - appear) * 40}) scale(${appear})`}>
            <SolarPanel size={size} lit={lit} numbers={now === "area" || now === "lit"} walked={walked} wall={wall} />
          </g>
        </g>
      ) : null}
      {sideLabels ? (
        <>
          <BigText x={px + (size.length * CELL) / 2} y={PANEL_Y - 21} size={23} color="#FDE047">{`${size.length} cm`}</BigText>
          <BigText x={px - 29} y={PANEL_Y + (size.width * CELL) / 2} size={23} color="#7DD3FC">{`${size.width} cm`}</BigText>
        </>
      ) : null}
      {showCorners
        ? corners.map((distance, i) => {
            const p = walkEdge(size, distance, CELL);
            const from = now === "edge" ? EDGE_FROM + (i + 1) * EDGE_STEP : ANSWER_FROM + (i + 1) * ANSWER_STEP;
            const s = backOut(since(now, from - 0.05, 0.3));
            const [dx, dy] = [[18, -20], [22, 18], [-20, 20], [-20, -18]][i]!;
            return s > 0 ? <BigText key={i} x={px + p.x + dx!} y={PANEL_Y + p.y + dy!} size={(i === 3 ? 36 : 25) * s} color={i === 3 ? "#FBBF24" : "#FFFFFF"}>{distance}</BigText> : null;
          })
        : null}
      {now === "area" ? <Tag x={px + 54} y={bottom + 28} text={t("movie.panel.areaSum", { length: 4, width: 3, value: 12 })} color="#FBBF24" scale={backOut(since("area", ROW_FROM + 3 * ROW_STEP - 0.2, 0.4))} /> : null}
      {now === "edge" ? <Tag x={px + 74} y={bottom + 58} text="4 + 3 + 4 + 3 = 14 cm" color="#F9A8D4" scale={backOut(since("edge", EDGE_FROM + 4 * EDGE_STEP + 0.4, 0.4))} /> : null}
      {now === "answer" ? (
        <Tag x={X(168)} y={340} text={`${size.length} + ${size.width} + ${size.length} + ${size.width} = ${perimeter} cm`} color="#F9A8D4" scale={1.1 * backOut(since("answer", ANSWER_FROM + 4 * ANSWER_STEP + 0.2, 0.4))} />
      ) : null}
      {comparing ? (
        <>
          {mini(first, X(196), 2.4, "#7DD3FC")}
          {mini(second, X(329), 3.6, "#F9A8D4")}
        </>
      ) : null}

      <g transform={`translate(${houseX} 420)`}>
        <House power={power} wall={wall} />
      </g>

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
        {now === "dark" ? <PuzzledMarks e={at("dark")} wall={wall} /> : null}
        {now === "idea" ? <IdeaBulb e={at("idea")} wall={wall} /> : null}
      </AliActor>

      {resizing && controls ? createPortal(<SizeButtons size={size} onResize={resize} onCheck={check} />, controls) : null}
      {resizing ? (
        <>
          <Tag x={X(120)} y={348} text={t("movie.panel.goal", { target: NEEDED })} color="#FBBF24" scale={1.25 * backOut(since(turn!, 0.3, 0.4))} />
          <circle cx={right} cy={bottom} r={dragging ? 18 : 15 + (calm ? 0 : Math.sin(wall * 5) * 2)} fill="#F97316" stroke="#FFFFFF" strokeWidth="4" />
          <circle
            cx={right}
            cy={bottom}
            r="34"
            fill="transparent"
            tabIndex={0}
            role="slider"
            aria-label={t("movie.panel.corner")}
            aria-valuemin={1}
            aria-valuemax={areaOf(MAX)}
            aria-valuenow={areaOf(size)}
            aria-valuetext={`${size.length} cm × ${size.width} cm`}
            data-testid="panel-corner"
            className="cursor-nwse-resize [outline:none] focus-visible:[outline:3px_solid_#FBBF24]"
            onKeyDown={onKeyDown}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragging(true);
            }}
            onPointerMove={(event) => {
              if (dragging) toPointer(event);
            }}
            onPointerUp={() => {
              if (!dragging) return;
              setDragging(false);
              if (draft.touched) check();
            }}
            onPointerCancel={() => setDragging(false)}
          />
          {!draft.touched && at(turn!) > 1.2 ? (
            <HintHand
              x={right + 44 * easeInOut(clamp01((wall % 2.2) / 1.5)) * (turn === "other" && size.length === 8 ? -1 : 1)}
              y={lerp(bottom, bottom + 34, easeInOut(clamp01((wall % 2.2) / 1.5)))}
              press={1}
            />
          ) : null}
        </>
      ) : null}

      {turn === "quiz" ? (
        <AnswerBubbles options={[NEEDED, perimeterOf(first), first.length + first.width]} xs={[48, 134, 220].map(X)} y={372} r={38} e={at("quiz")} wall={wall} calm={calm} wrong={wrong} wrongAt={quizState.at} onAnswer={answer} />
      ) : null}
      <Confetti e={calm ? 0 : at("lit") - 1.8} x={houseX} y={350} />
      <Confetti e={calm ? 0 : at("answer") - ANSWER_FROM - 4 * ANSWER_STEP} x={px + 80} y={140} />
      <Confetti e={calm ? 0 : at("compare") - 0.05} x={X(245)} y={120} />
    </SpaceStage>
  );
}

export const PANEL_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "area", at: ROW_FROM + 1.6 } };
