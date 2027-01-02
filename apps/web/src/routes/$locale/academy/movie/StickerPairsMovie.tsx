import { campMovie, line, Readout, type Model } from "./CampMovie";
import { GraphBoard } from "./GraphBoard";
function story(a: number, b: number, c: number, d: number): Model {
  return {
    cues: [
      line(
        "hello",
        `I'm Ali. Both tables at camp say they won the sticker race!`,
        `Assalamualaikum, aku Ali! Kedua meja di kemah mengaku menang lomba stiker!`,
      ),
      line("race", `We need to find out how close the race was.`, `Kita perlu mencari selisih hasilnya.`),
      line("model", `Table one collected ${a} stars for the rocket.`, `Meja satu mengumpulkan ${a} bintang untuk roket.`),
      line(
        "second",
        `Table two collected ${b}. One star means one sticker.`,
        `Meja dua mengumpulkan ${b}. Satu bintang berarti satu stiker.`,
      ),
      line(
        "match",
        `Imagine giving each star a partner in the other row.`,
        `Bayangkan tiap bintang punya pasangan di baris lain.`,
      ),
      line(
        "one",
        `This pair is even. Neither table is ahead in this pair.`,
        `Pasangan ini seimbang. Keduanya punya satu bintang.`,
      ),
      line("predict", `How many more stickers does table one have?`, `Berapa stiker lebihnya di meja satu?`),
      line("plan", `Let's see. Line them up and start at the left.`, `Yuk, sejajarkan bintangnya. Mulai dari kiri.`),
      line(
        "build",
        `Match pairs. When you run out of partners, count each extra star.`,
        `Pasangkan dulu. Kalau pasangannya habis, hitung tiap bintang yang tersisa.`,
      ),
      line(
        "matched",
        `We made ${b} pairs. Each table gave one star to each pair.`,
        `Ada ${b} pasang. Tiap meja menyumbang satu bintang untuk tiap pasang.`,
      ),
      line(
        "extra",
        `Only ${a - b} stars have no partner. Table one wins by ${a - b}!`,
        `Hanya ${a - b} bintang tanpa pasangan. Meja satu unggul ${a - b}!`,
      ),
      line(
        "subtract",
        `That's the difference. We can also subtract ${b} from ${a}.`,
        `Itulah selisihnya. Kita juga bisa mengurangi ${a} dengan ${b}.`,
      ),
      line("new", `Here are the next two tables. This time row two wins.`, `Ini dua meja berikutnya. Kali ini baris dua menang.`),
      line(
        "look",
        `Look across both rows. Picture the pairs in your head.`,
        `Perhatikan kedua baris. Bayangkan pasangan bintangnya.`,
      ),
      line("alone", `How many fewer stickers are in row one?`, `Berapa selisih stiker baris satu dari baris dua?`),
      line(
        "solved",
        `${c} minus ${d} is ${c - d}. Row one has ${c - d} fewer stickers.`,
        `${c} dikurangi ${d} sama dengan ${c - d}. Baris satu kalah ${c - d} stiker.`,
      ),
      line(
        "life",
        `Match cups to plates at lunch to see how many more cups you need.`,
        `Saat makan, pasangkan gelas dengan piring untuk tahu berapa gelas yang kurang.`,
      ),
      line(
        "recap",
        `To find the difference, pair up the rows. Count only the extras.`,
        `Untuk mencari selisih, pasangkan kedua baris. Hitung yang tidak berpasangan.`,
      ),
    ],
    predict: {
      options: a === 9 ? [a + b, b, a - b] : [a - b, a + b, b],
      answer: a - b,
      hint: (n) => (n === a + b ? "sum" : "pairs"),
    },
    alone: {
      options: c === 8 ? [c + d, c - d, c] : [c, c + d, c - d],
      answer: c - d,
      hint: (n) => (n === c + d ? "sum" : "whole"),
    },
    moves: [...Array<string>(b).fill("pair"), ...Array<string>(a - b).fill("extra")],
    actions: ["pair", "extra"],
    mistake: (s) => (s < b ? "partners" : "none"),
    draw: ({ step, after, now, progress }) => {
      const next = after("new"),
        slots = next ? c : a;
      const paired = next ? (after("solved") ? d : 0) : after("plan") ? Math.min(b, step) : after("one") ? 1 : 0;
      const extras = next ? (after("solved") ? c - d : 0) : Math.max(0, step - b);
      return (
        <>
          <GraphBoard
            rows={[
              { count: next ? d : a, marked: next ? paired : paired + extras, columns: slots },
              { count: next ? c : after("second") ? b : 0, columns: slots, marked: next ? paired + extras : paired },
            ]}
          >
            {Array.from({ length: paired }, (_, i) => (
              <path
                key={i}
                d={`M${91 + i * Math.min(42, 255 / (slots - 1))} 143v${now === "one" ? 29 * progress : 29}`}
                stroke="#79ffda"
                strokeWidth="5"
              />
            ))}
          </GraphBoard>
          {after("solved") ? (
            <Readout>
              {c} − {d} = {extras}
            </Readout>
          ) : next ? null : after("extra") ? (
            <Readout>
              {a} − {b} = {extras}
            </Readout>
          ) : after("build") ? (
            <Readout>{extras}</Readout>
          ) : null}
        </>
      );
    },
  };
}
export const STICKER_PAIRS_MOVIE = campMovie("stickerPairs", story(9, 6, 8, 4), story(8, 3, 7, 5));
