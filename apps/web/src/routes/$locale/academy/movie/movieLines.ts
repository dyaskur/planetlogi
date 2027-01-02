/**
 * Build-time and test-time narration collector for all PlanetLogi Academy movies.
 *
 * IMPORTANT: Never import this file from runtime player components (MoviePlayer,
 * LessonMoviePlayer, LessonMovieSlot, etc.) so none of the line collection logic
 * or eager lesson graph leaks into the student portal's first download.
 */
import i18next, { type i18n } from "i18next";
import type { Locale } from "@planetlogi/i18n";
import enAcademy from "@planetlogi/i18n/locales/en/academy.json";
import idAcademy from "@planetlogi/i18n/locales/id/academy.json";
import { pickText } from "../conceptWalkthroughs";
import {
  AIRPORT_NUMBERS,
  clockText,
  nextHour,
  readHint,
  setHint,
} from "./AirportClockMovie";
import { BIRD_NUMBERS } from "./BirdCountMovie";
import { getCampMovieMeta } from "./CampMovie";
import { CAMP_NUMBERS } from "./CampStickersMovie";
import { formatClock } from "./clockMath";
import { LOCKER_NUMBERS } from "./CodeLockersMovie";
import { CART_NUMBERS } from "./CrystalCartMovie";
import { TRAY_NUMBERS } from "./EggTrayMovie";
import { ENERGY_NUMBERS } from "./EnergyTrayMovie";
import { LINE_NUMBERS } from "./FerryLineMovie";
import { CROWN_NUMBERS } from "./FestivalCrownMovie";
import { FIREFLY_NUMBERS } from "./FirefliesMovie";
import { FOG_NUMBERS } from "./FoggyStarsMovie";
import { CRATE_NUMBERS } from "./GemCratesMovie";
import { MOVIE_LESSONS, type MovieLesson } from "./lessonMovies";
import { BISCUIT_NUMBERS } from "./MoonBiscuitsMovie";
import type { LessonMovie } from "./MoviePlayer";
import { STATION_NUMBERS } from "./NumberStationMovie";
import { ordinalBadge, Word, word } from "./numberWords";
import { CAFE_NUMBERS, guessHint, totalHint as cafeTotalHint } from "./OrbitCafeMovie";
import { HATCH_NUMBERS } from "./RoverHatchMovie";
import { QUEUE_NUMBERS, totalHint as queueTotalHint } from "./ShuttleQueueMovie";
import { NAME_OF } from "./shuttersArt";
import { BEACON_NUMBERS, jumpHint } from "./SignalBeaconsMovie";
import { PANEL_NUMBERS } from "./SolarPanelsMovie";
import { missHint, SHUTTER_SETS } from "./StationShuttersMovie";
import { STONE_NUMBERS } from "./SteppingStonesMovie";
import { longerHint, TOY_NUMBERS } from "./ToySatellitesMovie";
import { TRAIL_NUMBERS } from "./TrailMarkersMovie";
import { TWIN_NUMBERS } from "./TwinCrystalsMovie";
import { verbalizeForSpeech } from "./verbalizeSpeech";
import { ZERO_NUMBERS } from "./ZeroPodsMovie";

export type LineSource = "cue" | "word" | "react" | "react-next" | "speak";

export type CollectedLine = {
  /** Exact string passed to MovieAudio.say() (also shown on screen). */
  text: string;
  /** Verbalized speech string sent to ElevenLabs (may differ for times, math, numbers, units). */
  spoken: string;
  sources: LineSource[];
  versions: number[];
};

export type WordGap = {
  version: number;
  cueId: string;
  index: number;
  text: string;
  spoken: string;
  at: number;
  /** Seconds until the next word in this cue starts, or null for the last word. */
  gapSec: number | null;
};

export type MovieLineCollection = {
  code: MovieLesson;
  locale: Locale;
  versionCount: number;
  lines: CollectedLine[];
  wordGaps: WordGap[];
};

const movieModules = import.meta.glob<{ default: LessonMovie }>(
  "./lessons/*/index.ts",
  { eager: true }
);

function getLessonMovie(code: MovieLesson): LessonMovie {
  const mod = movieModules[`./lessons/${code}/index.ts`];
  if (!mod?.default) {
    throw new Error(`Missing Academy movie module: ${code}`);
  }
  return mod.default;
}

const i18nInstances: Partial<Record<Locale, i18n>> = {};

function translator(locale: Locale) {
  let inst = i18nInstances[locale];
  if (!inst) {
    inst = i18next.createInstance();
    void inst.init({
      lng: locale,
      fallbackLng: locale,
      ns: ["academy"],
      defaultNS: "academy",
      interpolation: { escapeValue: false },
      resources: {
        en: { academy: enAcademy },
        id: { academy: idAcademy },
      },
    });
    i18nInstances[locale] = inst;
  }
  return (key: string, vars?: Record<string, string | number>): string => {
    const out = inst!.t(key, vars ?? {});
    if (out === key) {
      throw new Error(`Missing i18n key for ${locale}: ${key}`);
    }
    return out;
  };
}

class LineCollector {
  private readonly map = new Map<
    string,
    { sources: Set<LineSource>; versions: Set<number> }
  >();

  constructor(private readonly locale: Locale) {}

  add(text: string, source: LineSource, version: number) {
    if (!text) return;
    let entry = this.map.get(text);
    if (!entry) {
      entry = { sources: new Set(), versions: new Set() };
      this.map.set(text, entry);
    }
    entry.sources.add(source);
    entry.versions.add(version);
  }

  react(text: string, version: number, next?: string) {
    this.add(text, "react", version);
    if (next && next !== text) {
      this.add(next, "react-next", version);
    }
  }

  speak(text: string, version: number) {
    this.add(text, "speak", version);
  }

  build(): CollectedLine[] {
    return [...this.map.entries()].map(([text, meta]) => ({
      text,
      spoken: verbalizeForSpeech(text, this.locale),
      sources: [...meta.sources].sort() as LineSource[],
      versions: [...meta.versions].sort((a, b) => a - b),
    }));
  }
}

type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;
type ExtraCollector = (ctx: {
  locale: Locale;
  t: TranslateFn;
  add: LineCollector;
  movie: LessonMovie;
}) => void;

const EXTRA_COLLECTORS: Record<string, ExtraCollector> = {
  "g1-mm-l1": ({ locale, t, add }) => {
    const halfText = (hour: number) =>
      t("movie.airportClock.halfPast", {
        named: locale === "id" ? nextHour(hour) : hour,
      });
    AIRPORT_NUMBERS.forEach(({ example, leaves, town, choices }, v) => {
      // Challenge 1: guess
      for (const value of ["before", "after"] as const) {
        add.react(
          t(`movie.airportClock.guess.${value}`, {
            hour: example,
            next: nextHour(example),
          }),
          v
        );
      }
      // Challenge 2: set (short ∈ 0..23, long ∈ 0..11)
      for (let short = 0; short < 24; short++) {
        for (let long = 0; long < 12; long++) {
          if (long === 6 && short === leaves * 2 + 1) continue;
          const hint = setHint(short, long, leaves);
          add.react(
            t(`movie.airportClock.set.${hint}`, {
              hour: leaves,
              next: nextHour(leaves),
              target: halfText(leaves),
              late: halfText(nextHour(leaves)),
              long,
            }),
            v
          );
        }
      }
      // Challenge 3: read
      for (const choice of choices) {
        if (choice.hour === town.hour && choice.half === town.half) continue;
        const hint = readHint(choice, town);
        add.react(
          t(`movie.airportClock.read.${hint}`, {
            value: clockText(choice),
            hour: choice.hour,
            long: town.half ? 6 : 12,
          }),
          v
        );
      }
    });
  },

  "g1-mm-l2": ({ t, add }) => {
    TOY_NUMBERS.forEach(({ zip, zap, choices, rockets, rocketChoices }, v) => {
      add.react(t("movie.toySatellites.guessHint.same"), v);
      add.react(t("movie.toySatellites.guessHint.fewer"), v);
      for (const key of ["past", "start", "gap", "onTop", "none", "short"]) {
        add.react(t(`movie.toySatellites.lay.${key}`), v);
      }
      for (let count = 1; count <= zap; count++) {
        add.react(t("movie.toySatellites.fits", { count }), v);
        add.speak(String(count), v);
      }
      for (const value of choices) {
        if (value === Math.abs(zip - zap)) continue;
        add.react(
          t(`movie.toySatellites.longer.${longerHint(value, zip, zap)}`, { value }),
          v
        );
      }
      const [a, b] = rockets;
      for (const value of rocketChoices) {
        if (value === Math.abs(a - b)) continue;
        add.react(
          t(`movie.toySatellites.longer.${longerHint(value, a, b)}`, { value }),
          v
        );
      }
    });
  },

  "g1-mm-l3": ({ t, add }) => {
    CAFE_NUMBERS.forEach(({ piles, coins, purse, choices }, v) => {
      const pile0 = piles[0].value * piles[0].count;
      const pile1 = piles[1].value * piles[1].count;
      const rightGuess = pile0 === pile1 ? "same" : pile0 > pile1 ? "first" : "second";
      for (const g of ["first", "same", "second"] as const) {
        if (g === rightGuess) continue;
        add.react(t(`movie.orbitCafe.guess.${guessHint(g, piles)}`), v);
      }

      add.react(t("movie.orbitCafe.pay.biggest"), v);
      const sorted = [...coins].sort((a, b) => b - a);
      let before = 0;
      for (let paid = 0; paid < sorted.length; paid++) {
        const coin = sorted[paid]!;
        if (paid === 0) {
          const line = t("movie.orbitCafe.pay.first");
          add.react(line, v, line);
        } else {
          const line = t("movie.orbitCafe.pay.countOn", { total: before, value: coin });
          add.react(line, v, line);
        }
        for (const step of [1, 5, 10]) {
          const value = before + step;
          if (value === before + coin) continue;
          add.react(
            value === before + 1
              ? t("movie.orbitCafe.pay.asOne", { value: coin })
              : t("movie.orbitCafe.pay.otherCoin", { added: value - before, value: coin }),
            v
          );
        }
        before += coin;
        if (paid + 1 < sorted.length) {
          const nextLine = t("movie.orbitCafe.pay.next", { total: before });
          add.react(nextLine, v, nextLine);
        }
      }

      const purseSum = purse.reduce((s, c) => s + c, 0);
      for (const value of choices) {
        if (value === purseSum) continue;
        add.react(
          t(`movie.orbitCafe.alone.${cafeTotalHint(value, purse)}`, { value }),
          v
        );
      }
    });
  },

  "g1-n10-l1": ({ locale, t, add }) => {
    BIRD_NUMBERS.forEach(({ birds, berries }, v) => {
      add.react(t("movie.birdCount.oneSeed"), v);
      add.react(t("movie.birdCount.allPress"), v);
      add.react(t("movie.birdCount.again"), v);
      add.react(t("movie.birdCount.allChoose"), v);
      add.react(t("movie.birdCount.berryNumberAgain"), v);
      add.react(t("movie.birdCount.berryAgain"), v);
      add.react(t("movie.birdCount.start"), v);
      add.react(t("movie.birdCount.skipped"), v);
      add.react(t("movie.birdCount.looksMore"), v);
      add.react(t("movie.birdCount.looksLess"), v);
      add.react(t("movie.birdCount.together"), v);
      add.react(t("movie.birdCount.tooFew"), v);
      if (berries < 10) {
        add.react(t("movie.birdCount.tooMany"), v);
      }
      const maxSpeak = Math.max(birds, berries);
      for (let n = 1; n <= maxSpeak; n++) {
        add.speak(word(locale, n), v);
      }
    });
  },

  "g1-n10-l2": ({ t, add }) => {
    ZERO_NUMBERS.forEach(({ pods, racks, digits, orbs }, v) => {
      for (const left of racks) {
        if (left === 0) continue;
        add.react(
          left === 1
            ? t("movie.zeroPods.guessOne")
            : t("movie.zeroPods.guessMany", { value: pods }),
          v
        );
      }
      for (const value of digits) {
        if (value === 0) continue;
        add.react(
          value === 1
            ? t("movie.zeroPods.isOne")
            : t("movie.zeroPods.had", { value }),
          v
        );
      }
      add.react(t("movie.zeroPods.inRocket", { value: orbs }), v);
      add.react(t("movie.zeroPods.open"), v);
      add.react(t("movie.zeroPods.oneOrb"), v);
      add.react(t("movie.zeroPods.look"), v);
      add.react(t("movie.zeroPods.placeEmpty"), v);
      for (let left = 1; left < pods; left++) {
        add.react(
          left === 1
            ? t("movie.zeroPods.leftOne")
            : t("movie.zeroPods.left", { value: left }),
          v
        );
      }
    });
  },

  "g1-n10-l3": ({ t, add }) => {
    STONE_NUMBERS.forEach(({ start, guessOptions, alone }, v) => {
      for (const value of guessOptions) {
        if (value === start - 1) continue;
        add.react(
          t(
            value > start
              ? "movie.steppingStones.wrongWayMore"
              : "movie.steppingStones.twoBack",
            { value, start }
          ),
          v
        );
      }
      add.react(t("movie.steppingStones.hopWrongForward"), v);
      add.react(t("movie.steppingStones.hopWrongBack"), v);
      for (let value = alone - 2; value <= alone + 2; value++) {
        if (value !== alone - 1) {
          const key =
            value === alone + 1
              ? "aloneWrongMore"
              : value === alone
                ? "sameStoneLess"
                : value < alone - 1
                  ? "tooFarLess"
                  : "tooFarMoreForLess";
          add.react(t(`movie.steppingStones.${key}`, { value, start: alone }), v);
        }
        if (value !== alone + 1) {
          const key =
            value === alone - 1
              ? "aloneWrongLess"
              : value === alone
                ? "sameStoneMore"
                : value > alone + 1
                  ? "tooFarMore"
                  : "tooFarLessForMore";
          add.react(t(`movie.steppingStones.${key}`, { value, start: alone }), v);
        }
      }
    });
  },

  "g1-n10-l4": ({ locale, t, add }) => {
    LINE_NUMBERS.forEach(({ firstTarget, secondTarget, mysteryTarget, mysteryOptions }, v) => {
      // All 10 cars are clickable in flagFirst and findSecond
      for (let pos = 1; pos <= 10; pos++) {
        if (pos !== firstTarget) {
          add.react(
            t("movie.ferryLine.wrongSpot", {
              picked: ordinalBadge(locale, pos),
              target: ordinalBadge(locale, firstTarget),
            }),
            v
          );
        }
        if (pos !== secondTarget) {
          add.react(
            t(pos < secondTarget ? "movie.ferryLine.tooEarly" : "movie.ferryLine.tooLate", {
              picked: ordinalBadge(locale, pos),
              target: ordinalBadge(locale, secondTarget),
            }),
            v
          );
        }
      }
      for (const pos of mysteryOptions) {
        if (pos === mysteryTarget) continue;
        add.react(
          t("movie.ferryLine.countAgain", {
            picked: ordinalBadge(locale, pos),
            target: ordinalBadge(locale, mysteryTarget),
          }),
          v
        );
      }
      add.react(t("movie.tapYellow"), v);
      add.react(t("movie.ferryLine.tapCar"), v);
    });
  },

  "g1-n10-l5": ({ locale, t, add }) => {
    LOCKER_NUMBERS.forEach(
      ({ first, firstMixup, firstOptions, second, secondOptions, wordTarget, wordOptions }, v) => {
        for (const picked of firstOptions) {
          if (picked === first) continue;
          const key = picked === firstMixup ? "sixSevenMixup" : "wrongKey";
          add.react(
            t(`movie.codeLockers.${key}`, {
              picked,
              pickedWord: word(locale, picked),
              targetWord: word(locale, first),
            }),
            v
          );
        }
        for (const picked of secondOptions) {
          if (picked === second) continue;
          add.react(
            t("movie.codeLockers.wrongKey", {
              picked,
              pickedWord: word(locale, picked),
              targetWord: word(locale, second),
            }),
            v
          );
        }
        for (const picked of wordOptions) {
          if (picked === wordTarget) continue;
          add.react(
            t("movie.codeLockers.wrongWord", {
              pickedWord: Word(locale, picked),
              picked,
              target: wordTarget,
            }),
            v
          );
        }
      }
    );
  },

  "g1-n10-l6": ({ t, add }) => {
    TRAY_NUMBERS.forEach(
      ({ have, need, guessOptions, aloneHave, aloneNeed, aloneOptions }, v) => {
        for (const value of guessOptions) {
          if (value === need) continue;
          const hint =
            value === 10
              ? t("movie.eggTray.addTenMistake", { have })
              : value === have
                ? t("movie.eggTray.sameAsHave", { have })
                : t("movie.eggTray.countOnHint", { have });
          add.react(hint, v);
        }
        for (let next = 1; next < need; next++) {
          add.react(
            String(have + next),
            v,
            t("movie.eggTray.tapAgain", { count: need - next })
          );
        }
        add.speak(String(have + need), v);
        for (const value of aloneOptions) {
          if (value === aloneNeed) continue;
          const hint =
            value === 10
              ? t("movie.eggTray.addTenMistake", { have: aloneHave })
              : t("movie.eggTray.countOnHint", { have: aloneHave });
          add.react(hint, v);
        }
        add.react(t("movie.tapYellow"), v);
        add.react(t("movie.eggTray.tapGreen"), v);
        for (let added = 1; added < need; added++) {
          add.react(
            t("movie.eggTray.tapGreen"),
            v,
            t("movie.eggTray.tapAgain", { count: need - added })
          );
        }
      }
    );
  },

  "g1-n10-l7": ({ t, add }) => {
    FIREFLY_NUMBERS.forEach((n, v) => {
      const rounds = [
        { whole: n.whole, shown: n.shown, hidden: n.hidden, options: n.firstOptions },
        { whole: n.secondWhole, shown: n.secondShown, hidden: n.secondHidden, options: n.secondOptions },
        { whole: n.thirdWhole, shown: n.thirdShown, hidden: n.thirdHidden, options: n.thirdOptions },
      ];
      for (const { whole, shown, hidden, options } of rounds) {
        for (const value of options) {
          if (value === hidden) continue;
          const hint =
            value === shown
              ? t("movie.fireflies.shownMistake", { shown, whole })
              : value === whole
                ? t("movie.fireflies.wholeMistake", { whole, shown })
                : t("movie.fireflies.subtractHint", { whole, shown });
          add.react(hint, v);
        }
      }
      add.react(t("movie.tapYellow"), v);
    });
  },

  "g1-sh-l1": ({ t, add }) => {
    HATCH_NUMBERS.forEach(({ first, patches, second, choices }, v) => {
      for (const sides of patches) {
        if (sides === first) continue;
        const key = sides < first ? "movie.roverHatch.guessTooFew" : "movie.roverHatch.guessTooMany";
        add.react(
          t(key, {
            shape: t(`movie.roverHatch.shapeWords.${sides}`),
            count: sides,
          }),
          v
        );
      }
      add.react(t("movie.roverHatch.startSideTwiceDone"), v);
      add.react(t("movie.roverHatch.startSideTwice"), v);
      add.react(t("movie.roverHatch.allSidesCounted", { count: first }), v);
      for (let num = 2; num < first; num++) {
        add.react(t("movie.roverHatch.sideAlreadyCounted", { num }), v);
      }
      add.react(t("movie.roverHatch.firstSideMarked"), v);
      for (let count = 2; count < first; count++) {
        add.react(t("movie.roverHatch.countedSoFar", { count }), v);
      }
      add.react(t("movie.roverHatch.traceStartFirst"), v);
      for (let count = 1; count < first; count++) {
        add.react(t("movie.roverHatch.traceMoreSides", { count }), v);
      }
      add.react(t("movie.roverHatch.aloneStartTwice"), v);
      add.react(t("movie.roverHatch.aloneAllMarked"), v);
      add.react(t("movie.roverHatch.aloneAlreadyMarked"), v);
      add.react(t("movie.roverHatch.aloneFlagPlaced"), v);
      for (const value of choices) {
        if (value === second) continue;
        const key =
          value === second + 1
            ? "aloneCountedTwice"
            : value === first
              ? "aloneFirstHatch"
              : value < second
                ? "aloneTooFew"
                : "aloneTooMany";
        add.react(t(`movie.roverHatch.${key}`, { value }), v);
      }
    });
  },

  "g1-sh-l2": ({ t, add }) => {
    const text = (k: string, vars?: Record<string, string | number>) =>
      t(`movie.stationShutters.${k}`, vars);
    SHUTTER_SETS.forEach(({ turned, guesses, wanted, last }, v) => {
      const target = turned[0]!.name;
      for (const name of guesses) {
        if (name === target) continue;
        if (target === "triangle") {
          add.react(text("guess.fourSides", { shape: text(`inLine.${name}`) }), v);
        } else {
          add.react(
            text(
              name === "diamond"
                ? "guess.diamond"
                : name === "rectangle"
                  ? "guess.longShort"
                  : "guess.equal"
            ),
            v
          );
        }
      }
      add.react(text("notTurned"), v);
      add.react(text("notYet"), v);
      for (let i = 0; i < turned.length - 1; i++) {
        const closed = text(`closed.${turned[i]!.name}`);
        add.react(closed, v, closed);
        const nextLine = text("nextLine", {
          shape: text(`inLine.${turned[i + 1]!.name}`),
        });
        add.react(nextLine, v, nextLine);
      }
      const wantedName = text(`inLine.${wanted}`);
      add.react(text("alone.none", { shape: wantedName }), v);
      add.react(text("alone.missing", { shape: wantedName }), v);
      for (const win of last) {
        if (NAME_OF[win.shape] === wanted) continue;
        add.react(
          text(`alone.${missHint(win.shape, wanted)}`, { shape: wantedName }),
          v
        );
      }
    });
  },

  "g1-sh-l3": ({ t, add }) => {
    const text = (k: string, vars?: Record<string, string | number>) =>
      t(`movie.shuttleQueue.${k}`, vars);
    const MAX_SIDE = 6;
    QUEUE_NUMBERS.forEach(({ first, guesses, second, choices }, v) => {
      const firstTotal = first.front + first.behind + 1;
      for (const value of guesses) {
        if (value === firstTotal) continue;
        add.react(text(`guess.${queueTotalHint(value, first)}`, { value }), v);
      }
      add.react(text("draw.empty"), v);
      add.react(text("draw.swapped"), v);
      add.react(text("draw.leftOut"), v);
      for (let got = 0; got <= MAX_SIDE; got++) {
        if (got !== first.front) {
          add.react(text("draw.front", { want: first.front, got }), v);
        }
        if (got !== first.behind) {
          add.react(text("draw.behind", { want: first.behind, got }), v);
        }
      }
      const secondTotal = second.front + second.behind + 1;
      for (const value of choices) {
        if (value === secondTotal) continue;
        add.react(text(`alone.${queueTotalHint(value, second)}`, { value }), v);
      }
    });
  },

  "g1-sh-l4": ({ t, add }) => {
    const text = (k: string, vars?: Record<string, string | number>) =>
      t(`movie.signalBeacons.${k}`, vars);
    const SHOWN = 4;
    const MAX_JUMP = 5;
    BEACON_NUMBERS.forEach(({ beacons, guesses, door, choices }, v) => {
      const bTerms = Array.from({ length: SHOWN }, (_, i) => beacons.start + i * beacons.step);
      const bMissing = beacons.start + SHOWN * beacons.step;
      const bFrom = bTerms[SHOWN - 1]!;
      for (const value of guesses) {
        if (value === bMissing) continue;
        add.react(
          text(`hint.${jumpHint(value, beacons)}`, {
            value,
            last: bFrom,
            jump: value - bFrom,
            a: bTerms[0]!,
            b: bTerms[1]!,
          }),
          v
        );
      }
      for (let size = 1; size <= MAX_JUMP; size++) {
        if (size === beacons.step) continue;
        add.react(
          text(size < beacons.step ? "jump.tooSmall" : "jump.tooBig", {
            size,
            a: bTerms[0]!,
            land: bTerms[0]! + size,
            b: bTerms[1]!,
          }),
          v
        );
      }
      const dTerms = Array.from({ length: SHOWN }, (_, i) => door.start + i * door.step);
      const dMissing = door.start + SHOWN * door.step;
      const dFrom = dTerms[SHOWN - 1]!;
      for (const value of choices) {
        if (value === dMissing) continue;
        add.react(
          text(`hint.${jumpHint(value, door, beacons.step)}`, {
            value,
            last: dFrom,
            jump: value - dFrom,
            a: dTerms[0]!,
            b: dTerms[1]!,
          }),
          v
        );
      }
    });
  },

  "g1-sp-l1": ({ t, add }) => {
    const PEEL_TOTAL = 14;
    const PEEL_TARGET = 4;
    const HOP_START = 15;
    const HOP_TAKE = 6;
    const TRACK_MIN = 6;
    const TRACK_MAX = 16;

    add.react(t("movie.stickers.noneGiven"), 0);
    for (let given = 1; given <= PEEL_TOTAL; given++) {
      if (given < PEEL_TARGET) {
        add.react(t("movie.stickers.tooFew", { given, target: PEEL_TARGET }), 0);
      } else if (given > PEEL_TARGET) {
        add.react(
          t("movie.stickers.tooMany", {
            given,
            extra: given - PEEL_TARGET,
            target: PEEL_TARGET,
          }),
          0
        );
      }
    }
    add.react(t("movie.stickers.addedInstead"), 0);
    add.react(t("movie.stickers.countedStart"), 0);
    add.react(t("movie.stickers.hint"), 0);
    add.react(t("movie.stickers.notMoved"), 0);
    add.react(t("movie.stickers.wentForward"), 0);
    add.react(t("movie.stickers.countedStartHop"), 0);
    for (let pos = TRACK_MIN; pos <= TRACK_MAX; pos++) {
      if (pos === HOP_START || pos === HOP_START - HOP_TAKE || pos > HOP_START || pos === HOP_START - (HOP_TAKE - 1)) {
        continue;
      }
      const hops = HOP_START - pos;
      add.react(
        t(hops < HOP_TAKE ? "movie.stickers.tooFewHops" : "movie.stickers.tooManyHops", {
          hops,
          target: HOP_TAKE,
        }),
        0
      );
    }
    for (let n = 0; n <= TRACK_MAX; n++) {
      add.speak(String(n), 0);
    }
  },

  "g1-sp-l2": ({ t, add }) => {
    const tensLabel = (count: number) => t("movie.moonBiscuits.tensUnit", { count });
    const onesLabel = (count: number) => t("movie.moonBiscuits.onesUnit", { count });
    BISCUIT_NUMBERS.forEach((n, v) => {
      const sT = Math.floor(n.start / 10);
      const sO = n.start % 10;
      const eT = Math.floor(n.eat / 10);
      const eO = n.eat % 10;
      const e2T = Math.floor(n.soloEat / 10);
      const e2O = n.soloEat % 10;

      add.react(
        t("movie.moonBiscuits.swappedHint", {
          eatTens: tensLabel(eT),
          eatOnes: onesLabel(eO),
        }),
        v
      );
      add.react(t("movie.moonBiscuits.onlyTensHint", { eatOnes: onesLabel(eO) }), v);
      add.react(t("movie.moonBiscuits.noMoreTens"), v);
      add.react(t("movie.moonBiscuits.noMoreOnes"), v);
      add.react(
        t("movie.moonBiscuits.noneTaken", {
          eatTens: tensLabel(eT),
          eatOnes: onesLabel(eO),
        }),
        v
      );

      for (let tens = 0; tens <= sT; tens++) {
        for (let ones = 0; ones <= sO; ones++) {
          if (tens === 0 && ones === 0) continue;
          if (tens === eT && ones === eO) continue;
          const swappedPick =
            eT !== eO &&
            tens === eO &&
            (ones === eT || tens > eT);
          if (swappedPick) {
            add.react(
              t("movie.moonBiscuits.tookOnesFromTens", {
                pickedTens: tensLabel(tens),
                onesDigit: eO,
                eatTens: tensLabel(eT),
                eatOnes: onesLabel(eO),
              }),
              v
            );
          } else if (tens < eT) {
            add.react(
              t("movie.moonBiscuits.needMoreTens", {
                have: tensLabel(tens),
                need: tensLabel(eT),
              }),
              v
            );
          } else if (tens > eT) {
            add.react(
              t("movie.moonBiscuits.tooManyTens", {
                have: tensLabel(tens),
                need: tensLabel(eT),
              }),
              v
            );
          } else if (ones < eO) {
            add.react(
              t("movie.moonBiscuits.needMoreOnes", {
                have: onesLabel(ones),
                need: onesLabel(eO),
              }),
              v
            );
          } else if (ones > eO) {
            add.react(
              t("movie.moonBiscuits.tooManyOnes", {
                have: onesLabel(ones),
                need: onesLabel(eO),
              }),
              v
            );
          }
        }
      }

      add.react(
        t("movie.moonBiscuits.swappedHint", {
          eatTens: tensLabel(e2T),
          eatOnes: onesLabel(e2O),
        }),
        v
      );
      add.react(t("movie.moonBiscuits.onlyTensHint", { eatOnes: onesLabel(e2O) }), v);
    });
  },

  "g1-sp-l3": ({ t, add }) => {
    const starsUnit = (count: number) => t("movie.foggyStars.starsUnit", { count });
    FOG_NUMBERS.forEach((n, v) => {
      add.react(
        t("movie.foggyStars.addedMistake", {
          total: n.total,
          seen: n.seen,
          sum: n.addedTrap,
        }),
        v
      );
      add.react(
        t("movie.foggyStars.seenMistake", { seen: n.seen, total: n.total }),
        v
      );
      add.react(
        t("movie.foggyStars.tooFar", { current: n.total + 1, total: n.total }),
        v
      );
      add.react(
        t("movie.foggyStars.atStart", { seen: n.seen, total: n.total }),
        v
      );
      for (let added = 1; added < n.hidden; added++) {
        add.react(
          t("movie.foggyStars.keepCounting", {
            current: n.seen + added,
            added: starsUnit(added),
            total: n.total,
          }),
          v
        );
      }
      add.react(
        t("movie.foggyStars.addedMistake", {
          total: n.soloTotal,
          seen: n.soloSeen,
          sum: n.soloAddedTrap,
        }),
        v
      );
      add.react(
        t("movie.foggyStars.seenMistake", {
          seen: n.soloSeen,
          total: n.soloTotal,
        }),
        v
      );
    });
  },

  "g1-sp-l4": ({ t, add }) => {
    const stickersUnit = (count: number) => t("movie.campStickers.stickersUnit", { count });
    const moreStickers = (count: number) => t("movie.campStickers.moreStickers", { count });
    CAMP_NUMBERS.forEach((n, v) => {
      add.react(
        t("movie.campStickers.givenMistake", { give: n.give, start: n.start }),
        v
      );
      add.react(
        t("movie.campStickers.startMistake", { start: n.start, give: n.give }),
        v
      );
      add.react(t("movie.campStickers.noneLeft", { give: n.give }), v);
      add.react(t("movie.campStickers.nonePeeled", { give: n.give }), v);
      for (let peeled = 1; peeled < n.give; peeled++) {
        add.react(
          t("movie.campStickers.peelMore", {
            have: stickersUnit(peeled),
            more: moreStickers(n.give - peeled),
            need: n.give,
          }),
          v
        );
      }
      for (let peeled = n.give + 1; peeled <= n.start; peeled++) {
        add.react(
          t("movie.campStickers.peelTooMany", {
            have: stickersUnit(peeled),
            extra: stickersUnit(peeled - n.give),
            need: n.give,
          }),
          v
        );
      }
      add.react(
        t("movie.campStickers.givenMistake", {
          give: n.soloGive,
          start: n.soloStart,
        }),
        v
      );
      add.react(
        t("movie.campStickers.startMistake", {
          start: n.soloStart,
          give: n.soloGive,
        }),
        v
      );
    });
  },

  "g1-sp-l5": ({ t, add }) => {
    STATION_NUMBERS.forEach((n, v) => {
      add.react(
        t("movie.numberStation.smallFirstMistake", { a: n.a, whole: n.whole }),
        v
      );
      add.react(
        t("movie.numberStation.wrongWholeMistake", { b: n.b, a: n.a, whole: n.whole }),
        v
      );
      for (const picked of [n.a, n.b]) {
        add.react(
          t("movie.numberStation.startWithWhole", { picked, whole: n.whole }),
          v
        );
      }
      add.react(
        t("movie.numberStation.wholeAlreadyFirst", { whole: n.whole, b: n.b }),
        v
      );
      add.react(
        t("movie.numberStation.alreadyUsedTrain3", { whole: n.whole, a: n.a, b: n.b }),
        v
      );
      add.react(
        t("movie.numberStation.checkWithAdd", { b: n.b, whole: n.whole }),
        v
      );
      add.react(
        t("movie.numberStation.soloPartMistake", { a: n.soloA, whole: n.soloWhole }),
        v
      );
      add.react(
        t("movie.numberStation.soloWholeMistake", { a: n.soloA, whole: n.soloWhole }),
        v
      );
    });
  },

  "g1-wn-l1": ({ t, add }) => {
    const LAST_DOOR = 19;
    add.react(t("movie.lift.quick", { start: 13, count: 5 }), 0, t("movie.lift.goUp"));
    add.react(t("movie.lift.slow", { start: 5, count: 13 }), 0, t("movie.lift.goUp"));
    const which = t("movie.lift.whichStart");
    add.react(which, 0, which);
    const open7 = t("movie.lift.pressOpen", { floor: 7 });
    add.react(open7, 0, open7);

    // Rides where open() can fail: ride (7 + 5 = 12), choose (13 + 5 = 18), choose (5 + 13 = 18)
    const failableRides = [
      { start: 7, need: 5, total: 12 },
      { start: 13, need: 5, total: 18 },
      { start: 5, need: 13, total: 18 },
    ];
    for (const { start, need, total } of failableRides) {
      add.react(t("movie.lift.notMoved", { start }), 0);
      add.react(t("movie.lift.startNotCounted", { start }), 0);
      for (let pos = start + 1; pos <= LAST_DOOR; pos++) {
        const climbed = pos - start;
        if (pos === total || climbed === need - 1) continue;
        if (climbed > need) {
          add.react(t("movie.lift.tooFar", { count: climbed - need, start, need }), 0);
        } else {
          add.react(t("movie.lift.tooFew", { count: climbed, start, need }), 0);
        }
      }
      if (need > start) {
        add.react(t("movie.lift.switchStart", { big: 13, count: 5 }), 0);
      } else {
        add.react(t("movie.lift.countArrows", { need }), 0);
      }
    }
    for (let pos = 4; pos <= LAST_DOOR; pos++) {
      add.speak(String(pos), 0);
    }
  },

  "g1-wn-l2": ({ t, add }) => {
    const TARGET = 35;
    add.react(t("movie.starRocks.not42"), 0);
    add.react(t("movie.starRocks.not6"), 0);
    add.react(t("movie.starRocks.fullRocket"), 0);
    add.react(t("movie.starRocks.bundled"), 0);
    for (let total = 0; total <= 69; total++) {
      add.speak(String(total), 0);
      if (total === TARGET) continue;
      add.react(
        t(total < TARGET ? "movie.starRocks.tooFew" : "movie.starRocks.tooMany", {
          total,
          target: TARGET,
        }),
        0
      );
    }
  },

  "g1-wn-l3": ({ t, add }) => {
    TRAIL_NUMBERS.forEach((n, v) => {
      for (const value of n.predictOptions) {
        if (value === n.anchor - 1) continue;
        add.react(
          t(
            value > n.anchor
              ? "movie.trailMarkers.predictSwapped"
              : "movie.trailMarkers.predictTwoBack",
            { value, anchor: n.anchor }
          ),
          v
        );
      }
      const placed = n.firstPlace === "before" ? n.anchor - 1 : n.anchor + 1;
      const next = n.firstPlace === "before" ? n.anchor + 1 : n.anchor - 1;
      const prompt = t("movie.trailMarkers.nextMarker", {
        placed,
        next,
        anchor: n.anchor,
      });
      add.react(prompt, v, prompt);
      add.react(
        t("movie.trailMarkers.placeBeforeWrong", {
          marker: n.anchor - 1,
          anchor: n.anchor,
        }),
        v
      );
      add.react(
        t("movie.trailMarkers.placeAfterWrong", {
          marker: n.anchor + 1,
          anchor: n.anchor,
        }),
        v
      );
      for (const value of n.aloneAfterOptions) {
        if (value === n.alone + 1) continue;
        const key =
          value === n.alone - 1
            ? "aloneAfterSwapped"
            : value === n.alone
              ? "aloneAfterSame"
              : "aloneAfterTooFar";
        add.react(t(`movie.trailMarkers.${key}`, { value, anchor: n.alone }), v);
      }
      for (const value of n.aloneBeforeOptions) {
        if (value === n.alone - 1) continue;
        const key =
          value === n.alone + 1
            ? "aloneBeforeSwapped"
            : value === n.alone
              ? "aloneBeforeSame"
              : "aloneBeforeTooFar";
        add.react(t(`movie.trailMarkers.${key}`, { value, anchor: n.alone }), v);
      }
    });
  },

  "g1-wn-l4": ({ t, add }) => {
    CART_NUMBERS.forEach(({ cart1, cart2 }, v) => {
      const max1 = Math.max(...cart1);
      const min1 = Math.min(...cart1);
      for (const picked of cart1) {
        if (picked === max1) continue;
        add.react(
          picked < 10
            ? t("movie.crystalCart.singleDigitTrap", { picked })
            : t("movie.crystalCart.notGreatestTeen", { picked, small: min1 }),
          v
        );
      }
      const sorted1 = [...cart1].sort((a, b) => b - a);
      for (let i = 0; i < sorted1.length - 1; i++) {
        const expected = sorted1[i]!;
        add.speak(String(expected), v);
        add.react(
          t("movie.crystalCart.loadedNext", { picked: expected, left: 3 - i }),
          v
        );
        for (let j = i + 1; j < sorted1.length; j++) {
          const picked = sorted1[j]!;
          add.react(
            picked < 10
              ? t("movie.crystalCart.loadSingleDigitTooEarly", { picked })
              : t("movie.crystalCart.loadOrderTeen", { picked }),
            v
          );
        }
      }
      const min2 = Math.min(...cart2);
      const max2 = Math.max(...cart2);
      for (const picked of cart2) {
        if (picked !== min2) {
          add.react(
            picked === max2
              ? t("movie.crystalCart.swappedGreatestForSmallest", { picked })
              : t("movie.crystalCart.teenOnesTrapSmallest", {
                  picked,
                  ones: picked % 10,
                }),
            v
          );
        }
        if (picked !== max2) {
          add.react(
            picked === min2
              ? t("movie.crystalCart.swappedSmallestForGreatest", { picked })
              : t("movie.crystalCart.aloneNotGreatestTeen", {
                  picked,
                  ones: picked % 10,
                }),
            v
          );
        }
      }
    });
  },

  "g1-wn-l5": ({ t, add }) => {
    CRATE_NUMBERS.forEach((n, v) => {
      const [m0, m1] = n.first.makeTen;
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          if ((i === m0 && j === m1) || (i === m1 && j === m0)) continue;
          const a = n.first.crates[i]!;
          const b = n.first.crates[j]!;
          const sum = a + b;
          add.react(
            t(sum > 10 ? "movie.gemCrates.pairTooBig" : "movie.gemCrates.pairTooSmall", {
              a,
              b,
              sum,
            }),
            v
          );
        }
      }
      const firstExtra = n.first.crates[n.first.third]!;
      add.react(t("movie.gemCrates.forgotThirdHandsOn", { extra: firstExtra }), v);
      for (let next = 1; next < firstExtra; next++) {
        add.speak(String(10 + next), v);
        add.react(
          t("movie.gemCrates.addedProgress", {
            total: 10 + next,
            left: firstExtra - next,
          }),
          v
        );
        add.react(
          t("movie.gemCrates.stillInThirdCrate", {
            total: 10 + next,
            left: firstExtra - next,
          }),
          v
        );
      }
      const [s0, s1] = n.second.makeTen;
      const secondExtra = n.second.crates[n.second.third]!;
      const [d0, d1] = n.twoCrateDistractor.pair;
      add.react(
        t("movie.gemCrates.forgotThirdAlone", {
          a: n.second.crates[s0]!,
          b: n.second.crates[s1]!,
          extra: secondExtra,
        }),
        v
      );
      add.react(
        t("movie.gemCrates.forgotOtherCrate", {
          value: n.twoCrateDistractor.sum,
          a: n.second.crates[d0]!,
          b: n.second.crates[d1]!,
          missed: n.second.crates[n.twoCrateDistractor.missed]!,
        }),
        v
      );
    });
  },

  "g1-wn-l6": ({ t, add }) => {
    PANEL_NUMBERS.forEach((n, v) => {
      const aT = Math.floor(n.firstA / 10);
      const aO = n.firstA % 10;
      const bT = Math.floor(n.firstB / 10);
      const bO = n.firstB % 10;
      for (const picked of n.predictOptions) {
        if (picked === n.firstSum) continue;
        const key = picked === n.firstCross ? "crossMistake" : "allOnesMistake";
        add.react(
          t(`movie.solarPanels.${key}`, { picked, aT, bT, aO, bO }),
          v
        );
      }
      add.react(t("movie.solarPanels.tensIntoOnesMistake"), v);
      add.react(t("movie.solarPanels.onesIntoTensMistake"), v);
      for (let nt = 1; nt < bT; nt++) {
        add.speak(t("movie.solarPanels.speakTens", { count: aT + nt }), v);
      }
      add.react(
        t("movie.solarPanels.tensStacked", { aT, bT, sumT: aT + bT }),
        v,
        t("movie.solarPanels.nowStackOnes", { bO })
      );
      for (let no = 1; no < bO; no++) {
        add.speak(t("movie.solarPanels.speakOnes", { count: aO + no }), v);
      }
      const saT = Math.floor(n.aloneA / 10);
      const saO = n.aloneA % 10;
      const sbT = Math.floor(n.aloneB / 10);
      const sbO = n.aloneB % 10;
      for (const picked of n.aloneOptions) {
        if (picked === n.aloneSum) continue;
        if (picked === n.aloneCross) {
          add.react(
            t("movie.solarPanels.crossMistake", {
              picked,
              aT: saT,
              bT: sbT,
              aO: saO,
              bO: sbO,
            }),
            v
          );
        } else {
          add.react(
            t("movie.solarPanels.swappedMistake", {
              picked,
              sumT: saT + sbT,
              sumO: saO + sbO,
            }),
            v
          );
        }
      }
    });
  },

  "g1-wn-l7": ({ t, add }) => {
    ENERGY_NUMBERS.forEach((n, v) => {
      add.react(t("movie.energyTray.allCellsOverflow", { a: n.a, b: n.b }), v);
      add.react(t("movie.energyTray.recountTrayMistake", { a: n.a }), v);
      for (let next = 1; next <= n.need; next++) {
        add.speak(String(n.a + next), v);
      }
      add.react(
        t("movie.energyTray.forgotToSplit", {
          value: 10 + n.b,
          b: n.b,
          need: n.need,
          left: n.left,
        }),
        v
      );
      add.react(t("movie.energyTray.countFromOneSlip", { left: n.left }), v);
      add.react(
        t("movie.energyTray.aloneForgotSplit", {
          value: 10 + n.aloneB,
          a: n.aloneA,
          b: n.aloneB,
        }),
        v
      );
      add.react(t("movie.energyTray.aloneCountSlip", { a: n.aloneA }), v);
    });
  },

  "g2-bm-l1": ({ t, add }) => {
    add.react(t("movie.barModel.wrongShorter"), 0);
    add.react(t("movie.barModel.wrongSub"), 0);
    add.react(t("movie.barModel.subtractedFinal"), 0);
    add.react(t("movie.barModel.onlyRinaFinal"), 0);
  },

  "g2-tm-l1": ({ t, add }) => {
    const NINE = 9 * 60;
    const FUEL_START = NINE + 10;
    const FUEL_END = NINE + 35;
    const LAUNCH_WAIT = 15;
    for (let m = 0; m < 60; m += 5) {
      const shown = NINE + m;
      if (shown === FUEL_START) continue;
      add.react(
        t("movie.clock.notYet", {
          time: formatClock(shown),
          target: formatClock(FUEL_START),
        }),
        0
      );
    }
    add.react(t("movie.clock.not35"), 0);
    add.react(t("movie.clock.not5"), 0);
    add.react(t("movie.clock.notMoved", { time: formatClock(FUEL_END) }), 0);
    add.react(t("movie.clock.earlier", { time: formatClock(FUEL_END) }), 0);
    // Pointer drags can reach every positive multiple of 5 up to 360 except 15 + 60k (which snap to 09:50)
    for (let passed = 5; passed <= 360; passed += 5) {
      if (passed % 60 === 15) continue;
      add.react(t("movie.clock.passed", { count: passed, target: LAUNCH_WAIT }), 0);
    }
  },

  "g3-ap-l1": ({ t, add }) => {
    const NEEDED = 24;
    add.react(t("movie.panel.samePanel"), 0);
    add.react(t("movie.panel.turnedPanel"), 0);
    add.react(t("movie.panel.hint", { width: 4, area: NEEDED }), 0);
    add.react(t("movie.panel.hint", { width: 3, area: NEEDED }), 0);
    for (let length = 1; length <= 8; length++) {
      for (let width = 1; width <= 6; width++) {
        const area = length * width;
        if (area === NEEDED) continue;
        add.react(
          t(area < NEEDED ? "movie.panel.tooSmall" : "movie.panel.tooBig", {
            length,
            width,
            area,
            target: NEEDED,
          }),
          0
        );
      }
    }
    add.react(t("movie.panel.thatIsArea"), 0);
    add.react(t("movie.panel.onlyTwoSides"), 0);
  },

  "g3-md-l1": ({ t, add }) => {
    const CH1_SIZE = 5;
    const CH3_TOTAL = 19;
    const CH3_SIZE = 6;
    add.react(t("movie.crystals.notEnoughForBox", { left: 2, size: CH1_SIZE }), 0);
    add.react(t("movie.crystals.nonePacked"), 0);
    add.react(t("movie.crystals.canPackMore", { left: 12, size: CH1_SIZE }), 0);
    add.react(t("movie.crystals.canPackMore", { left: 7, size: CH1_SIZE }), 0);
    add.react(t("movie.crystals.remTooBig"), 0);
    add.react(t("movie.crystals.thatIsBoxes"), 0);
    add.react(t("movie.crystals.hint19"), 0);
    add.react(t("movie.crystals.swapped"), 0);

    for (let boxes = 0; boxes <= 6; boxes++) {
      for (let rem = 0; rem <= 9; rem++) {
        const total = boxes * CH3_SIZE + rem;
        if (boxes === 3 && rem === 1) continue;
        if (boxes === 1 && rem === 3) continue;
        if (total === CH3_TOTAL && rem >= CH3_SIZE) {
          add.react(
            t("movie.crystals.remNotSmaller", {
              boxes,
              rem,
              size: CH3_SIZE,
              target: CH3_TOTAL,
            }),
            0
          );
        } else if (total < CH3_TOTAL) {
          add.react(
            t("movie.crystals.tooFewTotal", {
              boxes,
              rem,
              total,
              target: CH3_TOTAL,
              size: CH3_SIZE,
            }),
            0
          );
        } else if (total > CH3_TOTAL) {
          add.react(
            t("movie.crystals.tooManyTotal", {
              boxes,
              rem,
              total,
              target: CH3_TOTAL,
              size: CH3_SIZE,
            }),
            0
          );
        }
      }
    }
    for (let n = 0; n <= 3; n++) {
      add.speak(String(n), 0);
    }
  },

  "g4-dec-l1": ({ t, add, movie }) => {
    const versionCount = 1 + (movie.replays?.length ?? 0);
    for (let v = 0; v < versionCount; v++) {
      const fill = t("movie.rover.fill");
      add.react(fill, v, fill);
      for (const key of ["shifted", "skipped", "repeated", "copied", "whole", "erased"]) {
        add.react(t(`movie.rover.${key}`), v);
      }
    }
  },

  "g4-fm-l1": ({ t, add }) => {
    const multiples = (step: number, upTo: number) =>
      Array.from({ length: Math.floor(upTo / step) }, (_, i) => (i + 1) * step);
    const doorHint = (
      { a: green, b: purple, match }: { a: number; b: number; match: number },
      value: number,
      misses: number
    ) => {
      if (value === 0) return "zero";
      if (value % match === 0) return "earlier";
      if (misses % 3 === 0) return "search";
      if (value === green + purple) return "added";
      if (value < purple) return "tooSoon";
      if (value % green === 0) return "notPurple";
      if (value % purple === 0) return "notGreen";
      return "neither";
    };

    TWIN_NUMBERS.forEach(({ first, second, choices }, v) => {
      for (const value of choices) {
        if (value === first.match) continue;
        add.react(
          value === first.a + first.b
            ? t("movie.twins.notSum", { value, one: first.a, two: 2 * first.a })
            : t("movie.twins.notProduct"),
          v
        );
      }
      // Tracks: red ∈ {0, a, ..., match+a}, blue ∈ {0, b, ..., match}
      const end = first.match + first.a;
      add.react(t("movie.twins.stepBack"), v);
      for (let blueAt = 0; blueAt < first.match; blueAt += first.b) {
        add.react(t("movie.twins.tooFar", { red: end, blue: blueAt }), v);
      }
      for (let r = 0; r <= end; r += first.a) {
        add.react(t("movie.twins.nowAt", { name: t("movie.twins.red"), value: r }), v);
        if (r <= first.match) add.speak(String(r), v);
      }
      for (let b = 0; b <= first.match; b += first.b) {
        add.react(t("movie.twins.nowAt", { name: t("movie.twins.blue"), value: b }), v);
        add.speak(String(b), v);
      }
      // Door 2 keypad: empty or 0..99
      add.react(t("movie.twins.empty"), v);
      const searched = Math.ceil(second.b / second.a) * second.a;
      const steps = (step: number) => t(`movie.twins.steps.${step}`);
      for (let value = 0; value <= 99; value++) {
        if (value === second.match) continue;
        for (const misses of [1, 3]) {
          add.react(
            t(`movie.twins.door.${doorHint(second, value, misses)}`, {
              value,
              a: second.a,
              b: second.b,
              inA: steps(second.a),
              inB: steps(second.b),
              greens: multiples(second.a, searched).join(", "),
            }),
            v
          );
        }
      }
    });
  },

  "g5-rv-l1": ({ t, add }) => {
    const lanternHint = (
      { parts: [red, green], all, one }: { parts: readonly [number, number]; all: number; one: number },
      value: number,
      misses: number
    ) => {
      if (value > all) return "tooMany";
      if (value === all) return "all";
      if (misses % 3 === 0) return "steps";
      if (value === all / 2) return "half";
      if (value === all / red) return "redOnly";
      if (value === one) return "oneUnit";
      if (value === red + green) return "unitCount";
      if (value === green * one) return "green";
      return "other";
    };

    CROWN_NUMBERS.forEach(({ crown, lanterns, guesses }, v) => {
      const [blue, gold] = crown.parts;
      const units = blue + gold;
      const half = crown.all / 2;
      for (const value of guesses) {
        if (value === crown.one) continue;
        const key =
          value === half
            ? "notHalf"
            : value === crown.all / blue
              ? "notBlueOnly"
              : "notGoldOnly";
        add.react(
          t(`movie.crown.${key}`, {
            value,
            all: crown.all,
            units: crown.all / value,
            rest: units - 2,
          }),
          v
        );
      }
      add.react(t("movie.crown.trayEmpty"), v);
      for (let each = 0; each < crown.one; each++) {
        const left = crown.all - each * units;
        add.react(t("movie.crown.stillLeft", { left }), v);
        const next = each + 1;
        add.speak(String(next), v);
        add.react(t("movie.crown.nowLeft", { count: next, left: left - units }), v);
      }
      add.react(t("movie.crown.empty"), v);
      const [red, green] = lanterns.parts;
      const lanternUnits = red + green;
      const redAnswer = red * lanterns.one;
      for (let value = 0; value <= 99; value++) {
        if (value === redAnswer) continue;
        for (const misses of [1, 3]) {
          add.react(
            t(`movie.crown.lantern.${lanternHint(lanterns, value, misses)}`, {
              value,
              all: lanterns.all,
              red,
              green,
              units: lanternUnits,
            }),
            v
          );
        }
      }
    });
  },
};

function collectCampMovieLines(
  movie: LessonMovie,
  t: TranslateFn,
  add: LineCollector
): boolean {
  const meta = getCampMovieMeta(movie);
  if (!meta) return false;
  meta.models.forEach((model, v) => {
    for (const quiz of [model.predict, model.alone]) {
      for (const opt of quiz.options) {
        if (opt === quiz.answer) continue;
        add.react(t(`movie.${meta.ns}.${quiz.hint(opt)}`), v);
      }
    }
    model.moves.forEach((expected, step) => {
      for (const action of model.actions) {
        if (action === expected) continue;
        add.react(t(`movie.${meta.ns}.${model.mistake(step, action)}`), v);
      }
    });
  });
  return true;
}

export function collectMovieLines(code: MovieLesson, locale: Locale): MovieLineCollection {
  const movie = getLessonMovie(code);
  const versions = [movie, ...(movie.replays ?? [])];
  const add = new LineCollector(locale);
  const wordGaps: WordGap[] = [];

  versions.forEach((version, vi) => {
    for (const cue of version.cues) {
      if (cue.words) {
        cue.words.forEach((w, idx) => {
          const text = pickText(w.say, locale);
          add.add(text, "word", vi);
          const nextAt = idx + 1 < cue.words!.length ? cue.words![idx + 1]!.at : null;
          wordGaps.push({
            version: vi,
            cueId: cue.id,
            index: idx,
            text,
            spoken: verbalizeForSpeech(text, locale),
            at: w.at,
            gapSec: nextAt !== null ? Number((nextAt - w.at).toFixed(3)) : null,
          });
        });
      } else {
        add.add(pickText(cue.say, locale), "cue", vi);
      }
    }
  });

  const t = translator(locale);
  if (!collectCampMovieLines(movie, t, add)) {
    const extra = EXTRA_COLLECTORS[code];
    if (!extra) {
      throw new Error(
        `No hint/count collector registered for movie "${code}". Add it to EXTRA_COLLECTORS in movieLines.ts.`
      );
    }
    extra({ locale, t, add, movie });
  }

  return {
    code,
    locale,
    versionCount: versions.length,
    lines: add.build(),
    wordGaps,
  };
}

export function collectAllMovies(
  locales: readonly Locale[] = ["id", "en"],
  codes: readonly MovieLesson[] = MOVIE_LESSONS
): MovieLineCollection[] {
  const results: MovieLineCollection[] = [];
  for (const locale of locales) {
    for (const code of codes) {
      results.push(collectMovieLines(code, locale));
    }
  }
  return results;
}

export { MOVIE_LESSONS };
