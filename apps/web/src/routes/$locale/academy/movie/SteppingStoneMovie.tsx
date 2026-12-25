import { useId, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, Lightbulb } from "lucide-react";
import type { MikoPose } from "./Miko";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import {
  cameraAt, flight, GROUND, IdeaBulb, localPoint, MikoActor, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type Palette,
} from "./stage";
import { BigText, Confetti, HintHand, SceneButton, StarRock, Tag } from "./props";
import { backOut, bounce, clamp01, easeInOut, lerp, type MovieCue } from "./timeline";

type Sum = { start: number; more: number };
/** Miko shows the first sum. The learner solves the others, and each one wakes the lighthouse a bit more. */
const DEMO: Sum = { start: 6, more: 3 };
const TAP: Sum = { start: 9, more: 4 };
const HOP: Sum = { start: 7, more: 5 };
const LAMP: Sum = { start: 13, more: 5 };
const totalOf = (sum: Sum) => sum.start + sum.more;
const LINE_END = 20;

const COUNT_FROM = 1.7;
const COUNT_STEP = 0.75;
const ON_FROM = 2;
const ON_STEP = 0.9;
/** When Miko's three example hops start. */
const EXAMPLE_HOPS = [3.4, 4.3, 5.2];

const numeral = (n: number) => ({ en: String(n), id: String(n) });

const CUES: MovieCue[] = [
  { id: "hello", say: { en: "Hi, I'm Miko! Welcome to Terra Pebble!", id: "Halo, aku Miko! Selamat datang di Planet Kerikil!" }, sfx: [{ at: 0.2, kind: "whoosh" }] },
  { id: "dark", say: { en: "Oh no, the star lighthouse is dark. It runs on stars!", id: "Aduh, mercusuar bintangnya padam. Ia butuh bintang!" }, sfx: [{ at: 0.3, kind: "oops" }] },
  {
    id: "found",
    say: { en: "I have six blue stars, and I just found three gold stars.", id: "Aku punya enam bintang biru, lalu menemukan tiga bintang emas." },
    min: 4.6,
    sfx: [{ at: 0.6, kind: "thud" }, { at: 0.9, kind: "thud" }, { at: 2.7, kind: "pop" }, { at: 3, kind: "pop", step: 2 }],
  },
  {
    id: "count",
    say: { en: "How many altogether? I'll count every star from one.", id: "Berapa semuanya, ya? Aku hitung semua mulai dari satu." },
    min: COUNT_FROM + totalOf(DEMO) * COUNT_STEP + 0.6,
    words: [
      { at: 0.05, say: { en: "How many altogether?", id: "Berapa semuanya, ya?" } },
      ...Array.from({ length: totalOf(DEMO) }, (_, i) => ({ at: COUNT_FROM + i * COUNT_STEP, say: numeral(i + 1) })),
    ],
    sfx: Array.from({ length: totalOf(DEMO) }, (_, step) => ({ at: COUNT_FROM + step * COUNT_STEP, kind: "pop" as const, step })),
  },
  { id: "slow", say: { en: "Nine! Phew, counting everything takes so long.", id: "Sembilan! Fiuh, menghitung semuanya lama sekali." } },
  {
    id: "idea",
    say: { en: "I know! We already have six. No need to count them again.", id: "Aku tahu! Yang biru sudah pasti enam. Tidak perlu dihitung lagi." },
    min: 4.6,
    sfx: [{ at: 0.2, kind: "idea" }, { at: 1.4, kind: "whoosh" }, { at: 2.7, kind: "zip" }],
  },
  {
    id: "on",
    say: { en: "Start at six, then count on: seven, eight, nine!", id: "Mulai dari enam, lalu hitung maju: tujuh, delapan, sembilan!" },
    min: ON_FROM + 3 * ON_STEP + 1.4,
    words: [
      { at: 0.05, say: { en: "Start at six!", id: "Mulai dari enam!" } },
      ...[1, 2, 3].map((n, i) => ({ at: ON_FROM + i * ON_STEP, say: numeral(DEMO.start + n) })),
    ],
    sfx: [...[6, 7, 8].map((step, i) => ({ at: ON_FROM + i * ON_STEP, kind: "pop" as const, step })), { at: ON_FROM + 3 * ON_STEP, kind: "tada" as const }],
  },
  {
    id: "pick",
    turn: true,
    say: { en: "Your turn! Four blue stars and nine gold stars. Which is quicker to start from?", id: "Giliranmu! Empat bintang biru dan sembilan bintang emas. Lebih cepat mulai dari mana?" },
    sfx: [{ at: 0.3, kind: "whoosh" }],
  },
  {
    id: "picked",
    say: { en: "Great! Nine plus four makes thirteen. The lighthouse is waking up!", id: "Hebat! Sembilan tambah empat jadi tiga belas. Mercusuarnya mulai bangun!" },
    min: 5,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.8, kind: "whoosh" }, { at: 2.8, kind: "idea" }],
  },
  {
    id: "line",
    say: { en: "Now the stepping stones! They make a number line. Each hop is one more.", id: "Sekarang batu loncatan! Ini garis bilangan. Setiap lompatan berarti tambah satu." },
    min: 6.8,
    sfx: [{ at: 0.1, kind: "whoosh" }, ...EXAMPLE_HOPS.map((at, step) => ({ at, kind: "pop" as const, step }))],
  },
  {
    id: "hop",
    turn: true,
    say: { en: "Seven plus five! Start at seven, hop forward for each gold star, then press Done.", id: "Tujuh tambah lima! Mulai dari tujuh, lompat maju untuk tiap bintang emas, lalu tekan Selesai." },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "landed",
    say: { en: "Yes! From seven, five hops forward, and we land on twelve!", id: "Betul! Dari tujuh, lompat maju lima kali, sampai di dua belas!" },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 2.6, kind: "idea" }],
  },
  { id: "code", say: { en: "Now the big lamp! Its switch is on the stone for five plus thirteen.", id: "Sekarang lampu besarnya! Saklarnya ada di batu lima tambah tiga belas." }, min: 4.4, sfx: [{ at: 0.3, kind: "whoosh" }] },
  { id: "lamp", turn: true, say: { en: "Tap your starting number, hop to the right stone, then light it up!", id: "Sentuh angka mulainya, lompat ke batu yang tepat, lalu nyalakan!" } },
  { id: "bright", say: { en: "Eighteen! The lighthouse is shining again!", id: "Delapan belas! Mercusuarnya bersinar lagi!" }, min: 4.4, sfx: [{ at: 0.05, kind: "tada" }, { at: 0.8, kind: "launch" }] },
  {
    id: "ways",
    say: { en: "From five, it takes thirteen hops. From thirteen, only five! Same answer, but quicker.", id: "Dari lima, butuh tiga belas lompatan. Dari tiga belas, cukup lima! Hasilnya sama, tapi lebih cepat." },
    min: 7.6,
    sfx: [{ at: 0.4, kind: "whoosh" }, { at: 4, kind: "whoosh" }],
  },
  {
    id: "bye",
    say: { en: "Remember: start with the bigger number, then count on. See you next time!", id: "Ingat ya, mulai dari angka yang lebih besar, lalu hitung maju. Sampai jumpa!" },
    min: 6,
    sfx: [{ at: 0.6, kind: "idea" }, { at: 2.4, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.55, 110, 215],
  dark: [1.6, 300, 205],
  found: [1, 200, 220],
  slow: [1.5, 120, 225],
  idea: [1, 200, 220],
};

const POSES: Record<string, MikoPose> = {
  dark: { right: 95, mood: "puzzled", look: { x: 1, y: -0.5 } },
  found: { left: 40, right: 75, look: { x: 0.7, y: 1 } },
  count: { right: 60, look: { x: 0.6, y: 1 } },
  slow: { left: 140, right: 20, mood: "puzzled", look: { x: 0, y: -0.4 } },
  idea: { right: 155, mood: "wow", look: { x: 0.5, y: 0.6 } },
  on: { right: 70, look: { x: 1, y: 0.8 } },
  pick: { right: 45, look: { x: 0.6, y: 1 } },
  picked: { left: 150, right: 150, look: { x: 1, y: -0.4 } },
  line: { left: 60, right: 60, look: { x: 1, y: 0.6 } },
  hop: { left: 55, right: 55, look: { x: 1, y: 0.5 } },
  landed: { left: 150, right: 150 },
  code: { right: 120, look: { x: 1, y: -0.8 } },
  lamp: { left: 55, right: 55, look: { x: 1, y: 0.3 } },
  bright: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.8 } },
  ways: { right: 150, look: { x: 0.4, y: -1 } },
};

const PEBBLE: Palette = {
  sky: ["#0C1033", "#27357F", "#C77DA6"], hill: "#5B4A8A", ground: ["#A98467", "#5E4238"], crater: "#4A332C", shine: "#D9B99B", planet: ["#A5F3FC", "#0891B2"],
};
const BLUE = "#7DD3FC";
const GOLD = "#FBBF24";

/** Scene positions of the stars Miko finds: blue ones first, then gold. */
const FOUND = [[45, 330], [102, 326], [159, 331], [49, 376], [106, 373], [163, 377], [238, 360], [294, 354], [350, 361]].map(([x, y]) => ({ x: x!, y: y! }));
const SLOTS = [150, 215, 280, 345];
const JAR_FLOOR = 402;

const STONE_GAP = 64;
/** Where Miko's feet touch a stone. */
const STONE_TOP = 348;
const STONE_SCALE = 0.8;
const LIGHTHOUSE_X = 352;

function Jar({ stars, blue, glow = 0 }: { stars: number; blue: boolean; glow?: number }) {
  const cols = stars > 9 ? 4 : 3;
  const gap = stars > 9 ? 17 : 22;
  return (
    <g>
      <ellipse cx="0" cy="1" rx="40" ry="6" fill="#0B1026" opacity="0.35" />
      {glow > 0 ? <ellipse cx="0" cy="-46" rx="60" ry="62" fill="#FDE68A" opacity={0.3 * glow} /> : null}
      <path d="M-28 -84 H28 C28 -76 40 -74 40 -60 V-12 Q40 0 28 0 H-28 Q-40 0 -40 -12 V-60 C-40 -74 -28 -76 -28 -84 Z" fill="#E0F2FE" fillOpacity="0.2" stroke="#E0F2FE" strokeWidth="3" strokeLinejoin="round" />
      {Array.from({ length: stars }, (_, i) => (
        <StarRock key={i} x={((i % cols) - (cols - 1) / 2) * gap} y={-14 - Math.floor(i / cols) * (gap - 1)} r={stars > 9 ? 8.5 : 10.5} spin={(i * 37) % 60} tone={i} blue={blue} />
      ))}
      <path d="M-31 -20 V-54" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="4" strokeLinecap="round" />
      <rect x="-32" y="-94" width="64" height="12" rx="5" fill={blue ? "#0EA5E9" : "#D97706"} />
    </g>
  );
}

/** Stands on (0, 0), 172 tall. `power` 1 and 2 light the windows, 3 lights the lamp. */
function Lighthouse({ power, wall, calm }: { power: number; wall: number; calm: boolean }) {
  const lamp = clamp01(power - 2);
  const uid = useId().replace(/:/g, "");
  const beam = calm ? 1 : Math.cos(wall * 1.1);
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}beam`} x1={beam < 0 ? 1 : 0} y1="0" x2={beam < 0 ? 0 : 1} y2="0">
          <stop offset="0" stopColor="#FEF3C7" stopOpacity="0.55" />
          <stop offset="1" stopColor="#FEF3C7" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="0" cy="2" rx="46" ry="8" fill="#0B1026" opacity="0.35" />
      {lamp > 0 ? (
        <g opacity={lamp}>
          <circle cy="-136" r={46 + (calm ? 0 : Math.sin(wall * 4) * 3)} fill="#FDE68A" opacity="0.35" />
          {[0, 180].map((turned) => (
            <path key={turned} d={`M0 -140 L${640 * beam} -230 V-40 L0 -130 Z`} transform={turned ? "scale(-1 1)" : undefined} fill={`url(#${uid}beam)`} />
          ))}
        </g>
      ) : null}
      <path d="M-30 0 L-20 -116 H20 L30 0 Z" fill="#F8FAFC" />
      <path d="M-27.4 -30 L-24.8 -60 H24.8 L27.4 -30 Z M-22.2 -90 L-20 -116 H20 L22.2 -90 Z" fill="#E11D48" />
      <path d="M8 0 L6 -116 H20 L30 0 Z" fill="#0B1026" opacity="0.12" />
      <path d="M-9 0 V-16 A9 9 0 0 1 9 -16 V0 Z" fill="#334155" />
      {[-45, -76].map((y, i) => (
        <circle key={y} cy={y} r="7.5" fill={power > i ? "#FDE047" : "#1E293B"} stroke="#334155" strokeWidth="2.5" />
      ))}
      <rect x="-28" y="-121" width="56" height="8" rx="3" fill="#334155" />
      <rect x="-15" y="-150" width="30" height="29" fill={lamp > 0 ? "#FEF08A" : "#1E293B"} stroke="#334155" strokeWidth="3" />
      <path d="M-20 -149 Q0 -178 20 -149 Z" fill="#E11D48" />
      <circle cy="-166" r="3.5" fill="#FBBF24" />
    </g>
  );
}

function Stone({ n, here }: { n: number; here: boolean }) {
  const round = n % 5 === 0;
  return (
    <g>
      <ellipse cx="0" cy="24" rx="33" ry="12" fill="#0B1026" opacity="0.3" />
      <path d="M-29 8 C-29 -8 -14 -9 0 -9 C14 -9 29 -8 29 8 C29 26 16 33 0 33 C-16 33 -29 26 -29 8 Z" fill={here ? "#B45309" : "#64748B"} />
      <path d="M-29 5 C-29 -11 -14 -12 0 -12 C14 -12 29 -11 29 5 C29 22 16 28 0 28 C-16 28 -29 22 -29 5 Z" fill={here ? GOLD : round ? "#FDE8C8" : "#E2E8F0"} />
      <text y="18" textAnchor="middle" fontSize="25" fontWeight="800" fill="#0B1026">
        {n}
      </text>
    </g>
  );
}

const BUTTON =
  "inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 font-extrabold sm:px-5 disabled:cursor-default disabled:opacity-40 focus-visible:outline-3 focus-visible:outline-white";

/** Lets learners hop without aiming at a stone, also with a keyboard or screen reader. */
function HopButtons({ canBack, canHop, lamp, onHop, onCheck }: { canBack: boolean; canHop: boolean; lamp: boolean; onHop: (by: 1 | -1) => void; onCheck: () => void }) {
  const { t } = useTranslation("academy");
  const Icon = lamp ? Lightbulb : Check;
  return (
    <div className="grid grid-cols-3 gap-2 px-3 pb-3 sm:flex sm:justify-center sm:gap-3">
      <button type="button" className={`${BUTTON} bg-white/15 hover:bg-white/25`} disabled={!canBack} onClick={() => onHop(-1)}>
        <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
        {t("movie.hops.back")}
      </button>
      <button type="button" className={`${BUTTON} bg-[#22D3EE] text-[#0B1026] hover:bg-[#67E8F9]`} disabled={!canHop} onClick={() => onHop(1)}>
        {t("movie.hops.hop")}
        <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
      </button>
      <button type="button" className={`${BUTTON} bg-[#FBBF24] text-[#111827] hover:bg-[#FCD34D]`} disabled={!canHop && !canBack} onClick={onCheck}>
        <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
        {t(lamp ? "movie.hops.light" : "movie.hops.done")}
      </button>
    </div>
  );
}

type PickState = { run?: number; started: boolean; counted: number[]; at: number };
/** `start` is null until the learner picks one. `from` is where the current hop began, or null when Miko comes from the bank. */
type Walk = { run?: number; start: number | null; pos: number; from: number | null; focus: number; at: number; misses: number; moved: boolean };
/** Where Miko and the scrolling stones are right now. `aboard` goes from 0 on the bank to 1 on the stones. */
type Track = { pos: number; focus: number; lift: number; aboard: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [pickState, setPick] = useState<PickState>({ started: false, counted: [], at: 0 });
  const [hopState, setHop] = useState<Walk | null>(null);
  const [lampState, setLamp] = useState<Walk | null>(null);
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  // --- Challenge 1: pick the bigger group, then count on --------------------
  const fresh = pickState.run === runs.pick;
  const learned = fresh ? pickState : { started: false, counted: [], at: 0 };
  const pick: PickState = at("picked") < 0 || learned.counted.length === TAP.more ? learned : { started: true, counted: [0, 1, 2, 3], at: 0 };
  const reached = TAP.start + pick.counted.length;

  const startFrom = (value: number) => {
    if (turn !== "pick" || pick.started) return;
    if (value === TAP.start) {
      setPick({ run: runs.pick, started: true, counted: [], at: wall });
      sfx("idea");
      react(t("movie.hops.tapStars", { value }));
      return;
    }
    sfx("oops");
    react(t("movie.hops.slower", { small: TAP.more, big: TAP.start }));
  };
  const countStar = (star: number) => {
    if (turn !== "pick" || !pick.started || pick.counted.includes(star)) return;
    const counted = [...pick.counted, star];
    setPick({ ...pick, counted, at: wall });
    sfx("pop", counted.length + 4);
    speak(String(TAP.start + counted.length));
    if (counted.length === TAP.more) solve();
  };

  // --- The number line ------------------------------------------------------
  const half = view.w / (2 * STONE_GAP);
  /** Stone in the middle of the view while Miko stands on `pos`. Leaves more room ahead than behind. */
  const focusOf = (pos: number) => (half * 2 > LINE_END + 1.4 ? LINE_END / 2 : Math.min(LINE_END + 0.7 - half, Math.max(half - 0.7, pos + 0.6)));
  const middle = focusOf(LINE_END / 2 - 0.6);

  const trackOf = (walk: Walk): Track => {
    const settled = lerp(walk.focus, focusOf(walk.pos), calm ? 1 : easeInOut(clamp01((wall - walk.at) / 0.75)));
    if (walk.start === null) return { pos: walk.pos, focus: walk.focus, lift: 0, aboard: 0 };
    if (walk.from === null) return { pos: walk.pos, focus: settled, lift: 0, aboard: calm ? 1 : clamp01((wall - walk.at) / 0.7) };
    const k = calm ? 1 : clamp01((wall - walk.at) / 0.4);
    return { pos: lerp(walk.from, walk.pos, easeInOut(k)), focus: settled, lift: Math.sin(k * Math.PI) * 22, aboard: 1 };
  };
  const example = EXAMPLE_HOPS.map((delay) => since("line", delay, 0.5));
  const exampleEnd = EXAMPLE_HOPS.length;
  const arrived = calm ? 1 : since("hop", 0.2, 0.9);
  const hopWalk: Walk = hopState && hopState.run === runs.hop ? hopState : { start: HOP.start, pos: HOP.start, from: null, focus: 0, at: 0, misses: 0, moved: false };
  const lampWalk: Walk = lampState && lampState.run === runs.lamp ? lampState : { start: null, pos: 0, from: null, focus: middle, at: 0, misses: 0, moved: false };
  const standing = (pos: number): Track => ({ pos, focus: focusOf(pos), lift: 0, aboard: 1 });

  const trackNow = (): Track => {
    if (at("bright") >= 0) return lampWalk.pos === totalOf(LAMP) ? trackOf(lampWalk) : standing(totalOf(LAMP));
    if (at("lamp") >= 0) return trackOf(lampWalk);
    if (at("code") >= 0) {
      const back = since("code", 0.3, 0.9);
      return { pos: totalOf(HOP), focus: lerp(focusOf(totalOf(HOP)), middle, easeInOut(back)), lift: 0, aboard: 1 - (calm ? 1 : back) };
    }
    if (at("landed") >= 0) return hopWalk.pos === totalOf(HOP) ? trackOf(hopWalk) : standing(totalOf(HOP));
    if (at("hop") >= 0) {
      if (hopWalk.moved) return trackOf(hopWalk);
      const pos = lerp(exampleEnd, HOP.start, easeInOut(arrived));
      return { pos, focus: focusOf(pos), lift: Math.sin(arrived * Math.PI) * 60, aboard: 1 };
    }
    const pos = example.reduce((sum, k) => sum + easeInOut(calm ? Math.ceil(k) : k), 0);
    const lift = calm ? 0 : example.reduce((sum, k) => sum + Math.sin(k * Math.PI) * 30, 0);
    return { pos, focus: focusOf(pos), lift, aboard: since("line", 1, 0.9) };
  };
  const track = trackNow();
  const stoneX = (n: number) => 200 + (n - track.focus) * STONE_GAP;

  const walking = turn === "hop" || turn === "lamp";
  const sum = at("code") >= 0 ? LAMP : HOP;
  const walk = at("code") >= 0 ? lampWalk : hopWalk;
  const saveWalk = turn === "lamp" ? setLamp : setHop;
  const need = walk.start === null ? 0 : totalOf(sum) - walk.start;
  const hops = walk.start === null ? 0 : at("landed") >= 0 && sum === HOP ? HOP.more : walk.pos - walk.start;

  const chooseStart = (value: number) => {
    if (turn !== "lamp" || walk.start === value) return;
    setLamp({ ...walk, run: runs.lamp, start: value, pos: value, from: walk.start === null ? null : track.pos, focus: track.focus, at: wall, misses: 0, moved: true });
    sfx("whoosh");
    if (value === LAMP.start) speak(String(value));
    else react(t("movie.hops.longWay", { count: LAMP.start, big: LAMP.start }));
  };
  const hopBy = (by: 1 | -1) => {
    if (!walking) return;
    if (walk.start === null) {
      react(t("movie.hops.pickFirst"));
      return;
    }
    const pos = walk.pos + by;
    if (pos < walk.start || pos > LINE_END) return;
    saveWalk({ ...walk, run: runs[turn!], pos, from: track.pos, focus: track.focus, at: wall, moved: true });
    sfx("pop", pos - walk.start);
    speak(String(pos));
  };
  const check = () => {
    if (!walking || walk.start === null) return;
    if (hops === need) {
      solve();
      return;
    }
    const misses = walk.misses + 1;
    saveWalk({ ...walk, run: runs[turn!], misses, moved: true, at: walk.moved ? walk.at : wall - 9 });
    sfx("oops");
    const { start } = walk;
    if (hops === 0) react(t("movie.hops.notMoved", { start }));
    else if (hops === need - 1) react(t("movie.hops.startIsNoHop", { start }));
    else if (misses >= 3) react(need > 10 ? t("movie.hops.switchHint", { big: sum.start, count: sum.more }) : t("movie.hops.fingers", { start, count: need }));
    else if (hops < need) react(t("movie.hops.tooFew", { start, count: hops, need }));
    else react(t("movie.hops.tooFar", { start, count: hops, need }));
  };
  const tapStones = (event: PointerEvent<SVGGraphicsElement>) => {
    const p = localPoint(event);
    if (!p) return;
    const stone = Math.round((p.x - 200) / STONE_GAP + track.focus);
    if (walk.start === null || stone !== walk.pos) hopBy(walk.start === null || stone > walk.pos ? 1 : -1);
  };

  // --- What is on stage -----------------------------------------------------
  const onStones = at("line") >= 0;
  const river = onStones ? 1 - easeInOut(since("line", 0, 0.9)) : 1;
  const power = (at("picked") > 2.8 ? 1 : 0) + (at("landed") > 2.6 ? 1 : 0) + since("bright", 0.8, 0.4);
  const lighthouseX = X(LIGHTHOUSE_X);
  const pulse = calm ? 0.8 : 0.5 + 0.5 * Math.sin(wall * 4);
  const jump = hop("picked", 5) + hop("landed", 5) + hop("bright", 7);

  const bank = { x: X(72), y: GROUND + 10 };
  const feet = flight(track.aboard, bank, { x: stoneX(track.pos), y: STONE_TOP - track.lift }, calm ? 0 : 32);
  const size = onStones ? lerp(at("code") >= 0 ? 0.72 : 1, STONE_SCALE, track.aboard) : 1;

  const demoOn = at("found") >= 0 && at("pick") < 0;
  const packed = at("idea") >= 0;
  const jarX = X(100);
  const inJar = FOUND.slice(0, DEMO.start).filter((_, i) => since("idea", 1.4 + i * 0.12, 0.6) >= 1).length;
  const countedOn = [0, 1, 2].filter((i) => at("on") >= ON_FROM + i * ON_STEP).length;

  const tapStage = at("pick") >= 0 && at("line") < 0;
  const leave = easeInOut(since("picked", 1.8, 0.9));
  const sliding = pick.started && turn === "pick" && pick.counted.length === 0 && !calm;
  const slide = sliding ? easeInOut(clamp01((wall - pick.at) / 0.7)) : pick.started ? 1 : 0;
  const bigJarX = lerp(X(290), X(66), slide);

  const equation = at("hop") >= 0 && at("bright") < 0;
  const jars = sum === HOP
    ? [{ value: HOP.start, blue: true }, { value: HOP.more, blue: false }]
    : [{ value: LAMP.more, blue: false }, { value: LAMP.start, blue: true }];
  const solvedSum = sum === HOP && at("landed") >= 0;
  const waited = walk.moved ? wall - walk.at : at("hop");

  const sumText = (a: Sum, scale: number): ReactNode => (
    <BigText x={205} y={88} size={44 * scale} color="#FFFFFF">{`${a.start} + ${a.more} = ${totalOf(a)}`}</BigText>
  );

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PEBBLE} X={X} planet={{ x: 28, y: 96, scale: 0.5 }}>
      <g transform={`translate(${lighthouseX} ${GROUND + 2}) scale(.92)`}>
        <Lighthouse power={power} wall={wall} calm={calm} />
      </g>

      {/* Miko's own sum: blue and gold stars on the ground */}
      {demoOn ? (
        <g>
          {packed ? (
            <g transform={`translate(${jarX} ${JAR_FLOOR}) scale(${1.1 * backOut(since("idea", 0.7, 0.5))})`}>
              <Jar stars={inJar} blue glow={now === "on" ? pulse : 0} />
            </g>
          ) : null}
          {FOUND.map((spot, i) => {
            const blue = i < DEMO.start;
            const fall = since("found", blue ? 0.2 + i * 0.1 : 2.4 + (i - DEMO.start) * 0.2, 0.7);
            const k = blue ? since("idea", 1.4 + i * 0.12, 0.6) : 0;
            if (fall <= 0 || k >= 1) return null;
            const home = { x: X(spot.x), y: lerp(view.y - 40, spot.y, calm ? 1 : bounce(fall)) };
            const p = k > 0 ? flight(k, home, { x: jarX, y: JAR_FLOOR - 60 }, 40) : home;
            return <StarRock key={i} x={p.x} y={p.y} r={lerp(21, 11, k)} spin={(1 - fall) * 260 + k * 200} tone={i} blue={blue} />;
          })}
          {now === "found" ? (
            <>
              <Tag x={X(102)} y={417} text={String(DEMO.start)} color={BLUE} scale={backOut(since("found", 1.4, 0.4))} />
              <Tag x={X(294)} y={402} text={String(DEMO.more)} color={GOLD} scale={backOut(since("found", 3.6, 0.4))} />
            </>
          ) : null}
          {now === "count" || now === "slow"
            ? FOUND.map((spot, i) => {
                const s = now === "slow" ? 1 : backOut(since("count", COUNT_FROM + i * COUNT_STEP, 0.3));
                return s > 0 ? <BigText key={i} x={X(spot.x)} y={spot.y + 1} size={25 * s}>{i + 1}</BigText> : null;
              })
            : null}
          {packed ? <BigText x={jarX} y={JAR_FLOOR - 40} size={52 * backOut(since("idea", 2.8, 0.4))} color={BLUE}>{DEMO.start}</BigText> : null}
          {now === "on"
            ? FOUND.slice(DEMO.start).map((spot, i) => (
                <BigText key={i} x={X(spot.x)} y={spot.y - 40} size={38 * backOut(since("on", ON_FROM + i * ON_STEP, 0.3))} color={i + 1 === countedOn ? GOLD : "#FFFFFF"}>{DEMO.start + i + 1}</BigText>
              ))
            : null}
          {now === "on" ? sumText(DEMO, backOut(since("on", ON_FROM + 3 * ON_STEP, 0.4))) : null}
        </g>
      ) : null}

      {/* Challenge 1: two jars, then count on star by star */}
      {tapStage ? (
        <g>
          {slide < 1 ? (
            <g transform={`translate(${X(130)} ${JAR_FLOOR}) scale(${1.1 * backOut(since("pick", 0.3, 0.5)) * (1 - slide)})`}>
              <Jar stars={pick.started ? 0 : TAP.more} blue />
              <Tag x={0} y={18} text={String(TAP.more)} color={BLUE} />
              {turn === "pick" && !pick.started ? (
                <SceneButton label={t("movie.hops.startFrom", { value: TAP.more })} onPress={() => startFrom(TAP.more)}>
                  <rect x="-52" y="-104" width="104" height="138" fill="transparent" />
                </SceneButton>
              ) : null}
            </g>
          ) : null}
          {leave < 1 ? (
            <g transform={`translate(${bigJarX} ${JAR_FLOOR}) scale(${1.1 * backOut(since("pick", 0.5, 0.5)) * (1 - leave)})`}>
              <Jar stars={TAP.start} blue={false} glow={pick.started ? pulse : 0} />
              <Tag x={0} y={18} text={String(TAP.start)} color={GOLD} />
              {turn === "pick" && !pick.started ? (
                <SceneButton label={t("movie.hops.startFrom", { value: TAP.start })} onPress={() => startFrom(TAP.start)}>
                  <rect x="-52" y="-104" width="104" height="138" fill="transparent" />
                </SceneButton>
              ) : null}
            </g>
          ) : null}
          {pick.started
            ? SLOTS.map((slot, star) => {
                const order = pick.counted.indexOf(star);
                const from = { x: X(130), y: JAR_FLOOR - 40 };
                const spot = flight(slide, from, { x: X(slot), y: 362 }, 30);
                const gone = since("picked", 1.7 + star * 0.12, 0.9);
                const p = gone > 0 ? flight(gone, spot, { x: lighthouseX, y: GROUND - 120 }, 30) : spot;
                const beat = order < 0 && !calm ? Math.sin(wall * 5 + star) * 1.5 : 0;
                if (gone >= 1) return null;
                return (
                  <g key={star} transform={`translate(${p.x} ${p.y}) scale(${1 - gone * 0.6})`}>
                    <StarRock x={0} y={0} r={24 + beat} spin={gone * 200} blue />
                    {order >= 0 && gone === 0 ? <BigText x={0} y={-44} size={38} color={order === pick.counted.length - 1 ? GOLD : "#FFFFFF"}>{TAP.start + order + 1}</BigText> : null}
                    {turn === "pick" && order < 0 ? (
                      <SceneButton label={t("movie.hops.countStar")} onPress={() => countStar(star)}>
                        <rect x="-32" y="-40" width="64" height="80" fill="transparent" />
                      </SceneButton>
                    ) : null}
                  </g>
                );
              })
            : null}
          {turn === "pick" && pick.started ? (
            <g role="status">
              <BigText x={205} y={165} size={76} color={GOLD}>{reached}</BigText>
            </g>
          ) : null}
          {now === "picked" ? sumText(TAP, backOut(since("picked", 0.1, 0.4))) : null}
          {turn === "pick" && !pick.started && at("pick") > 1.4 ? (
            <HintHand x={lerp(X(130), X(290), easeInOut(Math.abs(((wall / 3) % 2) - 1)))} y={368} press={1} />
          ) : null}
          {turn === "pick" && pick.started && wall - pick.at > (pick.counted.length === 0 ? 1.2 : 5) ? (
            <HintHand x={X(SLOTS[SLOTS.findIndex((_, star) => !pick.counted.includes(star))]!)} y={372} press={1} />
          ) : null}
          <Confetti e={calm ? 0 : at("picked") - 0.1} x={205} y={110} />
        </g>
      ) : null}

      {/* The stepping stones */}
      {onStones ? (
        <g transform={`translate(0 ${river * 170})`}>
          <path d={`M${view.x - 60} 322 Q${view.x + view.w * 0.25} 306 200 316 T${view.x + view.w + 60} 312 V${view.y + view.h + 60} H${view.x - 60} Z`} fill="#1E5FA8" stroke="#7DD3FC" strokeWidth="4" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path key={i} d={`M${view.x + ((i * 150 + (calm ? 0 : wall * 12)) % (view.w + 60)) - 30} ${404 + (i % 3) * 13} q10 -6 20 0 t20 0`} fill="none" stroke="#7DD3FC" strokeOpacity="0.6" strokeWidth="3" strokeLinecap="round" />
          ))}
          {Array.from({ length: LINE_END + 1 }, (_, n) => {
            const x = stoneX(n);
            if (x < view.x - 40 || x > view.x + view.w + 40) return null;
            return (
              <g key={n} transform={`translate(${x} ${STONE_TOP + 10})`}>
                <Stone n={n} here={track.aboard >= 1 && Math.abs(track.pos - n) < 0.5} />
              </g>
            );
          })}
          {/* One arc for each hop. In the second challenge it also carries a gold star. */}
          {walk.start !== null && at("hop") >= 0 && at("ways") < 0 && (at("code") < 0 || at("lamp") >= 0)
            ? Array.from({ length: hops }, (_, i) => {
                const from = stoneX(walk.start! + i);
                const drawn = clamp01(track.pos - walk.start! - i);
                if (drawn <= 0.02) return null;
                return (
                  <g key={i} opacity={drawn}>
                    <path d={`M${from + 6} ${STONE_TOP - 6} Q${from + STONE_GAP / 2} ${STONE_TOP - 56} ${from + STONE_GAP - 6} ${STONE_TOP - 6}`} fill="none" stroke={sum === LAMP || i < sum.more ? GOLD : "#FDA4AF"} strokeWidth="4" strokeLinecap="round" strokeDasharray={sum === LAMP || i < sum.more ? undefined : "4 8"} />
                    {sum === HOP && i < sum.more ? <StarRock x={from + STONE_GAP / 2} y={STONE_TOP - 36} r={11} tone={i} /> : null}
                  </g>
                );
              })
            : null}
        </g>
      ) : null}
      {walking ? <rect x={view.x} y="300" width={view.w} height="140" fill="transparent" className="cursor-pointer" data-testid="stones" onPointerUp={tapStones} /> : null}

      <g transform={onStones ? `translate(${feet.x} ${feet.y}) scale(${size}) translate(${-bank.x} ${-bank.y})` : undefined}>
        <MikoActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
          {now === "slow" ? <PuzzledMarks e={at("slow")} wall={calm ? 0 : wall} /> : null}
          {now === "idea" ? <IdeaBulb e={at("idea")} wall={calm ? 0 : wall} /> : null}
        </MikoActor>
      </g>

      {/* The sum as two jars. In the last challenge they also choose the starting stone. */}
      {equation ? (
        <g>
          {jars.map((jar, i) => {
            const x = i === 0 ? 106 : 214;
            const chosen = turn === "lamp" && walk.start === jar.value;
            const left = sum === HOP && !jar.blue ? Math.max(0, jar.value - hops) : jar.value;
            const pop = backOut(since(sum === HOP ? "hop" : "code", 0.5 + i * 0.3, 0.4));
            return (
              <g key={`${jar.value}-${i}`} transform={`translate(${x} 138) scale(${0.72 * pop})`}>
                <Jar stars={left} blue={jar.blue} glow={chosen ? pulse : turn === "lamp" && walk.start === null ? pulse * 0.7 : 0} />
                <g transform="translate(0 20) scale(1.35)">
                  <Tag x={0} y={0} text={String(jar.value)} color={jar.blue ? BLUE : GOLD} />
                </g>
                {turn === "lamp" ? (
                  <SceneButton label={t("movie.hops.startFrom", { value: jar.value })} aria-pressed={chosen} onPress={() => chooseStart(jar.value)}>
                    <rect x="-52" y="-100" width="104" height="142" rx="16" fill="transparent" stroke={chosen ? GOLD : "none"} strokeWidth="4" />
                  </SceneButton>
                ) : null}
              </g>
            );
          })}
          <BigText x={160} y={112} size={38}>+</BigText>
          <BigText x={294} y={112} size={38} color={solvedSum ? GOLD : "#FFFFFF"}>{`= ${solvedSum ? totalOf(sum) : "?"}`}</BigText>
        </g>
      ) : null}
      {walking && walk.start !== null ? (
        <g role="status">
          <BigText x={feet.x} y={STONE_TOP - track.lift - 140} size={36} color={GOLD}>{walk.pos}</BigText>
        </g>
      ) : null}
      {turn === "lamp" && walk.start === null && at("lamp") > 1.4 ? <HintHand x={lerp(106, 214, easeInOut(Math.abs(((wall / 3) % 2) - 1)))} y={112} press={1} /> : null}
      {walking && walk.start !== null && hops === 0 && waited > 1.6 ? <HintHand x={stoneX(walk.pos + 1)} y={STONE_TOP + 24} press={1} /> : null}
      {walking && controls
        ? createPortal(<HopButtons lamp={turn === "lamp"} canBack={hops > 0} canHop={walk.start !== null && walk.pos < LINE_END} onHop={hopBy} onCheck={check} />, controls)
        : null}
      <Confetti e={calm ? 0 : at("landed") - 0.05} x={feet.x} y={190} />
      <Confetti e={calm ? 0 : at("bright") - 0.8} x={200} y={130} />
      {now === "bright" ? (
        <BigText x={175} y={92} size={42 * backOut(since("bright", 0.1, 0.4))} color="#FFFFFF">{`${LAMP.more} + ${LAMP.start} = ${totalOf(LAMP)}`}</BigText>
      ) : null}

      {/* The same sum from both ends */}
      {now === "ways" ? <TwoWays since={since} label={(count) => t("movie.hops.count", { count })} /> : null}
      {now === "bye" ? (
        <g>
          <Tag x={200} y={62} text={t("movie.hops.recap")} color={GOLD} scale={1.15 * backOut(since("bye", 0.5, 0.45))} />
          <BigText x={176} y={116} size={30 * backOut(since("bye", 1.2, 0.45))}>{`${LAMP.start} → ${[1, 2, 3].map((n) => LAMP.start + n).join(", ")}…`}</BigText>
          <Confetti e={calm ? 0 : at("bye") - 2.4} x={200} y={120} />
        </g>
      ) : null}
    </SpaceStage>
  );
}

function TwoWays({ since, label }: { since: (id: string, delay: number, length: number) => number; label: (count: number) => string }) {
  const unit = 16.4;
  const x = (n: number) => 200 + (n - LINE_END / 2) * unit;
  const row = (start: number, y: number, delay: number, length: number, color: string) => {
    const end = totalOf(LAMP);
    const drawn = since("ways", delay, length) * (end - start);
    return (
      <g opacity={since("ways", delay - 0.3, 0.3)}>
        <line x1={x(0)} y1={y} x2={x(LINE_END)} y2={y} stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="3" strokeLinecap="round" />
        {Array.from({ length: LINE_END + 1 }, (_, n) => (
          <circle key={n} cx={x(n)} cy={y} r={n === start || n === end ? 5 : 2.5} fill={n === start || n === end ? color : "#FFFFFF"} />
        ))}
        {Array.from({ length: Math.ceil(drawn) }, (_, i) => (
          <path key={i} d={`M${x(start + i)} ${y - 5} q${unit / 2} -20 ${unit} 0`} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" opacity={clamp01(drawn - i)} />
        ))}
        <BigText x={x(start)} y={y + 20} size={22} color={color}>{start}</BigText>
        <BigText x={x(end)} y={y + 20} size={22} color={color}>{end}</BigText>
        <Tag x={x((start + end) / 2)} y={y - 36} text={label(end - start)} color={color} scale={0.9 * backOut(since("ways", delay + length, 0.4))} />
      </g>
    );
  };
  return (
    <g>
      <rect x="14" y="10" width="372" height="206" rx="20" fill="#0B1026" opacity={0.86 * since("ways", 0, 0.4)} />
      {row(LAMP.more, 80, 0.6, 2.4, "#7DD3FC")}
      {row(LAMP.start, 178, 4, 1, GOLD)}
    </g>
  );
}

export const STEPPING_STONE_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "line", at: 4.6 } };
