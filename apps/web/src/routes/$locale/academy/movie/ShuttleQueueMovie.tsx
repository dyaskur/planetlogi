import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Undo2 } from "lucide-react";
import type { AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { listed, Word, word } from "./numberWords";
import { Confetti, Tag } from "./props";
import {
  BusIcon,
  Dot,
  DrawBoard,
  QUEUE_Y,
  QueueDrawing,
  QueueSum,
  RealQueues,
  RocketIcon,
  Shelter,
  ShuttleBus,
  Traveller,
  type Mark,
} from "./queueArt";
import { AliActor, cameraAt, PALETTES, PuzzledMarks, Rocket, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { easeInOut, lerp, type MovieCue } from "./timeline";

type Queue = { front: number; behind: number };
type Numbers = { first: Queue; guesses: readonly [number, number, number]; second: Queue; choices: readonly [number, number, number, number] };

export const inQueue = ({ front, behind }: Queue) => front + 1 + behind;

/** The choices always have the answer that leaves out the one in between, which is the mistake of this lesson. */
export const QUEUE_NUMBERS: readonly Numbers[] = [
  { first: { front: 4, behind: 2 }, guesses: [6, 7, 8], second: { front: 3, behind: 5 }, choices: [7, 8, 9, 10] },
  { first: { front: 2, behind: 3 }, guesses: [4, 5, 6], second: { front: 5, behind: 4 }, choices: [9, 10, 11, 12] },
  { first: { front: 3, behind: 5 }, guesses: [8, 9, 10], second: { front: 5, behind: 2 }, choices: [5, 6, 7, 8] },
];

const MAX_SIDE = 6;
const countOf = (marks: readonly Mark[], mark: Mark) => marks.filter((own) => own === mark).length;

/** What is wrong with a drawing of a queue, or null when everyone is there. */
export function drawingHint(marks: readonly Mark[], { front, behind }: Queue) {
  const drawn = { front: countOf(marks, "front"), behind: countOf(marks, "behind") };
  if (marks.length === 0) return "empty";
  if (front !== behind && drawn.front === behind && drawn.behind === front) return "swapped";
  if (drawn.front !== front) return "front";
  if (drawn.behind !== behind) return "behind";
  return marks.includes("me") ? null : "leftOut";
}

/** Names the mistake behind a wrong total. */
export function totalHint(value: number, queue: Queue) {
  if (value === inQueue(queue) - 1) return "leftOut";
  return value < inQueue(queue) ? "tooFew" : "tooMany";
}

const buildCues = ({ first, second }: Numbers, again: boolean): MovieCue[] => {
  const total = inQueue(first);
  const both = first.front + first.behind;
  return [
    {
      id: "hello",
      say: again
        ? { en: "Hi again, it's Ali! I'm back in the queue for the shuttle bus.", id: "Assalamualaikum, ini Ali lagi! Aku mengantre bus ulang-alik lagi." }
        : { en: "Hi, it's Ali! I'm in the queue, waiting patiently for the shuttle bus to the launch pad.", id: "Assalamualaikum, ini Ali! Aku mengantre dengan sabar, menunggu giliran naik bus ulang-alik ke landasan roket." },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "need",
      say: {
        en: "The driver needs one seat for each person. But the shelters hide everyone except me!",
        id: "Sopir harus menyiapkan satu kursi untuk setiap orang. Tapi semua tertutup halte, kecuali aku!",
      },
      min: 4.5,
    },
    {
      id: "front",
      say: {
        en: `The sign says ${word("en", first.front)} people are in front of me. In front means closer to the bus.`,
        id: `Di papan tertulis ada ${word("id", first.front)} orang di depanku. Di depan artinya lebih dekat ke bus.`,
      },
      min: 4.8,
      sfx: [{ at: 0.4, kind: "pop", step: 2 }],
    },
    {
      id: "behind",
      say: {
        en: `And ${word("en", first.behind)} people are behind me, further away from the bus.`,
        id: `Lalu ada ${word("id", first.behind)} orang di belakangku, lebih jauh dari bus.`,
      },
      min: 3.6,
      sfx: [{ at: 0.4, kind: "pop", step: 0 }],
    },
    {
      id: "guess",
      turn: true,
      say: {
        en: "So how many people are in the whole queue? Take a guess!",
        id: "Jadi, berapa jumlah semua orang di antrean ini? Coba tebak!",
      },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "guessed",
      say: {
        en: "I think so too! Let's make sure with a drawing. We draw one dot for each person.",
        id: "Menurutku juga begitu! Ayo kita pastikan dengan gambar. Satu titik untuk setiap orang.",
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "draw",
      turn: true,
      say: {
        en: "Draw everyone in the queue. The bus is on the right. Then press Check!",
        id: "Gambar semua orang di antrean. Busnya ada di kanan. Lalu tekan Periksa!",
      },
    },
    {
      id: "count",
      say: {
        en: `Everyone is there! Now count all the dots. ${listed("en", total)}!`,
        id: `Semua sudah digambar! Sekarang hitung semua titiknya. ${listed("id", total)}!`,
      },
      min: 2.6 + total * 0.62,
      sfx: Array.from({ length: total }, (_, i) => ({ at: 2.4 + i * 0.6, kind: "pop" as const, step: i })),
    },
    {
      id: "reveal",
      say: {
        en: `The shelters open, and it matches! ${Word("en", total)} people need ${word("en", total)} seats.`,
        id: `Haltenya dibuka, dan ternyata cocok! ${Word("id", total)} orang butuh ${word("id", total)} kursi.`,
      },
      min: 4.6,
      sfx: [
        { at: 0.2, kind: "zip" },
        { at: 1, kind: "tada" },
      ],
    },
    {
      id: "why",
      say: {
        en: `${Word("en", first.front)} and ${word("en", first.behind)} make only ${word("en", both)}. But I'm in the queue too! One more makes ${word("en", total)}.`,
        id: `${Word("id", first.front)} ditambah ${word("id", first.behind)} baru ${word("id", both)}. Tapi aku juga ikut mengantre! Ditambah satu jadi ${word("id", total)}.`,
      },
      min: 5.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "rina",
      say: {
        en: "We made it to the launch pad! Now Rina is in the queue for the rocket.",
        id: "Kita sudah sampai di landasan! Sekarang giliran Rina mengantre untuk naik roket.",
      },
      min: 4,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: {
        en: `${Word("en", second.front)} people are in front of Rina, and ${word("en", second.behind)} are behind Rina. How many people are in the queue? You can draw first!`,
        id: `Ada ${word("id", second.front)} orang di depan Rina dan ${word("id", second.behind)} orang di belakang Rina. Berapa orang yang mengantre? Kamu boleh menggambar dulu!`,
      },
    },
    {
      id: "aloneSolved",
      say: {
        en: `Yes, ${word("en", inQueue(second))} people! ${Word("en", second.front)} in front, ${word("en", second.behind)} behind, and Rina in between.`,
        id: `Benar, ${word("id", inQueue(second))} orang! ${Word("id", second.front)} di depan, ${word("id", second.behind)} di belakang, dan Rina di antaranya.`,
      },
      min: 5,
      sfx: [
        { at: 0.1, kind: "tada" },
        { at: 0.7, kind: "zip" },
      ],
    },
    {
      id: "recap",
      say: {
        en: "Draw the people in front, the people behind, and the one in between. Then count every dot!",
        id: "Gambar orang yang di depan, orang yang di belakang, dan satu orang di antaranya. Lalu hitung semua titiknya!",
      },
      min: 5.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "This works for every queue: at the canteen, at the slide, or at the ticket window.",
        id: "Cara ini bisa dipakai di antrean mana saja: di kantin, di perosotan, atau di loket tiket.",
      },
      min: 5.4,
      sfx: [
        { at: 1.8, kind: "pop", step: 1 },
        { at: 2.9, kind: "pop", step: 3 },
        { at: 4, kind: "pop", step: 5 },
      ],
    },
    {
      id: "bye",
      say: {
        en: "Thanks for helping the driver! Now draw some queues on your own. Bye!",
        id: "Terima kasih sudah membantu sopir bus! Sekarang coba gambar antrean sendiri, ya. Dadah!",
      },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const TO_BUS = { x: 1, y: 0 };
const UP = { x: 0.4, y: -1 };
const POSES: Record<string, AliPose> = {
  need: { left: 75, right: 75, mood: "puzzled" },
  front: { right: 95, look: TO_BUS },
  behind: { left: 95, look: { x: -1, y: 0 } },
  guess: { left: 135, mood: "puzzled", look: UP },
  guessed: { right: 150, look: UP },
  draw: { right: 120, look: UP },
  count: { right: 150, look: UP },
  reveal: { left: 150, right: 150, mood: "wow", look: TO_BUS },
  why: { right: 150, look: UP },
  rina: { right: 120, look: TO_BUS },
  alone: { left: 135, mood: "puzzled", look: UP },
  aloneSolved: { left: 150, right: 150, mood: "wow", look: UP },
  recap: { right: 140, look: UP },
  real: { right: 140, look: UP },
};

const ALI_SCALE = 0.62;
/** Place of Ali, and later Rina, in the queue. The shelters are on both sides. */
const MIDDLE = 168;
const BEHIND = { from: 8, to: 132 };
const FRONT = { from: 204, to: 314 };
const GOAL_X = 322;
/** Ali watches from here while Rina waits. */
const WATCH = { x: 44, y: 424 };

type Tries = { run?: number; wrong: number[] };
type Drawing = { run?: number; marks: Mark[] };
const NO_TRIES: Tries = { wrong: [] };
const NO_DRAWING: Drawing = { marks: [] };

const BUTTON = `inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-2xl px-1.5 text-sm font-extrabold leading-tight sm:text-base ${FOCUS}`;
const PLAIN = "bg-[#FDE68A] text-[#111827] hover:bg-white";
const TRIED = "border-2 border-slate-500 bg-slate-800 text-slate-300";

function MarkButton({ mark, label, off, onPress, children }: { mark: Mark; label: string; off: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} aria-disabled={off} onClick={onPress} className={`${BUTTON} ${off ? TRIED : PLAIN}`}>
      <svg viewBox="-15 -15 30 30" className="h-6 w-6 shrink-0" aria-hidden="true">
        <Dot mark={mark} />
      </svg>
      <span>{children}</span>
    </button>
  );
}

function TotalButtons({ options, wrong, onAnswer }: { options: readonly number[]; wrong: number[]; onAnswer: (value: number) => void }) {
  return (
    <div className={`grid gap-2 ${options.length === 3 ? "grid-cols-3" : "grid-cols-4"}`}>
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onAnswer(value)}
            className={`min-h-12 min-w-12 rounded-2xl text-2xl font-extrabold ${FOCUS} ${off ? `${TRIED} line-through decoration-4` : PLAIN}`}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}

function Scene({
  version: { numbers, cues },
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
}: MovieSceneProps & { version: { numbers: Numbers; cues: MovieCue[] } }) {
  const { t } = useTranslation("academy");
  const [guessing, setGuessing] = useState<Tries>(NO_TRIES);
  const [drawing, setDrawing] = useState<Drawing>(NO_DRAWING);
  const [sketching, setSketching] = useState<Drawing>(NO_DRAWING);
  const [totals, setTotals] = useState<Tries>(NO_TRIES);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { first, guesses, second, choices } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? Math.ceil(k) : k);
  const glide = (id: string, delay: number, length: number) => (calm ? (after(id) ? 1 : 0) : easeInOut(since(id, delay, length)));
  const text = (key: string, vars: Record<string, string | number> = {}) => t(`movie.shuttleQueue.${key}`, vars);

  const guess = guessing.run === runs.guess ? guessing : NO_TRIES;
  const own = drawing.run === runs.draw ? drawing : NO_DRAWING;
  const sketch = sketching.run === runs.alone ? sketching : NO_DRAWING;
  const tried = totals.run === runs.alone ? totals : NO_TRIES;

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1.55, MIDDLE, 268],
    need: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  // --- Challenge 1: guess the whole queue ---------------------------------------
  const answerGuess = (value: number) => {
    if (turn !== "guess" || guess.wrong.includes(value)) return;
    if (value === inQueue(first)) {
      solve();
      return;
    }
    sfx("oops");
    setGuessing({ run: runs.guess, wrong: [...guess.wrong, value] });
    react(text(`guess.${totalHint(value, first)}`, { value }));
  };

  // --- Drawing, in challenge 2 and as a help in challenge 3 -----------------------
  const isFull = (marks: readonly Mark[], mark: Mark) => countOf(marks, mark) >= (mark === "me" ? 1 : MAX_SIDE);
  const page = turn === "draw" ? { marks: own.marks, set: (marks: Mark[]) => setDrawing({ run: runs.draw, marks }) } : { marks: sketch.marks, set: (marks: Mark[]) => setSketching({ run: runs.alone, marks }) };
  const add = (mark: Mark) => {
    if ((turn !== "draw" && turn !== "alone") || isFull(page.marks, mark)) return;
    page.set([...page.marks, mark]);
    sfx("pop", page.marks.length);
  };
  const undo = () => {
    if ((turn !== "draw" && turn !== "alone") || page.marks.length === 0) return;
    page.set(page.marks.slice(0, -1));
    sfx("whoosh");
  };
  const check = () => {
    if (turn !== "draw") return;
    const hint = drawingHint(own.marks, first);
    if (!hint) {
      solve();
      return;
    }
    sfx("oops");
    const side = hint === "behind" ? "behind" : "front";
    react(text(`draw.${hint}`, { want: first[side], got: countOf(own.marks, side) }));
  };

  // --- Challenge 3: Rina's queue ---------------------------------------------------
  const answerTotal = (value: number) => {
    if (turn !== "alone" || tried.wrong.includes(value)) return;
    if (value === inQueue(second)) {
      solve();
      return;
    }
    sfx("oops");
    setTotals({ run: runs.alone, wrong: [...tried.wrong, value] });
    react(text(`alone.${totalHint(value, second)}`, { value }));
  };

  // --- What is on screen -------------------------------------------------------------
  const away = view.w * 1.3;
  const swap = glide("rina", 0.1, 1);
  const open1 = glide("reveal", 0.1, 0.7);
  const open2 = glide("aloneSolved", 0.5, 0.7);
  const drawn = after("count") || (after("draw") && turn !== "draw");
  const solvedAlone = after("aloneSolved") || (after("alone") && turn !== "alone");
  const counted = after("count") ? (after("reveal") ? inQueue(first) : Math.max(0, Math.min(inQueue(first), Math.floor((at("count") - 2.4) / 0.6) + 1))) : 0;
  const jump = hop("guessed", 2) + hop("reveal", 3) + hop("aloneSolved", 3) + hop("bye", 2);
  const aliX = lerp(X(MIDDLE), X(WATCH.x), swap);
  const aliY = lerp(QUEUE_Y, WATCH.y, swap);
  /** Who stands between the two shelters. */
  const who = after("rina") ? "Rina" : "Ali";
  const labels = { behind: text("behind"), front: text("front") };
  const board = now === "draw" || now === "count" || now === "reveal" ? "first" : now === "alone" || now === "aloneSolved" ? "second" : (["why", "recap", "real"] as const).find((id) => id === now);

  const scenery = (queue: Queue, open: number, signs: { front: boolean; behind: boolean }, tones: number) => (
    <g>
      <Shelter
        from={X(BEHIND.from)}
        to={X(BEHIND.to)}
        open={open}
        count={queue.behind}
        tones={tones}
        sign={signs.behind ? { number: String(queue.behind), label: labels.behind } : null}
      />
      <Shelter
        from={X(FRONT.from)}
        to={X(FRONT.to)}
        open={open}
        count={queue.front}
        tones={tones + queue.behind}
        sign={signs.front ? { number: String(queue.front), label: labels.front } : null}
      />
    </g>
  );

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 338, y: 58, scale: 0.7 }}>
      {swap < 1 ? (
        <g data-testid="bus-queue" transform={`translate(${-swap * away} 0)`}>
          <g transform={`translate(${X(GOAL_X)} ${QUEUE_Y})`}>
            <ShuttleBus seats={open1 >= 1 ? String(inQueue(first)) : null} />
          </g>
          {scenery(first, open1, { front: at("front") >= 0.4, behind: at("behind") >= 0.4 }, 0)}
        </g>
      ) : null}
      {swap > 0 ? (
        <g data-testid="rocket-queue" transform={`translate(${(1 - swap) * away} 0)`}>
          <g transform={`translate(${X(GOAL_X) + 38} ${QUEUE_Y}) scale(.44)`}>
            <Rocket flame={0} wall={0} screen="" />
          </g>
          {scenery(second, open2, { front: after("alone"), behind: after("alone") }, 3)}
          <g transform={`translate(${X(MIDDLE)} ${QUEUE_Y}) scale(1.16)`}>
            <ellipse cy="2" rx="17" ry="4" fill="#0B1026" opacity="0.35" />
            <Traveller tone={0} antenna />
          </g>
          <Tag x={X(MIDDLE)} y={QUEUE_Y + 18} text="Rina" color="#F9A8D4" scale={0.85} />
        </g>
      ) : null}

      <g transform={`translate(${aliX - ALI_SCALE * X(72)} ${aliY - ALI_SCALE * 282}) scale(${ALI_SCALE})`}>
        <AliActor at={at} wall={calm ? 0 : wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
          {now === "guess" ? <PuzzledMarks e={calm ? 9 : at(now)} wall={calm ? 0 : wall} /> : null}
        </AliActor>
      </g>

      {board ? (
        <DrawBoard opacity={now === "count" || now === "reveal" || now === "aloneSolved" ? 1 : show(since(now, 0, 0.3))}>
          {board === "first" ? (
            <QueueDrawing
              behind={drawn ? first.behind : countOf(own.marks, "behind")}
              me={drawn || own.marks.includes("me")}
              front={drawn ? first.front : countOf(own.marks, "front")}
              labels={{ ...labels, me: "Ali" }}
              counted={counted}
              goal={<BusIcon />}
            />
          ) : null}
          {board === "second" ? (
            <QueueDrawing
              behind={solvedAlone ? second.behind : countOf(sketch.marks, "behind")}
              me={solvedAlone || sketch.marks.includes("me")}
              front={solvedAlone ? second.front : countOf(sketch.marks, "front")}
              labels={{ ...labels, me: "Rina" }}
              counted={solvedAlone ? inQueue(second) : 0}
              goal={<RocketIcon />}
            />
          ) : null}
          {board === "why" ? (
            <QueueSum
              parts={[
                { mark: "front", value: first.front, label: labels.front },
                { mark: "me", value: 1, label: "Ali" },
                { mark: "behind", value: first.behind, label: labels.behind },
              ]}
              total={inQueue(first)}
              k={(step) => show(since("why", [0.2, 3.4, 0.9, 4.6][step]!, 0.3))}
            />
          ) : null}
          {board === "recap" ? (
            <g>
              {(["front", "behind", "me"] as const).map((mark, i) => (
                <g key={mark} transform={`translate(-150 ${i * 34 - 44})`} opacity={show(since("recap", [0.5, 1.7, 2.9][i]!, 0.3))}>
                  <Dot mark={mark} />
                  <text x="26" y="6" fontSize="18" fontWeight="800" fill="#FFFFFF">
                    {text(`rules.${mark}`)}
                  </text>
                </g>
              ))}
              <text x="0" y="58" textAnchor="middle" fontSize="18" fontWeight="800" fill="#FDE047" opacity={show(since("recap", 4.3, 0.3))}>
                {text("rules.count")}
              </text>
            </g>
          ) : null}
          {board === "real" ? <RealQueues labels={[text("real.canteen"), text("real.slide"), text("real.ticket")]} /> : null}
        </DrawBoard>
      ) : null}

      <Confetti e={calm ? 0 : at("reveal") - 0.9} x={X(200)} y={270} />
      <Confetti e={calm ? 0 : at("aloneSolved") - 0.05} x={X(200)} y={270} />

      {turn && controls
        ? createPortal(
            <div className="mx-auto flex max-w-xl flex-col gap-2 px-3 pb-3 short:gap-1.5 short:pb-2">
              <TapHere buttons={turn !== "guess"} />
              {turn === "draw" || turn === "alone" ? (
                <p className="sr-only" role="status">
                  {text(page.marks.includes("me") ? "board.with" : "board.without", { behind: countOf(page.marks, "behind"), name: who, front: countOf(page.marks, "front") })}
                </p>
              ) : null}
              {turn === "guess" ? <TotalButtons options={guesses} wrong={guess.wrong} onAnswer={answerGuess} /> : null}
              {turn === "draw" || turn === "alone" ? (
                <div className={`grid gap-2 ${turn === "draw" ? "grid-cols-3" : "grid-cols-[1fr_1fr_1fr_3.25rem]"}`}>
                  <MarkButton mark="behind" label={text("add.behind")} off={isFull(page.marks, "behind")} onPress={() => add("behind")}>
                    {labels.behind}
                  </MarkButton>
                  <MarkButton mark="me" label={text("add.me", { name: who })} off={isFull(page.marks, "me")} onPress={() => add("me")}>
                    {who}
                  </MarkButton>
                  <MarkButton mark="front" label={text("add.front")} off={isFull(page.marks, "front")} onPress={() => add("front")}>
                    {labels.front}
                  </MarkButton>
                  {turn === "alone" ? (
                    <button type="button" aria-label={text("undo")} aria-disabled={page.marks.length === 0} onClick={undo} className={`${BUTTON} ${page.marks.length === 0 ? TRIED : PLAIN}`}>
                      <Undo2 className="h-6 w-6" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
              {turn === "draw" ? (
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" aria-disabled={page.marks.length === 0} onClick={undo} className={`${BUTTON} ${page.marks.length === 0 ? TRIED : PLAIN}`}>
                    <Undo2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {text("undo")}
                  </button>
                  <button type="button" onClick={check} className={`${BUTTON} col-span-2 bg-[#34D399] text-[#0B1026] hover:bg-[#6EE7B7]`}>
                    {text("check")}
                  </button>
                </div>
              ) : null}
              {turn === "alone" ? <TotalButtons options={choices} wrong={tried.wrong} onAnswer={answerTotal} /> : null}
            </div>,
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = QUEUE_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  // The start picture shows the queue before any sign lights up.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "need", at: 2 } };
});

export const SHUTTLE_QUEUE_MOVIE: LessonMovie = { ...firstPlay!, replays };
