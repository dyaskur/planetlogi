import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import { Beacon, CodeTile, HouseRow, Jump, PatternBoard, SupplyShip, Track, TRACK_Y } from "./beaconsArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { word, Word } from "./numberWords";
import { Confetti } from "./props";
import { AliActor, PALETTES, PuzzledMarks, sceneClock, SpaceStage } from "./stage";
import { easeInOut, lerp, type MovieCue } from "./timeline";

type Pattern = { start: number; step: number };
type Numbers = { beacons: Pattern; guesses: readonly [number, number, number]; door: Pattern; choices: readonly [number, number, number, number] };

const SHOWN = 4;
export const termAt = ({ start, step }: Pattern, i: number) => start + i * step;
export const shownTerms = (pattern: Pattern) => Array.from({ length: SHOWN }, (_, i) => termAt(pattern, i));
export const missingTerm = (pattern: Pattern) => termAt(pattern, SHOWN);

/** Each play has another jump for the beacons, and a different one for the door. Adding 1 is always a choice and never right. */
export const BEACON_NUMBERS: readonly Numbers[] = [
  { beacons: { start: 3, step: 3 }, guesses: [13, 14, 15], door: { start: 5, step: 2 }, choices: [12, 13, 14, 15] },
  { beacons: { start: 2, step: 4 }, guesses: [15, 18, 20], door: { start: 4, step: 3 }, choices: [14, 15, 16, 17] },
  { beacons: { start: 4, step: 2 }, guesses: [11, 12, 13], door: { start: 3, step: 4 }, choices: [16, 17, 18, 19] },
];

const MAX_JUMP = 5;

/** The jump a wrong answer stands for. `used` is the jump of the pattern before this one. */
export function jumpHint(value: number, pattern: Pattern, used?: number) {
  const jump = value - termAt(pattern, SHOWN - 1);
  if (jump === 1) return "plusOne";
  return jump === used ? "usedJump" : "otherJump";
}

const list = (locale: Locale, pattern: Pattern) => {
  const words = shownTerms(pattern).map((n) => word(locale, n)).join(", ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** When each beacon lights up in the cue `beacons`, in seconds. */
const LIGHT_AT = [1.7, 2.5, 3.3, 4.1] as const;

const buildCues = ({ beacons, door }: Numbers, again: boolean): MovieCue[] => {
  const last = termAt(beacons, SHOWN - 1);
  return [
    {
      id: "hello",
      say: again
        ? { en: "Hi again, it's Ali! I'm back at the signal beacons, and the lights have new numbers.", id: "Assalamualaikum, ini Ali lagi! Aku menjaga lampu sinyal lagi, dan sekarang angkanya baru." }
        : { en: "Hi, it's Ali! Tonight I look after the signal beacons on Terra Pebble.", id: "Assalamualaikum, ini Ali! Malam ini aku menjaga lampu sinyal di Planet Kerikil." },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "ship",
      say: {
        en: "A supply ship wants to land. It follows the numbers on our lights to find the way.",
        id: "Kapal pengangkut mau mendarat. Kapal itu mengikuti angka pada lampu kita untuk mencari jalan.",
      },
      min: 4.8,
    },
    {
      id: "beacons",
      say: {
        en: `Watch the lights come on! ${list("en", beacons)}.`,
        id: `Lihat lampunya menyala! ${list("id", beacons)}.`,
      },
      min: 5.4,
      sfx: LIGHT_AT.map((at, i) => ({ at, kind: "pop" as const, step: i * 2 })),
    },
    {
      id: "dark",
      say: {
        en: "Oh no, the last beacon stays dark! The ship can't land without its number.",
        id: "Aduh, lampu terakhir tidak menyala! Tanpa angkanya, kapal tidak bisa mendarat.",
      },
      min: 4.4,
      sfx: [{ at: 0.3, kind: "oops" }],
    },
    {
      id: "guess",
      turn: true,
      say: {
        en: "Look at the numbers again. Which number should come next?",
        id: "Lihat lagi angka-angkanya. Angka berapa yang seharusnya berikutnya?",
      },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "guessed",
      say: {
        en: "I think so too! Let's prove it. We need to find the jump from one light to the next.",
        id: "Menurutku juga begitu! Ayo kita buktikan. Kita cari lompatan dari satu lampu ke lampu berikutnya.",
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "jump",
      turn: true,
      say: {
        en: "Make the jump bigger or smaller until every jump lands on the next light. Then press Light it!",
        id: "Perbesar atau perkecil lompatannya sampai semuanya jatuh tepat di lampu berikutnya. Lalu tekan Nyalakan!",
      },
    },
    {
      id: "lit",
      say: {
        en: `The jump is ${word("en", beacons.step)} every time! ${Word("en", last)} and ${word("en", beacons.step)} more makes ${word("en", missingTerm(beacons))}.`,
        id: `Lompatannya selalu ${word("id", beacons.step)}! ${Word("id", last)} ditambah ${word("id", beacons.step)} jadi ${word("id", missingTerm(beacons))}.`,
      },
      min: 5,
      sfx: [
        { at: 0.1, kind: "tada" },
        { at: 2.6, kind: "pop", step: 8 },
      ],
    },
    {
      id: "every",
      say: {
        en: "We looked at every jump, not only one. That's how we know the rule is right.",
        id: "Kita memeriksa semua lompatan, bukan cuma satu. Jadi kita yakin aturannya benar.",
      },
      min: 4.8,
      sfx: [0.5, 1.1, 1.7, 2.3].map((at, i) => ({ at, kind: "pop" as const, step: i })),
    },
    {
      id: "land",
      say: {
        en: "All the lights are on, and the ship comes down safely!",
        id: "Semua lampu menyala, dan kapalnya mendarat dengan selamat!",
      },
      min: 4.2,
      sfx: [
        { at: 0.2, kind: "whoosh" },
        { at: 2.7, kind: "thud" },
      ],
    },
    {
      id: "door",
      say: {
        en: "But the ship's door is locked with a number code, and one number is missing!",
        id: "Tapi pintu kapalnya terkunci dengan kode angka, dan satu angkanya hilang!",
      },
      min: 4.4,
      sfx: [{ at: 0.3, kind: "zip" }],
    },
    {
      id: "alone",
      turn: true,
      say: {
        en: `This one is all yours! ${list("en", door)}, and then? Find the jump and pick the missing number.`,
        id: `Yang ini tugasmu sendiri! ${list("id", door)}, lalu berapa? Cari lompatannya dan pilih angka yang hilang.`,
      },
    },
    {
      id: "aloneSolved",
      say: {
        en: `Yes, ${word("en", missingTerm(door))}! This jump is ${word("en", door.step)} every time, and the door opens!`,
        id: `Benar, ${word("id", missingTerm(door))}! Lompatannya selalu ${word("id", door.step)}, dan pintunya terbuka!`,
      },
      min: 4.8,
      sfx: [
        { at: 0.1, kind: "tada" },
        { at: 1.2, kind: "zip" },
      ],
    },
    {
      id: "recap",
      say: {
        en: "First find the jump. Then check that it's the same every time. Then add it once more!",
        id: "Pertama, cari lompatannya. Lalu pastikan lompatannya selalu sama. Setelah itu, tambahkan sekali lagi!",
      },
      min: 5.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You can find patterns outside too. On many streets, the houses on one side go up by two: one, three, five, seven!",
        id: "Di luar rumah juga ada pola. Di banyak jalan, nomor rumah di satu sisi naik dua-dua: satu, tiga, lima, tujuh!",
      },
      min: 6.4,
      sfx: [5.2, 5.8, 6.4].map((at, i) => ({ at, kind: "pop" as const, step: i * 2 })),
    },
    {
      id: "bye",
      say: {
        en: "Thank you for bringing the ship home! Now find some patterns on your own. Bye!",
        id: "Terima kasih sudah membantu kapalnya mendarat! Sekarang coba temukan pola lain sendiri, ya. Dadah!",
      },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const AT_LIGHTS = { x: 0.7, y: 1 };
const AT_SHIP = { x: 1, y: -0.8 };
const POSES: Record<string, AliPose> = {
  ship: { right: 145, look: AT_SHIP },
  beacons: { left: 75, right: 75, look: AT_LIGHTS },
  dark: { left: 80, right: 80, mood: "wow", look: AT_LIGHTS },
  guess: { left: 135, mood: "puzzled", look: AT_LIGHTS },
  guessed: { right: 130, look: AT_LIGHTS },
  jump: { right: 80, look: AT_LIGHTS },
  lit: { left: 150, right: 150, mood: "wow", look: AT_LIGHTS },
  every: { right: 85, look: AT_LIGHTS },
  land: { left: 150, right: 150, mood: "wow", look: AT_SHIP },
  door: { left: 80, right: 110, mood: "wow", look: { x: 1, y: 0 } },
  alone: { left: 135, mood: "puzzled", look: AT_LIGHTS },
  aloneSolved: { left: 150, right: 150, mood: "wow", look: { x: 1, y: 0 } },
  recap: { right: 140, look: { x: 0.7, y: -1 } },
  real: { right: 140, look: { x: 0.7, y: -1 } },
};

const SHIP = { x: 288, y: 270, sky: { x: 318, y: 124 } };
const TILE_Y = 376;

type Tries = { run?: number; wrong: number[] };
type Jumping = { run?: number; size: number };
const NO_TRIES: Tries = { wrong: [] };
/** Starts with the mistake of this lesson, so the picture shows why a jump of 1 does not fit. */
const FIRST_JUMP: Jumping = { size: 1 };

const BUTTON = `inline-flex min-h-14 min-w-12 items-center justify-center rounded-2xl px-2 text-lg font-extrabold leading-tight short:min-h-12 ${FOCUS}`;
const PLAIN = "bg-[#FDE68A] text-[#111827] hover:bg-white";
const TRIED = "border-2 border-slate-500 bg-slate-800 text-slate-300";

function NumberChoices({ options, wrong, onAnswer }: { options: readonly number[]; wrong: number[]; onAnswer: (value: number) => void }) {
  return (
    <div className={`mx-auto grid max-w-xl gap-2 px-3 pb-3 short:pb-2 ${options.length === 3 ? "grid-cols-3" : "grid-cols-4"}`}>
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button key={value} type="button" aria-disabled={off} onClick={() => onAnswer(value)} className={`${BUTTON} text-2xl ${off ? `${TRIED} line-through decoration-4` : PLAIN}`}>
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
  const [jumping, setJumping] = useState<Jumping>(FIRST_JUMP);
  const [coding, setCoding] = useState<Tries>(NO_TRIES);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { beacons, guesses, door, choices } = numbers;
  const lights = shownTerms(beacons);
  const code = shownTerms(door);
  const last = lights[SHOWN - 1]!;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? Math.ceil(k) : k);
  const glide = (id: string, delay: number, length: number) => (calm ? (after(id) ? 1 : 0) : easeInOut(since(id, delay, length)));
  const text = (key: string, vars: Record<string, string | number> = {}) => t(`movie.signalBeacons.${key}`, vars);

  const guess = guessing.run === runs.guess ? guessing : NO_TRIES;
  const own = jumping.run === runs.jump ? jumping : FIRST_JUMP;
  const coded = coding.run === runs.alone ? coding : NO_TRIES;

  const hintFor = (value: number, pattern: Pattern, used?: number) => {
    const terms = shownTerms(pattern);
    const from = terms[SHOWN - 1]!;
    return text(`hint.${jumpHint(value, pattern, used)}`, { value, last: from, jump: value - from, a: terms[0]!, b: terms[1]! });
  };

  // --- Challenge 1: guess the next number ------------------------------------------
  const answerGuess = (value: number) => {
    if (turn !== "guess" || guess.wrong.includes(value)) return;
    if (value === missingTerm(beacons)) {
      solve();
      return;
    }
    sfx("oops");
    setGuessing({ run: runs.guess, wrong: [...guess.wrong, value] });
    react(hintFor(value, beacons));
  };

  // --- Challenge 2: find the jump that fits every gap --------------------------------
  const resize = (by: number) => {
    const size = own.size + by;
    if (turn !== "jump" || size < 1 || size > MAX_JUMP) return;
    setJumping({ run: runs.jump, size });
    sfx("pop", size);
  };
  const lightUp = () => {
    if (turn !== "jump") return;
    if (own.size === beacons.step) {
      solve();
      return;
    }
    sfx("oops");
    react(text(own.size < beacons.step ? "jump.tooSmall" : "jump.tooBig", { size: own.size, a: lights[0]!, land: lights[0]! + own.size, b: lights[1]! }));
  };

  // --- Challenge 3: the code on the ship's door ----------------------------------------
  const answerCode = (value: number) => {
    if (turn !== "alone" || coded.wrong.includes(value)) return;
    if (value === missingTerm(door)) {
      solve();
      return;
    }
    sfx("oops");
    setCoding({ run: runs.alone, wrong: [...coded.wrong, value] });
    react(hintFor(value, door, beacons.step));
  };

  // --- What is on screen ------------------------------------------------------------------
  const low = beacons.start - 1;
  const high = last + MAX_JUMP + 1;
  const place = (value: number) => X(26 + ((value - low) * 348) / (high - low));
  const away = view.w * 1.2;
  const swap = glide("door", 0, 0.9);
  const jumpDone = after("lit") || (after("jump") && turn !== "jump");
  const size = jumpDone ? beacons.step : own.size;
  const showJumps = after("jump") && !after("land");
  const newLight = jumpDone && (after("every") || since("lit", 2.6, 0.01) > 0);
  const lightGlow = (i: number) => (after("dark") ? 1 : calm ? (at("beacons") >= LIGHT_AT[i]! ? 1 : 0) : since("beacons", LIGHT_AT[i]!, 0.3));
  const landing = glide("land", 0.2, 2.5);
  const arriving = glide("ship", 0.1, 1.6);
  const bob = calm || landing >= 1 ? 0 : Math.sin(wall * 1.6) * 5 * (1 - landing);
  const shipX = lerp(lerp(view.x + view.w + 90, X(SHIP.sky.x), arriving), X(SHIP.x), landing);
  const shipY = lerp(SHIP.sky.y, SHIP.y, landing) + bob;
  const shipScale = lerp(0.62, 1, landing);
  const codeDone = after("aloneSolved") || (after("alone") && turn !== "alone");
  const doorOpen = glide("aloneSolved", 1.2, 0.7);
  const tileX = (i: number) => X(52 + i * 74);
  const jump = hop("guessed", 2) + hop("lit", 3) + hop("land", 3) + hop("aloneSolved", 3) + hop("bye", 2);

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X} planet={{ x: 54, y: 54, scale: 0.62 }}>
      {after("ship") ? (
        <g data-testid="ship" transform={`translate(${shipX} ${shipY}) scale(${shipScale})`}>
          <SupplyShip door={doorOpen} flame={landing >= 1 ? 0 : 1} wall={calm ? 0 : wall} />
        </g>
      ) : null}

      {/* The five beacons and the jumps between them */}
      {swap < 1 ? (
        <g data-testid="beacons" transform={`translate(${-swap * away} 0)`}>
          {after("guessed") ? <Track from={low} to={high} place={place} /> : <path d={`M${place(low)} ${TRACK_Y} H${place(high)}`} stroke="#C7D2FE" strokeWidth="4" strokeLinecap="round" />}
          {lights.map((value, i) => (
            <Beacon key={value} x={place(value)} glow={after("beacons") ? lightGlow(i) : 0} label={after("beacons") && lightGlow(i) > 0 ? String(value) : null} />
          ))}
          <Beacon x={place(missingTerm(beacons))} glow={newLight ? 1 : 0} asking={after("dark") && !newLight} label={newLight ? String(missingTerm(beacons)) : after("dark") ? "?" : null} />
          {showJumps
            ? lights.map((value, i) => {
                const checked = now !== "every" || since("every", 0.5 + i * 0.6, 0.01) > 0;
                return <Jump key={value} from={place(value)} to={place(value + size)} size={`+${size}`} land={String(value + size)} state={!jumpDone ? "trying" : checked ? "right" : "open"} />;
              })
            : null}
        </g>
      ) : null}

      {/* The code of the ship's door */}
      {swap > 0 ? (
        <g data-testid="door-code" transform={`translate(${(1 - swap) * away} 0)`}>
          <rect x={tileX(0) - 42} y={TILE_Y - 62} width={tileX(SHOWN) - tileX(0) + 84} height="104" rx="18" fill="#1E1B4B" stroke="#818CF8" strokeWidth="3" />
          {/* After a wrong answer, or at the end, the jumps between the numbers appear. */}
          {codeDone || coded.wrong.length > 0
            ? Array.from({ length: SHOWN }, (_, i) => (
                <Jump key={i} from={tileX(i) + 8} to={tileX(i + 1) - 8} y={TILE_Y - 31} size={codeDone ? `+${door.step}` : "?"} state={codeDone ? "right" : "open"} />
              ))
            : null}
          {code.map((value, i) => (
            <CodeTile key={value} x={tileX(i)} y={TILE_Y} text={String(value)} kind="given" />
          ))}
          <CodeTile x={tileX(SHOWN)} y={TILE_Y} text={codeDone ? String(missingTerm(door)) : "?"} kind={codeDone ? "found" : "missing"} />
        </g>
      ) : null}

      <AliActor at={at} wall={calm ? 0 : wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {now === "guess" || now === "alone" ? <PuzzledMarks e={calm ? 9 : at(now)} wall={calm ? 0 : wall} /> : null}
      </AliActor>

      {now === "recap" || now === "real" ? (
        <PatternBoard opacity={show(since(now, 0, 0.3))}>
          {now === "recap" ? (
            (["find", "check", "add"] as const).map((rule, i) => (
              <g key={rule} transform={`translate(-150 ${i * 32 - 32})`} opacity={show(since("recap", [0.3, 1.8, 3.8][i]!, 0.3))}>
                <circle r="12" fill="#34D399" />
                <text y="5.5" textAnchor="middle" fontSize="16" fontWeight="800" fill="#0B1026">
                  {i + 1}
                </text>
                <text x="26" y="6.5" fontSize="19" fontWeight="800" fill="#FFFFFF">
                  {text(`rules.${rule}`)}
                </text>
              </g>
            ))
          ) : (
            <HouseRow k={(i) => show(since("real", 4.6 + i * 0.6, 0.2))} />
          )}
        </PatternBoard>
      ) : null}

      <Confetti e={calm ? 0 : at("lit") - 2.6} x={place(missingTerm(beacons))} y={TRACK_Y - 60} />
      <Confetti e={calm ? 0 : at("aloneSolved") - 0.05} x={X(SHIP.x)} y={230} />

      {turn && controls
        ? createPortal(
            <div>
              <TapHere buttons={turn === "jump"} />
              {turn === "guess" ? (
                <NumberChoices options={guesses} wrong={guess.wrong} onAnswer={answerGuess} />
              ) : turn === "jump" ? (
                <div className="mx-auto grid max-w-xl grid-cols-[3.5rem_1fr_3.5rem_1.6fr] gap-2 px-3 pb-3 short:pb-2">
                  <button type="button" aria-label={text("smaller")} aria-disabled={own.size <= 1} onClick={() => resize(-1)} className={`${BUTTON} ${own.size <= 1 ? TRIED : PLAIN}`}>
                    <Minus className="h-7 w-7" aria-hidden="true" />
                  </button>
                  <p role="status" className="flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 border-[#818CF8] bg-[#0B1026] text-center font-extrabold leading-none text-white short:min-h-12">
                    <span className="text-xs">{text("jumpName")}</span>
                    <span className="text-2xl">+{own.size}</span>
                    <span className="sr-only">{text("landsOn", { numbers: lights.map((value) => value + own.size).join(", ") })}</span>
                  </p>
                  <button type="button" aria-label={text("bigger")} aria-disabled={own.size >= MAX_JUMP} onClick={() => resize(1)} className={`${BUTTON} ${own.size >= MAX_JUMP ? TRIED : PLAIN}`}>
                    <Plus className="h-7 w-7" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={lightUp} className={`${BUTTON} bg-[#34D399] text-[#0B1026] hover:bg-[#6EE7B7]`}>
                    {text("light")}
                  </button>
                </div>
              ) : (
                <NumberChoices options={choices} wrong={coded.wrong} onAnswer={answerCode} />
              )}
            </div>,
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = BEACON_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  // The start picture shows dark beacons without numbers, and the ship on its way.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "ship", at: 3 } };
});

export const SIGNAL_BEACONS_MOVIE: LessonMovie = { ...firstPlay!, replays };
