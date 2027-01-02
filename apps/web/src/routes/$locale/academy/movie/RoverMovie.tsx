import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText } from "./props";
import { AliActor, GROUND, PALETTES, sceneClock, SpaceStage } from "./stage";
import { easeInOut, ramp, type MovieCue } from "./timeline";
import { Cave, GOLD, INK } from "./twinCrystalsArt";

// Work in hundredths of a kilometre. Each column adds without carrying.
function route(first: number, second: number) {
  return { first, second, total: first + second, shifted: first / 10 + second };
}
type Route = ReturnType<typeof route>;
const digits = (n: number) => String(n).split("");
const km = (n: number, id: boolean) => (n / 100).toFixed(n % 10 ? 2 : 1).replace(".", id ? "," : ".") + " km";

function roverMovie(out: Route, home: Route): LessonMovie {
  const [one, ten] = digits(out.first);
  const [units, tenths, hundredths] = digits(out.second);
  const [sumOne, sumTen] = digits(out.total);
  const en = (n: number) => km(n, false);
  const id = (n: number) => km(n, true);
  const cues: MovieCue[] = [
    { id: "start", say: {
      en: "Ali here! Let's deliver lamps to the dark caves of Crystalia.",
      id: "Assalamualaikum, aku Ali! Ayo antar lampu ke gua-gua gelap di Planet Kristalia.",
    }, sfx: [{ at: 0.2, kind: "whoosh" }] },
    { id: "first", say: {
      en: `Our rover travels ${en(out.first)} to the crystal bridge.`,
      id: `Rover kita melaju sejauh ${id(out.first)} sampai ke jembatan kristal.`,
    } },
    { id: "second", say: {
      en: `From the bridge, we drive another ${en(out.second)} to the cave.`,
      id: `Dari jembatan, kita menempuh ${id(out.second)} lagi sampai ke gua.`,
    } },
    { id: "error", say: {
      en: `The log says ${en(out.shifted)} in all. That's shorter than the first trip alone!`,
      id: `Kok totalnya cuma ${id(out.shifted)}? Jarak pertama saja lebih jauh!`,
    }, sfx: [{ at: 0.1, kind: "oops" }] },
    { id: "predict", turn: true, say: {
      en: "What do you think the total distance should be?",
      id: "Menurutmu, berapa jarak seluruh perjalanan kita?",
    } },
    { id: "mistake", say: {
      en: "Let's check. The rover lined up the last digits, so it counted tenths as hundredths.",
      id: "Kita cek, yuk! Rover menyejajarkan angka terakhir. Persepuluhan jadi terhitung sebagai perseratusan.",
    } },
    { id: "align", say: {
      en: "How can we line up the decimal points so whole kilometres sit above whole kilometres?",
      id: "Bagaimana caranya agar kedua koma sejajar dan satuan tepat di atas satuan?",
    } },
    { id: "build", turn: true, say: {
      en: `Build ${en(out.first)}. Which digit belongs in the tenths place?`,
      id: `Susun ${id(out.first)}. Angka mana yang mengisi kolom persepuluhan?`,
    } },
    { id: "zero", say: {
      en: `Yes! ${ten} tenths is ${ten}0 hundredths. The extra zero doesn't change the distance.`,
      id: `Betul! ${ten} persepuluhan sama dengan ${ten}0 perseratusan. Tambahan nol itu tidak mengubah jaraknya.`,
    } },
    { id: "hundredths", say: {
      en: `Start on the right. Zero plus ${hundredths} gives us ${hundredths} hundredths.`,
      id: `Mulai dari kanan. Nol ditambah ${hundredths} hasilnya ${hundredths} perseratusan.`,
    } },
    { id: "tenths", say: {
      en: `Next, add ${ten} tenths and ${tenths} tenths. That's ${sumTen} tenths.`,
      id: `Lalu, ${ten} persepuluhan ditambah ${tenths} persepuluhan menjadi ${sumTen} persepuluhan.`,
    } },
    { id: "ones", say: {
      en: `Finally, ${one} plus ${units} makes ${sumOne} whole kilometres. Bring the decimal point straight down.`,
      id: `Terakhir, ${one} ditambah ${units} menjadi ${sumOne} kilometer utuh. Turunkan tanda koma lurus ke bawah.`,
    } },
    { id: "light", say: {
      en: `${en(out.total)}! The log is fixed and the cave lights are on!`,
      id: `${id(out.total)}! Catatan jarak sudah benar. Lampu gua pun menyala!`,
    }, sfx: [{ at: 0.2, kind: "tada" }] },
    { id: "return", say: {
      en: `Let's take a different way home. It's ${en(home.first)} to the lake, then ${en(home.second)} to base.`,
      id: `Kita pulang lewat jalur lain. Jarak ke danau ${id(home.first)}, lalu ${id(home.second)} lagi ke markas.`,
    } },
    { id: "solo", turn: true, say: {
      en: "Your turn to fill in the log. How far is the whole trip home?",
      id: "Sekarang kamu yang mencatat. Berapa total jarak pulang kita?",
    } },
    { id: "check", say: {
      en: `You got it! ${en(home.first)} plus ${en(home.second)} makes ${en(home.total)}.`,
      id: `Tepat sekali! ${id(home.first)} ditambah ${id(home.second)} sama dengan ${id(home.total)}.`,
    } },
    { id: "real", say: {
      en: "Try this on a walk. Add the distance to the park and the distance from there to a shop.",
      id: "Coba saat berjalan kaki. Jumlahkan jarak ke taman dan jarak dari taman ke toko.",
    } },
    { id: "finish", say: {
      en: "To add decimals, line up the decimal points and add each place separately.",
      id: "Saat menjumlahkan desimal, sejajarkan tanda koma lalu jumlahkan tiap kolom sesuai nilai tempatnya.",
    } },
  ];
  return {
    cues, poster: { cue: "second", at: 2 },
    Scene: (props) => <RoverScene {...props} key={props.runs.build} cues={cues} out={out} home={home} />,
  };
}

export const ROVER_MOVIE: LessonMovie = {
  ...roverMovie(route(240, 135), route(320, 146)),
  replays: [roverMovie(route(350, 124), route(230, 154))],
};

function RoverScene(props: MovieSceneProps & { cues: MovieCue[]; out: Route; home: Route }) {
  const { at, calm, wall, view, turn, controls, solve, react, sfx, talking, cues, out, home } = props;
  const { t, i18n } = useTranslation("academy");
  const id = i18n.language.startsWith("id");
  const { X, now, since, hop } = sceneClock(props, cues, view);
  const reached = (cue: string) => at(cue) >= 0;
  const motion = (cue: string, duration: number) => calm ? Number(reached(cue)) : easeInOut(since(cue, 0, duration));
  const returning = reached("return");
  const trip = returning ? home : out;
  const one = String(trip.first)[0]!;
  const ten = String(trip.first)[1]!;
  const last = digits(trip.second)[2]!;
  const [placedAt, setPlacedAt] = useState<number | null>(null);
  const placed = placedAt !== null;
  const building = turn === "build";
  const chart = returning ? reached("check") : reached("mistake");
  const lit = motion("light", 1);
  const drive = motion("first", 3) + motion("second", 3) - motion("return", 4) * 2;
  const answers = [km(trip.total, id), km(trip.shifted, id), km(trip.second, id)];
  const choices = building
    ? placed ? [ten, "0", last] : ["0", one, ten]
    : returning ? answers.reverse() : answers;

  function choose(value: string) {
    if (building && !placed && value === ten) {
      setPlacedAt(wall);
      sfx("zip");
      const prompt = t("movie.rover.fill");
      react(prompt, prompt);
      return;
    }
    if (building ? placed && value === "0" : value === km(trip.total, id)) {
      sfx("tada");
      solve();
      return;
    }
    sfx("oops");
    if (!building) react(value === km(trip.shifted, id) ? t("movie.rover.shifted") : t("movie.rover.skipped"));
    else if (placed) react(value === ten ? t("movie.rover.repeated") : t("movie.rover.copied"));
    else react(value === one ? t("movie.rover.whole") : t("movie.rover.erased"));
  }

  // Keep the rover’s mistake visible until the learner corrects it. A seek
  // before this turn must ignore any placement from a previous attempt.
  const alignment = returning || reached("zero") ? 1
    : !building || placedAt === null ? 0
    : calm ? 1 : easeInOut(ramp(wall - placedAt, 0, 0.55));
  const offset = 76 * (1 - alignment);
  const showSum = returning ? reached("check") : reached("ones");
  const columnCues = ["ones", "tenths", "hundredths"];
  const labels = [t("movie.rover.ones"), t("movie.rover.tenths"), t("movie.rover.hundredths")];
  const travel = 65 + drive * 135;
  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X}>
      <Cave view={view} floor={GROUND} light={0.22 + lit * 0.78} X={X} wall={wall} calm={calm} />
      <AliActor {...{ at, wall, calm, talking, cues, now, X }} jump={hop("light", 2)}
        poses={{ error: { mood: "puzzled" }, align: { right: 100 }, build: { right: 80 }, light: { left: 150, right: 150 } }} />
      <g transform={`translate(${X(265)} 0)`}>
        <rect x="-126" y="50" width="252" height="225" rx="22" fill={INK} stroke="#67e8f9" strokeWidth="3" />
        {!chart ? (
          <>
            {reached("first") && <BigText x={0} y={95} size={33}>{km(trip.first, id)}</BigText>}
            {reached("second") && <BigText x={0} y={151} size={33}>+ {km(trip.second, id)}</BigText>}
            <path d="M-98 185H98" stroke="#67e8f9" strokeWidth="3" />
            {reached("error") && <BigText x={0} y={225} size={32} color={GOLD}>
              {returning ? "?" : `${km(trip.shifted, id)} ?`}
            </BigText>}
          </>
        ) : (
          <>
            <BigText x={0} y={75} size={21} color={GOLD}>{km(trip.first, id)} + {km(trip.second, id)}</BigText>
            {labels.map((label, i) => {
              const x = (i - 1) * 76;
              const active = building ? i === (placed ? 2 : 1) : now === columnCues[i];
              const visible = returning || reached(columnCues[i]!);
              return (
                <g key={label} aria-label={label} transform={`translate(${x} 0)`}>
                  <rect x="-36" y="97" width="72" height="165" rx="9" fill={active ? "#155e75" : "#202c51"}
                    stroke={active ? GOLD : "none"} strokeWidth="3" />
                  <BigText x={0} y={112} size={16} color="#a5f3fc">{["1", "1/10", "1/100"][i]}</BigText>
                  <BigText x={0} y={187} size={32}>{digits(trip.second)[i]}</BigText>
                  {visible && <BigText x={0} y={239} size={34} color={GOLD}>{digits(trip.total)[i]}</BigText>}
                </g>
              );
            })}
            <g transform={`translate(${offset} 0)`}>
              <BigText x={-76} y={146} size={32}>{one}</BigText>
              <BigText x={-38} y={146} size={34} color={GOLD}>{id ? "," : "."}</BigText>
              <BigText x={0} y={146} size={32}>{ten}</BigText>
              {alignment === 1 &&
                <BigText x={76} y={146} size={32}>{building ? "?" : "0"}</BigText>}
            </g>
            <BigText x={-38} y={187} size={34} color={GOLD}>{id ? "," : "."}</BigText>
            {showSum && <BigText x={-38} y={239} size={34} color={GOLD}>{id ? "," : "."}</BigText>}
            <BigText x={-110} y={187} size={22}>+</BigText>
            <path d="M-114 212H114" stroke="white" strokeWidth="3" />
          </>
        )}
      </g>
      <path d="M45 390H355" stroke={INK} strokeWidth="14" strokeLinecap="round" />
      <path d="M45 390H355" stroke={GOLD} strokeWidth="3" strokeDasharray="9 8" />
      <g transform={`translate(${travel} 357) scale(${returning ? -1 : 1} 1)`}>
        <path d="M-32 -13V-44" stroke="#cffafe" strokeWidth="4" />
        <circle cx="-32" cy="-46" r="6" fill={GOLD} />
        <path d="M-26 -9L-17 -38H12L32 -9Z" fill="#164e63" stroke="#a5f3fc" strokeWidth="5" />
        <rect x="-45" y="-12" width="90" height="31" rx="10" fill="#fb923c" stroke={INK} strokeWidth="4" />
        <rect x="29" y="-5" width="14" height="10" rx="4" fill="#fef9c3" />
        {[-27, 0, 27].map(x => <g key={x} transform={`translate(${x} 18) rotate(${travel * 4})`}>
          <circle r="13" fill={INK} stroke="#94a3b8" strokeWidth="2" />
          <path d="M-7 0H7M0 -7V7" stroke="#67e8f9" strokeWidth="4" />
        </g>)}
      </g>
      {showSum && <BigText x={200} y={303} color={GOLD} size={24}>{km(trip.total, id)}</BigText>}
      {controls && turn && createPortal(
        <div className="mx-auto flex max-w-md flex-wrap justify-center gap-2 px-2 pb-2">
          <TapHere buttons={building} />
          {choices.map((value, i) => <button key={i} type="button"
            className="min-h-12 min-w-12 flex-1 cursor-pointer rounded-xl bg-cyan-200 font-extrabold text-slate-950 focus-visible:outline-4 focus-visible:outline-amber-400"
            onClick={() => choose(value)}>{value}</button>)}
        </div>, controls)}
    </SpaceStage>
  );
}
