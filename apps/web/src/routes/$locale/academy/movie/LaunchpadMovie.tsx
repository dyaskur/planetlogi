import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Bridge, Deck, Visitor } from "./launchpadArt";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { AliActor, PALETTES, Rocket, sceneClock, SpaceStage } from "./stage";
import { bounce, easeInOut, lerp, ramp, type MovieCue } from "./timeline";

type Flight = { first: number; solo: number; guesses: number[]; answers: number[] };
const flights: Flight[] = [
  { first: 7, solo: 9, guesses: [6, 7, 8], answers: [10, 8, 9] },
  { first: 5, solo: 6, guesses: [5, 6, 4], answers: [7, 6, 5] },
];

function script({ first, solo }: Flight): MovieCue[] {
  return [
    {
      id: "hello",
      say: { en: "Hi, I'm Ali! My first rocket is ready on Terra Pebble.", id: "Hai, aku Ali! Roket pertamaku sudah siap di Planet Kerikil." },
    },
    {
      id: "land",
      say: { en: "Plop! Stars on the launchpad! I need to count my passengers.", id: "Pluk! Ada bintang di landasan! Aku harus menghitung penumpangku." },
      sfx: [{ at: 0.6, kind: "whoosh" }, { at: 1.8, kind: "thud" }],
    },
    {
      id: "bow",
      say: { en: "I'll start with the star in a bow. Watch my finger!", id: "Aku mulai dari bintang berpita. Perhatikan jariku, ya!" },
    },
    // A separate cue per visit keeps the finger and subtitle together even with slow speech.
    ...Array.from({ length: first + 1 }, (_, i): MovieCue => ({
      id: `visit${i}`,
      say: { en: String(i + 1), id: String(i + 1) },
      min: 1.25,
      sfx: [{ at: 0.1, kind: "pop", step: i }],
    })),
    {
      id: "doubt",
      say: { en: `I got ${first + 1}. Wait, that bow looks familiar!`, id: `Ada ${first + 1}. Eh, rasanya aku sudah melihat pita itu!` },
    },
    {
      id: "predict",
      turn: true,
      say: { en: "What do you think? How many stars are on the pad?", id: "Coba tebak! Ada berapa bintang di landasan?" },
    },
    {
      id: "mistake",
      say: { en: "I counted the bow at the start and at the end. That's the same star!", id: "Bintang berpita kuhitung di awal dan di akhir. Itu bintang yang sama!" },
      sfx: [{ at: 0.2, kind: "oops" }],
    },
    {
      id: "plan",
      say: { en: "Let's check. Each time you touch a star, it gets a number.", id: "Ayo kita periksa. Setiap bintang yang kamu sentuh akan mendapat angka." },
    },
    {
      id: "touch",
      turn: true,
      say: { en: "Touch each star once. Say the numbers as you go!", id: "Sentuh tiap bintang satu kali. Sebutkan angkanya, ya!" },
    },
    {
      id: "total",
      say: { en: `Your last number was ${first}. That tells us there are ${first} stars!`, id: `Angka terakhirmu ${first}. Jadi, ada ${first} bintang!` },
      sfx: [{ at: 0.1, kind: "tada" }],
    },
    {
      id: "wind",
      say: { en: "Whoosh! A gust of wind blew them into new places!", id: "Wus! Angin bertiup. Bintang-bintang berpindah tempat!" },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "wonder",
      say: { en: "They look different now. Has the number changed?", id: "Susunannya berbeda sekarang. Apakah jumlahnya berubah?" },
    },
    {
      id: "recount",
      turn: true,
      say: { en: "Count again. Start anywhere. Touch each star once.", id: "Hitung lagi. Mulai dari mana saja. Sentuh tiap bintang sekali." },
    },
    {
      id: "same",
      say: { en: `Still ${first}! No one came or went. They just moved.`, id: `Tetap ${first}! Tidak ada yang datang atau pergi. Hanya tempatnya yang berubah.` },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "board",
      say: { en: "All aboard! The star with the bow gets a window seat.", id: "Ayo naik! Bintang berpita duduk di dekat jendela." },
      sfx: [{ at: 0.3, kind: "zip" }],
    },
    {
      id: "friends",
      say: { en: "Look! More friends have come to wave goodbye.", id: "Lihat! Teman-teman datang untuk melambaikan tangan." },
      sfx: [{ at: 0.5, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: { en: "Your turn to count on your own. How many stars are on the pad?", id: "Sekarang coba hitung sendiri. Ada berapa bintang di landasan?" },
    },
    {
      id: "check",
      say: { en: `Yes, ${solo} friends! Let's check one row at a time.`, id: `Betul, ada ${solo} teman! Ayo kita periksa baris demi baris.` },
      min: 5.5,
      sfx: Array.from({ length: solo }, (_, i) => ({ at: 0.4 + i * 0.5, kind: "pop", step: i })),
    },
    {
      id: "launch",
      say: { en: "Everyone's here. We're ready to fly!", id: "Semuanya sudah datang. Kita siap terbang!" },
      sfx: [{ at: 0.3, kind: "launch" }],
    },
    {
      id: "name",
      say: { en: "That's one-to-one counting. Say one number for each thing.", id: "Itulah cara menghitung satu per satu. Sebut satu angka untuk tiap benda." },
    },
    {
      id: "real",
      say: { en: "Try it with your pencils. Move each one into your pencil case as you count.", id: "Coba hitung pensilmu. Masukkan ke kotak pensil satu per satu sambil menghitung." },
    },
    {
      id: "bye",
      say: { en: "Count each one just once. Don't miss any! See you in space!", id: "Hitung tiap benda sekali saja. Jangan sampai ada yang terlewat! Dadah!" },
    },
  ];
}

function Choices({ values, total, predict, solve, react, sfx }: Pick<MovieSceneProps, "solve" | "react" | "sfx"> & {
  values: number[]; total: number; predict: boolean;
}) {
  const { t } = useTranslation("academy");
  const [tried, setTried] = useState<number[]>([]);
  function choose(n: number) {
    if (tried.includes(n)) return;
    if (n === total) {
      sfx("idea");
      solve();
      return;
    }
    setTried([...tried, n]);
    sfx("oops");
    react(t(n < total ? "movie.launchpad.skip" : predict ? "movie.launchpad.bow" : "movie.launchpad.twice"));
  }
  return (
    <div className="mx-auto flex max-w-md justify-center gap-3 px-3 pb-3 short:pb-2">
      {values.map((n) => (
        <button type="button" key={n} aria-disabled={tried.includes(n)} onClick={() => choose(n)}
          className="min-h-14 min-w-12 flex-1 cursor-pointer rounded-2xl border-2 border-white bg-amber-200 text-3xl font-extrabold text-indigo-950 hover:bg-white focus-visible:outline-4 focus-visible:outline-cyan-300 aria-disabled:bg-slate-700 aria-disabled:text-white aria-disabled:line-through short:min-h-12">
          {n}
        </button>
      ))}
    </div>
  );
}

function Scene(props: MovieSceneProps & { flight: Flight; cues: MovieCue[] }) {
  const { at, calm, controls, turn, runs, view, flight, cues, react, sfx, solve } = props;
  const { t } = useTranslation("academy");
  const { X, now, hop } = sceneClock(props, cues, view);
  const wall = calm ? 0 : props.wall;
  const solo = at("friends") >= 0;
  const count = solo ? flight.solo : flight.first;
  const moved = at("wind") >= 0 && !solo;
  const hands = turn === "touch" || turn === "recount";
  const [marks, setMarks] = useState<{ turn: string; run?: number; order: number[] }>({ turn: "", order: [] });
  const round = moved ? "recount" : "touch";
  const result = now === "total" || now === "same";
  const order = (hands || result || now === round) && marks.turn === round && marks.run === runs[round] ? marks.order : [];
  function touch(i: number) {
    if (!turn) return;
    if (order.includes(i)) {
      sfx("oops");
      react(t("movie.launchpad.duplicate"));
      return;
    }
    const next = [...order, i];
    setMarks({ turn, run: runs[turn], order: next });
    sfx("pop", order.length);
    if (next.length === count) solve();
    else props.speak(String(next.length));
  }

  const visit = now.startsWith("visit") ? Number(now.slice(5)) : null;
  const pointing = visit !== null ? visit % count : ["bow", "doubt", "mistake"].includes(now) ? 0 : -1;
  const lift = calm ? Number(at("launch") >= 0) : easeInOut(ramp(at("launch"), 0.4, 2.2));
  const sky = view.y * 0.36 - 12;
  const rocketX = X(258);
  const rocketY = 207 + sky - lift * view.h;
  const spread = (X(388) - X(12)) / 376;
  const boarding = at("board") >= 0 && !solo;
  const puzzled = now === "doubt" || now === "predict" || now === "wonder";
  return (
    <SpaceStage view={view} wall={wall} X={X} palette={PALETTES.violet} camera={[1, 200, 220]} planet={{ x: 350, y: 50 + sky, scale: 0.76 }}>
      <Bridge left={X(16)} right={rocketX + 74} height={207 + sky} />
      <g transform={`translate(${X(72) * 0.24} ${sky - 8}) scale(0.76)`}>
        <AliActor {...props} wall={wall} X={X} now={now} jump={hop("same", 2) + hop("launch", 3)}
          poses={{ [now]: { right: puzzled ? 142 : 62, mood: puzzled ? "puzzled" : result ? "wow" : "happy", look: { x: 1, y: 0.7 } } }} />
      </g>
      <g transform={`translate(${rocketX} ${rocketY}) scale(0.72)`}>
        <Rocket flame={now === "launch" && !calm ? 1 : 0} wall={wall} screen="">
          {[-17, 0, 17].map((x) => <circle key={x} cx={x} cy="-199" r="5" fill={at("same") >= 0 ? "#67ffe2" : "#ffcc54"} />)}
          <circle cy="-111" r="43" fill="#322969" stroke="#8780ec" strokeWidth="4" />
          {solo ? (
            <path d="M-24 -95 L0 -120 24 -95 M-24 -117 L0 -142 24 -117" fill="none" stroke="#65f4ff" strokeWidth="9" strokeLinejoin="round" />
          ) : at("board") >= (calm ? 0 : 2.5) ? (
            <g transform="translate(0 -111) scale(0.94)"><Visitor bow active={false} tilt={0} /></g>
          ) : (
            <BigText x={0} y={-111} size={55} color="#ffdc52">
              {visit !== null ? visit + 1 : result ? count : "?"}
            </BigText>
          )}
        </Rocket>
      </g>
      <Deck x={X(6)} width={X(394) - X(6)} ready={at("same") >= 0} />
      {at("land") >= 0 && Array.from({ length: count }, (_, i) => {
        const top = Math.ceil(count / 2);
        const row = Number(i >= top);
        const columns = row ? count - top : top;
        // Start at the bow, then travel clockwise. The independent group reads in rows.
        const col = row ? (solo ? i - top : count - 1 - i) : i;
        const wind = moved ? (calm ? 1 : easeInOut(ramp(at("wind"), 0.2, 2))) : 0;
        const gap = Math.min(94, 368 / columns) * spread;
        const x = 200 + (col - (columns - 1) / 2) * gap;
        const y = 274 + row * 90 + (solo ? 0 : (1 - wind) * (i % 2 ? 6 : -6));
        // Stagger the two rows as they trade places.
        const swap = moved && !calm ? easeInOut(ramp(at("wind"), row ? 1.1 : 0.2, 1.1)) : wind;
        const drift = Math.sin(swap * Math.PI) * (row ? -18 : 18);
        const landing = calm ? 1 : bounce(ramp(at(solo ? "friends" : "land"), i * 0.14, 1.2));
        const board = boarding ? (calm ? 1 : easeInOut(ramp(at("board"), (count - i - 1) * 0.26, 0.94))) : 0;
        const active = pointing === i;
        const number = solo ? (at("check") >= 0.4 + i * 0.5 ? i + 1 : undefined) : order.indexOf(i) + 1 || undefined;
        const star = <Visitor bow={!solo && i === 0} active={active} number={number} tilt={solo ? 0 : (1 - wind) * (i % 2 ? 12 : -10)} />;
        return (
          <g key={i} transform={`translate(${lerp(x + drift, rocketX, board)} ${lerp(lerp(view.y - 50, lerp(y, 638 - y, swap), landing), rocketY - 80, board)}) scale(${(1 - board) * (solo ? 0.85 : 1)})`}>
            {hands ? (
              <SceneButton label={t(number ? "movie.launchpad.marked" : "movie.launchpad.star", { letter: String.fromCharCode(65 + i), number })}
                aria-pressed={Boolean(number)} onPress={() => touch(i)}>
                <rect x="-38" y="-38" width="76" height="76" fill="transparent" />
                {star}
              </SceneButton>
            ) : star}
            {active || (turn === "touch" && !order.length && i === 0) ? (
              <HintHand x={6} y={10} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
            ) : null}
          </g>
        );
      })}
      {!calm && <Confetti e={at("launch")} x={rocketX} y={180 + sky} />}
      {controls && (turn === "predict" || turn === "alone") && createPortal(
        <Choices key={`${turn}-${runs[turn]}`} {...props} values={solo ? flight.answers : flight.guesses} total={count} predict={!solo} />,
        controls
      )}
    </SpaceStage>
  );
}

function movie(flight: Flight): LessonMovie {
  const cues = script(flight);
  return { cues, Scene: (props) => <Scene {...props} cues={cues} flight={flight} />, poster: { cue: "bow", at: 1 } };
}

export const LAUNCHPAD_MOVIE: LessonMovie = { ...movie(flights[0]!), replays: flights.slice(1).map(movie) };
