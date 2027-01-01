import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import {
  CART_Y,
  CRYSTAL_STYLES,
  CrystalCart,
  CrystalMiniIcon,
  CrystalShelf,
  GOLD,
  INK,
  NumberTrack20,
  SkyBoard,
  StarCrystal,
  TenCompareBoard,
  TRACK_Y,
  type CrystalStyle,
  type TrackPin,
} from "./crystalCartArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { easeInOut, type MovieCue } from "./timeline";

type Numbers = {
  /** Cart 1: 4 distinct numbers in 1..19 (one large 1-digit trap + three teen numbers), scrambled. */
  cart1: readonly [number, number, number, number];
  /** Cart 2: 4 distinct numbers in 1..19 (one 1-digit smallest + three teen numbers), scrambled. */
  cart2: readonly [number, number, number, number];
};

/** Fixed tested sets for first play and "Watch again". Answer button positions vary across replays. */
export const CART_NUMBERS: readonly Numbers[] = [
  { cart1: [9, 17, 12, 15], cart2: [14, 8, 19, 11] },
  { cart1: [13, 8, 16, 11], cart2: [18, 12, 7, 15] },
  { cart1: [14, 11, 9, 18], cart2: [6, 15, 12, 17] },
];

const asc = (nums: readonly number[]) => [...nums].sort((a, b) => a - b);
const desc = (nums: readonly number[]) => [...nums].sort((a, b) => b - a);

const listWords = (locale: Locale, nums: readonly number[]) => {
  const words = nums.map((n) => word(locale, n));
  const joiner = locale === "id" ? "dan" : "and";
  return `${words.slice(0, -1).join(", ")}, ${joiner} ${words[words.length - 1]}`;
};

const buildCues = ({ cart1, cart2 }: Numbers, again: boolean): MovieCue[] => {
  const sorted1Desc = desc(cart1);
  const [max1, mid1High, mid1Low, min1] = sorted1Desc as [number, number, number, number];
  const sorted2Asc = asc(cart2);
  const [min2, , , max2] = sorted2Asc as [number, number, number, number];

  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Fresh star crystals arrived for our rocket cart!",
            id: "Halo lagi, ini Ali! Kristal bintang baru tiba untuk gerobak roket kita!",
          }
        : {
            en: "Hi, it's Ali! I'm loading star crystals onto our rocket cart on Terra Pebble.",
            id: "Halo, ini Ali! Aku sedang memuat kristal bintang ke gerobak roket di Planet Kerikil.",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "problem",
      say: {
        en: `Four crystals are tagged ${listWords("en", cart1)}. Load the cart from greatest to smallest!`,
        id: `Empat kristal bertanda ${listWords("id", cart1)}. Muat gerobak dari terbesar ke terkecil!`,
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "track",
      say: {
        en: "Let's roll out the zero-to-twenty track! Smaller sits left, greater sits farther right.",
        id: "Ayo gelar garis bilangan nol sampai dua puluh! Lebih kecil di kiri, lebih besar di kanan.",
      },
      min: 5.6,
      sfx: [{ at: 0.25, kind: "whoosh" }, { at: 2.0, kind: "pop", step: 2 }],
    },
    {
      id: "tenGate",
      say: {
        en: "Look at ten in the middle! One-digit numbers sit before ten. Teen numbers have one ten and sit past ten!",
        id: "Lihat sepuluh di tengah! Bilangan satu angka ada sebelum sepuluh. Bilangan belasan punya satu puluhan, lewat sepuluh!",
      },
      min: 6.2,
      sfx: [{ at: 0.3, kind: "idea" }, { at: 3.1, kind: "pop", step: 4 }],
    },
    {
      id: "trapPause",
      say: {
        en: `Hmm... ${word("en", min1)} looks like a big digit! Think carefully before we pin them on the track.`,
        id: `Hmm... ${word("id", min1)} terlihat seperti angka besar! Pikir dulu sebelum kita pasang di garis bilangan.`,
      },
      min: 5.0,
      sfx: [{ at: 0.2, kind: "pop" }],
    },
    {
      id: "predictGreatest",
      turn: true,
      say: {
        en: `Which crystal has the greatest number: ${listWords("en", cart1)}?`,
        id: `Kristal mana yang bilangannya paling besar: ${listWords("id", cart1)}?`,
      },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "revealTrack",
      say: {
        en: `Yes, ${word("en", max1)}! ${Word("en", min1)} stops before ten, while ${word("en", mid1Low)}, ${word("en", mid1High)}, and ${word("en", max1)} sit past ten. ${Word("en", max1)} is farthest right!`,
        id: `Benar, ${word("id", max1)}! ${Word("id", min1)} berhenti sebelum sepuluh, lalu ${word("id", mid1Low)}, ${word("id", mid1High)}, dan ${word("id", max1)} setelah sepuluh. ${Word("id", max1)} paling kanan!`,
      },
      min: 6.4,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 1.5, kind: "pop", step: 1 }, { at: 2.2, kind: "pop", step: 3 }],
    },
    {
      id: "loadCart",
      turn: true,
      say: {
        en: "Your turn! Load all four crystals from greatest to smallest — start from the right end of the track!",
        id: "Giliranmu! Muat keempat kristal dari terbesar ke terkecil — mulai dari ujung kanan garis bilangan!",
      },
    },
    {
      id: "cartLoaded",
      say: {
        en: `Balanced! ${Word("en", max1)}, ${word("en", mid1High)}, ${word("en", mid1Low)}, and ${word("en", min1)} — greatest to smallest!`,
        id: `Seimbang! ${Word("id", max1)}, ${word("id", mid1High)}, ${word("id", mid1Low)}, lalu ${word("id", min1)} — terbesar ke terkecil!`,
      },
      min: 4.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "secondCart",
      say: {
        en: `One more cart! Four new crystals: ${listWords("en", cart2)}. This time, try without track pins!`,
        id: `Satu gerobak lagi! Empat kristal baru: ${listWords("id", cart2)}. Kali ini coba tanpa tanda di garis bilangan!`,
      },
      min: 5.4,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "aloneSmallest",
      turn: true,
      say: {
        en: "All yours! First, which crystal has the smallest number?",
        id: "Tugasmu sendiri! Pertama, kristal mana yang bilangannya paling kecil?",
      },
    },
    {
      id: "gotSmallest",
      say: {
        en: `Spot on — ${word("en", min2)}! It is the only number before ten, so it sits farthest left.`,
        id: `Tepat — ${word("id", min2)}! Hanya itu yang berada sebelum sepuluh, jadi letaknya paling kiri.`,
      },
      min: 4.6,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "aloneGreatest",
      turn: true,
      say: {
        en: "Now which crystal has the greatest number?",
        id: "Sekarang, kristal mana yang bilangannya paling besar?",
      },
    },
    {
      id: "gotGreatest",
      say: {
        en: `Awesome — ${word("en", max2)}! In order: ${listWords("en", sorted2Asc)}. Smallest on the left, greatest on the right!`,
        id: `Hebat — ${word("id", max2)}! Urutannya: ${listWords("id", sorted2Asc)}. Terkecil di kiri, terbesar di kanan!`,
      },
      min: 5.4,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: "Remember: check the tens first! Past ten beats one-digit numbers, and farther right means greater.",
        id: "Ingat ya: cek puluhannya dulu! Lewat sepuluh selalu lebih besar dari satu angka, dan makin ke kanan makin besar.",
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You use this every day: checking top game scores, house numbers on a street, or the longest ribbon!",
        id: "Kamu memakainya setiap hari: melihat skor tertinggi, nomor rumah di jalan, atau memilih pita terpanjang!",
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.3, kind: "pop", step: 2 }],
    },
    {
      id: "bye",
      say: {
        en: "Our rocket carts are ready to roll! Try finding greatest and smallest numbers on your own. Bye!",
        id: "Gerobak roket kita siap meluncur! Sekarang coba cari bilangan terbesar dan terkecil sendiri, ya. Dadah!",
      },
      min: 4.8,
      sfx: [{ at: 0.3, kind: "tada" }, { at: 1.5, kind: "whoosh" }],
    },
  ];
};

const LOOK_RIGHT = { x: 1, y: 0.25 };
const LOOK_DOWN = { x: 0.7, y: 0.9 };
const LOOK_UP = { x: 0.7, y: -0.7 };

const POSES: Record<string, AliPose> = {
  problem: { right: 130, look: LOOK_RIGHT },
  track: { right: 90, look: LOOK_DOWN },
  tenGate: { right: 140, look: LOOK_UP },
  trapPause: { left: 120, right: 120, mood: "puzzled", look: LOOK_RIGHT },
  predictGreatest: { left: 125, mood: "puzzled", look: LOOK_RIGHT },
  revealTrack: { left: 150, right: 150, mood: "wow", look: LOOK_DOWN },
  loadCart: { right: 120, look: LOOK_RIGHT },
  cartLoaded: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  secondCart: { right: 135, look: LOOK_RIGHT },
  aloneSmallest: { left: 125, mood: "puzzled", look: LOOK_RIGHT },
  gotSmallest: { left: 145, right: 145, mood: "wow", look: LOOK_DOWN },
  aloneGreatest: { left: 125, mood: "puzzled", look: LOOK_RIGHT },
  gotGreatest: { left: 150, right: 150, mood: "wow", look: LOOK_DOWN },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[] };
type LoadState = { run?: number; loaded: number[]; hinted?: boolean; showHand?: boolean };
const NO_TRIES: Tries = { wrong: [] };
const NO_LOAD: LoadState = { loaded: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Four accessible crystal buttons (colour + shape + number, all >= 48x48 px across viewports). */
function CrystalButtons({
  items,
  stylesByValue,
  disabledValues,
  checkedValues = [],
  onPick,
}: {
  items: readonly number[];
  stylesByValue: ReadonlyMap<number, CrystalStyle>;
  disabledValues: readonly number[];
  checkedValues?: readonly number[];
  onPick: (value: number) => void;
}) {
  return (
    <div className="mx-auto grid max-w-xl grid-cols-4 gap-1.5 px-3 pb-3 short:pb-2 short-wide:gap-1">
      {items.map((value) => {
        const done = checkedValues.includes(value);
        const off = done || disabledValues.includes(value);
        const style = stylesByValue.get(value)!;
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onPick(value)}
            className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-1 rounded-2xl px-1.5 text-xl font-extrabold sm:text-2xl ${FOCUS} ${
              done
                ? "border-2 border-emerald-400 bg-emerald-950/90 text-emerald-200"
                : off
                  ? "border-2 border-slate-500 bg-slate-800 text-slate-300"
                  : "bg-[#FDE68A] text-[#111827] hover:bg-white"
            }`}
          >
            {done ? <Check className="h-4 w-4 shrink-0 stroke-[3]" aria-hidden="true" /> : <CrystalMiniIcon style={style} />}
            <span className={off && !done ? "line-through decoration-4" : ""}>{value}</span>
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
  speak,
  controls,
}: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [predictState, setPredictState] = useState(NO_TRIES);
  const [loadState, setLoadState] = useState(NO_LOAD);
  const [smallState, setSmallState] = useState(NO_TRIES);
  const [greatState, setGreatState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { cart1, cart2 } = numbers;
  const sorted1Desc = useMemo(() => desc(cart1), [cart1]);
  const sorted2Desc = useMemo(() => desc(cart2), [cart2]);
  const sorted2Asc = useMemo(() => asc(cart2), [cart2]);
  const max1 = sorted1Desc[0]!;
  const min1 = sorted1Desc[3]!;
  const min2 = sorted2Asc[0]!;
  const max2 = sorted2Asc[3]!;

  const styles1 = useMemo(
    () => new Map<number, CrystalStyle>(cart1.map((v, i) => [v, CRYSTAL_STYLES[i]!])),
    [cart1]
  );
  const styles2 = useMemo(
    () => new Map<number, CrystalStyle>(cart2.map((v, i) => [v, CRYSTAL_STYLES[(i + 1) % 4]!])),
    [cart2]
  );

  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = <T extends { run?: number }>(state: T, id: string, empty: T) => (state.run === runs[id] ? state : empty);
  const predict = mine(predictState, "predictGreatest", NO_TRIES);
  const loading = mine(loadState, "loadCart", NO_LOAD);
  const smallTries = mine(smallState, "aloneSmallest", NO_TRIES);
  const greatTries = mine(greatState, "aloneGreatest", NO_TRIES);

  // --- Challenge 1: predict greatest of cart 1 --------------------------------
  const answerPredict = (value: number) => {
    if (turn !== "predictGreatest" || predict.wrong.includes(value)) return;
    if (value === max1) {
      solve();
      return;
    }
    sfx("oops");
    const hint =
      value < 10
        ? t("movie.crystalCart.singleDigitTrap", { picked: value })
        : t("movie.crystalCart.notGreatestTeen", { picked: value, small: min1 });
    react(hint);
    setPredictState({ run: runs.predictGreatest, wrong: [...predict.wrong, value] });
  };

  // --- Challenge 2: hands-on load cart 1 greatest -> smallest -----------------
  const pickToLoad = (value: number) => {
    if (turn !== "loadCart" || loading.loaded.includes(value)) return;
    const expected = sorted1Desc[loading.loaded.length]!;
    if (value === expected) {
      const nextLoaded = [...loading.loaded, value];
      setLoadState({ run: runs.loadCart, loaded: nextLoaded, hinted: loading.hinted, showHand: false });
      sfx("pop", nextLoaded.length * 2);
      if (nextLoaded.length === 4) {
        solve();
        return;
      }
      if (loading.hinted) {
        react(t("movie.crystalCart.loadedNext", { picked: value, left: 4 - nextLoaded.length }));
      } else {
        speak(String(value));
      }
      return;
    }
    sfx("oops");
    const hint =
      value < 10
        ? t("movie.crystalCart.loadSingleDigitTooEarly", { picked: value })
        : t("movie.crystalCart.loadOrderTeen", { picked: value });
    react(hint);
    setLoadState({ run: runs.loadCart, loaded: loading.loaded, hinted: true, showHand: true });
  };

  // --- Challenge 3a: find smallest of cart 2 alone ----------------------------
  const answerSmallest = (value: number) => {
    if (turn !== "aloneSmallest" || smallTries.wrong.includes(value)) return;
    if (value === min2) {
      solve();
      return;
    }
    sfx("oops");
    const ones = value % 10;
    const hint =
      value === max2
        ? t("movie.crystalCart.swappedGreatestForSmallest", { picked: value })
        : ones < min2
          ? t("movie.crystalCart.teenOnesTrapSmallest", { picked: value, ones })
          : t("movie.crystalCart.notSmallestTeen", { picked: value, ones });
    react(hint);
    setSmallState({ run: runs.aloneSmallest, wrong: [...smallTries.wrong, value] });
  };

  // --- Challenge 3b: find greatest of cart 2 alone ----------------------------
  const answerGreatest = (value: number) => {
    if (turn !== "aloneGreatest" || greatTries.wrong.includes(value)) return;
    if (value === max2) {
      solve();
      return;
    }
    sfx("oops");
    const ones = value % 10;
    const hint =
      value === min2
        ? t("movie.crystalCart.swappedSmallestForGreatest", { picked: value })
        : t("movie.crystalCart.aloneNotGreatestTeen", { picked: value, ones });
    react(hint);
    setGreatState({ run: runs.aloneGreatest, wrong: [...greatTries.wrong, value] });
  };

  // --- Active cart & visual states --------------------------------------------
  const onCart2 = after("secondCart");
  const activeItems = onCart2 ? cart2 : cart1;
  const activeStyles = onCart2 ? styles2 : styles1;

  // Cart contents (never revealed early!)
  const cartLoaded = onCart2
    ? after("gotGreatest")
      ? sorted2Desc
      : []
    : after("cartLoaded")
      ? sorted1Desc
      : turn === "loadCart"
        ? loading.loaded
        : [];
  const cartBalanced = onCart2 ? after("gotGreatest") : after("cartLoaded");
  const rollIn = onCart2 && now === "secondCart" ? (calm ? 0 : (1 - easeInOut(since("secondCart", 0, 0.8))) * 140) : 0;
  const rollOut = now === "bye" ? (calm ? 0 : easeInOut(since("bye", 1.4, 2.2)) * 220) : 0;

  // Track pins: NEVER show unpicked answers before the learner solves!
  const trackPins: TrackPin[] = (() => {
    if (onCart2) {
      if (after("gotGreatest")) {
        return sorted2Asc.map((v) => ({
          value: v,
          style: styles2.get(v)!,
          highlight: v === min2 || v === max2,
          badge: v === max2 ? "greatest" : v === min2 ? "smallest" : undefined,
        }));
      }
      const pins: TrackPin[] = [];
      if (after("gotSmallest")) {
        pins.push({ value: min2, style: styles2.get(min2)!, highlight: true, badge: "smallest" });
      }
      if (turn === "aloneSmallest") {
        for (const w of smallTries.wrong) {
          pins.push({ value: w, style: styles2.get(w)!, muted: true });
        }
      }
      if (turn === "aloneGreatest") {
        for (const w of greatTries.wrong) {
          if (w !== min2) pins.push({ value: w, style: styles2.get(w)!, muted: true });
        }
      }
      return pins;
    }

    if (after("revealTrack")) {
      return desc(cart1)
        .reverse()
        .map((v) => ({
          value: v,
          style: styles1.get(v)!,
          loaded: cartLoaded.includes(v),
          highlight: (now === "revealTrack" && v === max1) || (after("cartLoaded") && (v === max1 || v === min1)),
          badge:
            v === max1 && (now === "revealTrack" || after("cartLoaded"))
              ? "greatest"
              : v === min1 && after("cartLoaded")
                ? "smallest"
                : undefined,
          interactive: turn === "loadCart" && !loading.loaded.includes(v),
        }));
    }

    if (turn === "predictGreatest") {
      return predict.wrong.map((w) => ({ value: w, style: styles1.get(w)!, muted: true }));
    }

    return [];
  })();

  const trackOpacity = after("track") ? show(since("track", 0, 0.4)) : 0;
  const introCursor = now === "track" ? (calm ? 10 : easeInOut(since("track", 0.7, 3.4)) * 20) : undefined;
  const showTenZones =
    now === "tenGate" ||
    now === "trapPause" ||
    now === "predictGreatest" ||
    now === "revealTrack" ||
    now === "gotSmallest" ||
    now === "recap";

  const celebrate =
    hop("revealTrack", 2) + hop("cartLoaded", 2) + hop("gotSmallest", 2) + hop("gotGreatest", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt =
    now === "trapPause" || now === "predictGreatest" || now === "aloneSmallest" || now === "aloneGreatest"
      ? at(now)
      : -1;

  const boardX = X(138);
  const boardY = 14;
  const cartX = X(256) + rollIn + rollOut;

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 356, y: 40, scale: 0.62 }}>
      {/* Ali on the left */}
      <g transform={`translate(${X(54)}, ${276 - celebrate}) scale(0.76)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm ? <PuzzledMarks e={puzzledAt} wall={wall} /> : null}
      </g>

      {/* SkyBoards (teaching cards) */}
      {(now === "tenGate" || now === "trapPause") && (
        <TenCompareBoard
          x={boardX}
          y={boardY}
          alpha={show(since("tenGate", 0, 0.4))}
          title={t("movie.crystalCart.tenGateTitle")}
          leftHead={t("movie.crystalCart.beforeTenHead")}
          leftSub={t("movie.crystalCart.beforeTenSub")}
          rightHead={t("movie.crystalCart.pastTenHead")}
          rightSub={t("movie.crystalCart.pastTenSub")}
        />
      )}

      {now === "revealTrack" && (
        <SkyBoard x={boardX} y={boardY} w={248} h={90} alpha={show(since("revealTrack", 0, 0.4))}>
          <BigText x={boardX + 124} y={boardY + 28} size={14} color="#FDE68A">
            {t("movie.crystalCart.greatestFound", { value: max1 })}
          </BigText>
          <text x={boardX + 124} y={boardY + 62} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#86EFAC">
            {t("movie.crystalCart.tenAndOnes", { value: max1, ones: max1 % 10, small: min1 })}
          </text>
        </SkyBoard>
      )}

      {now === "cartLoaded" && (
        <SkyBoard x={boardX} y={boardY} w={248} h={90} alpha={show(since("cartLoaded", 0, 0.4))}>
          <BigText x={boardX + 124} y={boardY + 28} size={14} color="#FDE68A">
            {t("movie.crystalCart.greatestToSmallest")}
          </BigText>
          <BigText x={boardX + 124} y={boardY + 62} size={19} color="#86EFAC">
            {sorted1Desc.join("  >  ")}
          </BigText>
        </SkyBoard>
      )}

      {now === "gotGreatest" && (
        <SkyBoard x={boardX} y={boardY} w={248} h={90} alpha={show(since("gotGreatest", 0, 0.4))}>
          <BigText x={boardX + 124} y={boardY + 28} size={14} color="#FDE68A">
            {t("movie.crystalCart.smallestToGreatest")}
          </BigText>
          <BigText x={boardX + 124} y={boardY + 62} size={19} color="#67E8F9">
            {sorted2Asc.join("  <  ")}
          </BigText>
        </SkyBoard>
      )}

      {now === "recap" && (
        <SkyBoard x={boardX} y={boardY} w={248} h={94} alpha={show(since("recap", 0, 0.4))}>
          <BigText x={boardX + 124} y={boardY + 26} size={14} color="#FDE68A">
            {t("movie.crystalCart.recapTitle")}
          </BigText>
          <text x={boardX + 124} y={boardY + 54} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#86EFAC">
            {t("movie.crystalCart.recapLine1")}
          </text>
          <text x={boardX + 124} y={boardY + 78} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#7DD3FC">
            {t("movie.crystalCart.recapLine2")}
          </text>
        </SkyBoard>
      )}

      {now === "real" && (
        <SkyBoard x={boardX} y={boardY} w={248} h={94} alpha={show(since("real", 0, 0.4))}>
          <BigText x={boardX + 124} y={boardY + 26} size={14} color="#FDE68A">
            {t("movie.crystalCart.realTitle")}
          </BigText>
          <text x={boardX + 124} y={boardY + 54} textAnchor="middle" fontSize="12" fontWeight="800" fill="#E0E7FF">
            {t("movie.crystalCart.realLine1")}
          </text>
          <text x={boardX + 124} y={boardY + 78} textAnchor="middle" fontSize="12" fontWeight="700" fill="#86EFAC">
            {t("movie.crystalCart.realLine2")}
          </text>
        </SkyBoard>
      )}

      {/* Waiting crystal shelf above cart */}
      {!cartBalanced && (
        <CrystalShelf
          x={cartX}
          y={150}
          items={activeItems}
          stylesByValue={activeStyles}
          hiddenValues={cartLoaded}
          highlightValue={now === "trapPause" ? min1 : undefined}
        />
      )}

      {/* The Crystal Cart */}
      <CrystalCart
        x={cartX}
        y={CART_Y}
        loaded={cartLoaded}
        stylesByValue={activeStyles}
        balanced={cartBalanced}
        orderLabel="→"
        slotLabel={t("movie.crystalCart.slotLabel")}
        greatestTag={t("movie.crystalCart.greatestShort")}
        smallestTag={t("movie.crystalCart.smallestShort")}
      />

      {/* Live status indicator during hands-on loading */}
      {turn === "loadCart" && (
        <g transform={`translate(${X(256)} 88)`}>
          <rect x="-78" y="-14" width="156" height="28" rx="14" fill={INK} stroke={GOLD} strokeWidth="2" />
          <text y="5" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FDE68A" role="status">
            {t("movie.crystalCart.loadedStatus", { count: loading.loaded.length, total: 4 })}
          </text>
        </g>
      )}

      {/* 0..20 Number Track Panel */}
      <NumberTrack20
        X={X}
        opacity={trackOpacity}
        showTenZones={showTenZones}
        cursor={introCursor}
        pins={trackPins}
        smallLabel={t("movie.crystalCart.smaller")}
        greatLabel={t("movie.crystalCart.greater")}
        beforeTenLabel={t("movie.crystalCart.beforeTenZone")}
        pastTenLabel={t("movie.crystalCart.pastTenZone")}
        renderPin={
          turn === "loadCart"
            ? (pin, tx, py) => (
                <g data-testid={`track-pin-${pin.value}`}>
                  <line
                    x1={tx}
                    x2={tx}
                    y1={py + 16}
                    y2={TRACK_Y - 2}
                    stroke={pin.loaded ? "#64748B" : pin.style.fill}
                    strokeWidth="2.2"
                    opacity={pin.loaded ? 0.35 : 0.9}
                  />
                  <circle cx={tx} cy={TRACK_Y} r="4.5" fill={pin.loaded ? "#34D399" : pin.style.fill} stroke={INK} strokeWidth="1.5" />
                  {pin.interactive ? (
                    <SceneButton label={t("movie.crystalCart.crystalPin", { value: pin.value })} onPress={() => pickToLoad(pin.value)}>
                      <rect x={tx - 18} y={py - 22} width="36" height="44" fill="transparent" />
                      <StarCrystal value={pin.value} style={pin.style} x={tx} y={py} scale={0.82} />
                    </SceneButton>
                  ) : (
                    <StarCrystal value={pin.value} style={pin.style} x={tx} y={py} scale={0.78} dim />
                  )}
                </g>
              )
            : undefined
        }
      />

      {/* Gentle hand hint pointing near the right end of the track right after a wrong pick */}
      {turn === "loadCart" && loading.showHand && loading.loaded.length < 4 ? (
        <g transform={`translate(${X(352)} 338) scale(0.62)`}>
          <HintHand x={0} y={0} press={calm ? 0 : (Math.sin(wall * 5) + 1) / 2} />
        </g>
      ) : null}

      {/* Celebrations */}
      {!calm && <Confetti e={at("revealTrack")} x={X(256)} y={170} />}
      {!calm && <Confetti e={at("cartLoaded")} x={X(256)} y={190} />}
      {!calm && <Confetti e={at("gotSmallest")} x={X(160)} y={320} />}
      {!calm && <Confetti e={at("gotGreatest")} x={X(310)} y={320} />}

      {/* Accessible HTML controls below subtitles */}
      {turn === "predictGreatest" &&
        controls &&
        createPortal(
          <CrystalButtons
            items={cart1}
            stylesByValue={styles1}
            disabledValues={predict.wrong}
            onPick={answerPredict}
          />,
          controls
        )}

      {turn === "loadCart" &&
        controls &&
        createPortal(
          <CrystalButtons
            items={cart1}
            stylesByValue={styles1}
            disabledValues={[]}
            checkedValues={loading.loaded}
            onPick={pickToLoad}
          />,
          controls
        )}

      {turn === "aloneSmallest" &&
        controls &&
        createPortal(
          <CrystalButtons
            items={cart2}
            stylesByValue={styles2}
            disabledValues={smallTries.wrong}
            onPick={answerSmallest}
          />,
          controls
        )}

      {turn === "aloneGreatest" &&
        controls &&
        createPortal(
          <CrystalButtons
            items={cart2}
            stylesByValue={styles2}
            disabledValues={greatTries.wrong}
            onPick={answerGreatest}
          />,
          controls
        )}
    </SpaceStage>
  );
}

const makeMovie = (numbers: Numbers, again: boolean): LessonMovie => {
  const version: Version = { numbers, cues: buildCues(numbers, again) };
  return {
    cues: version.cues,
    Scene: (props) => <Scene {...props} version={version} />,
    poster: { cue: "revealTrack", at: 1.5 },
  };
};

export const CRYSTAL_CART_MOVIE: LessonMovie = {
  ...makeMovie(CART_NUMBERS[0]!, false),
  replays: CART_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
