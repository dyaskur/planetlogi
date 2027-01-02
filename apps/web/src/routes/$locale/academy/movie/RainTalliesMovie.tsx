import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { campMovie, line, Readout, type Model } from "./CampMovie";
import { GraphBoard } from "./GraphBoard";

function TallyMarks({ crossed, loose, children }: { crossed: boolean; loose: number; children: ReactNode }) {
  const { t } = useTranslation("academy");
  const description = crossed ? t("movie.rainTallies.crossed", { loose }) : t("movie.rainTallies.upright");
  return (
    <g role="img" aria-label={description} stroke="#25214c" strokeLinecap="round" strokeWidth="5">
      {children}
    </g>
  );
}

function story(tail: number, next: number, match: number): Model {
  const total = 5 + tail,
    other = 5 + next;
  const counts = match === 1 ? [other, other - 1, other + 1] : [other + 1, other - 1, other];
  return {
    cues: [
      line(
        "hello",
        `I'm Ali. Rain just washed the stars off our camp chart!`,
        `Assalamualaikum, aku Ali! Hujan menghapus bintang di grafik kemah kita!`,
      ),
      line(
        "safe",
        `My notebook stayed dry under the rocket. The tally marks are safe!`,
        `Buku catatanku tetap kering di bawah roket. Tanda turusnya masih ada!`,
      ),
      line("model", `I drew a mark for each sticker we handed out.`, `Aku membuat satu garis untuk tiap stiker yang dibagikan.`),
      line(
        "four",
        `First I drew four straight lines. Count them with me.`,
        `Mula-mula aku membuat empat garis tegak. Ayo hitung bersama.`,
      ),
      line(
        "cross",
        `Then I drew a line across all four. That line counts too!`,
        `Lalu aku mencoret keempatnya dengan satu garis miring. Garis itu juga dihitung!`,
      ),
      line(
        "bundle",
        `Four straight lines and one slanting line make a bundle of five.`,
        `Empat garis tegak dan satu garis miring membentuk kelompok lima.`,
      ),
      line("rest", `I drew the leftover marks beside the bundle.`, `Kugambar sisa garisnya di samping kelompok lima.`),
      line("predict", `How many stickers did we hand out in all?`, `Berapa stiker yang kita bagikan seluruhnya?`),
      line(
        "plan",
        `Let's rebuild the chart from the marks. Start with the bundle.`,
        `Ayo buat lagi grafik dari tanda turus. Mulai dari kelompok lima.`,
      ),
      line(
        "build",
        `Place the bundle, then add one star per loose mark.`,
        `Pasang kelompok lima. Lalu tambah satu bintang untuk tiap garis lepas.`,
      ),
      line(
        "count",
        `Five stars for the bundle, then ${tail} more for the loose marks.`,
        `Lima bintang untuk satu kelompok, lalu ${tail} lagi untuk garis lepas.`,
      ),
      line(
        "total",
        `Five plus ${tail} makes ${5 + tail}. Our chart is back!`,
        `Lima ditambah ${tail} jadi ${5 + tail}. Grafik kita sudah kembali!`,
      ),
      line("new", `Rina has a different set of marks. Look at her notebook.`, `Tanda turus Rina berbeda. Lihat buku catatannya.`),
      line(
        "rows",
        `Three rows survived the rain. Only one matches Rina's count.`,
        `Tiga baris masih terlihat. Hanya satu yang cocok dengan hitungan Rina.`,
      ),
      line(
        "alone",
        `Which row has as many stars as Rina's tally marks?`,
        `Baris mana yang jumlah bintangnya sama dengan turus Rina?`,
      ),
      line(
        "solved",
        `Row ${match}! Five plus ${next} makes ${5 + next}. Every mark has a star.`,
        `Baris ${match}! Lima ditambah ${next} jadi ${5 + next}. Tiap garis mendapat satu bintang.`,
      ),
      line(
        "life",
        `You can keep score this way. Draw a mark for each goal.`,
        `Saat bermain bola, kamu bisa membuat satu garis untuk tiap gol.`,
      ),
      line(
        "recap",
        `Count a crossed bundle as five. Add the loose marks to match a row.`,
        `Hitung satu kelompok turus sebagai lima. Tambahkan garis lepas, lalu cocokkan dengan barisnya.`,
      ),
    ],
    predict: {
      options: tail === 2 ? [total - 1, total, tail] : [total, tail, total - 1],
      answer: total,
      hint: (n) => (n === tail ? "loose" : "slash"),
    },
    alone: { options: [1, 2, 3], answer: match, hint: (n) => (n === 2 ? "slash" : "twice") },
    actions: ["bundle", "single"],
    moves: ["bundle", ...Array<string>(tail).fill("single")],
    mistake: (s) => (s === 0 ? "first" : "once"),
    draw: ({ step, after, now, progress }) => {
      const fresh = after("new"),
        loose = fresh ? next : after("rest") ? tail : 0;
      const stars = step ? step + 4 : 0;
      return (
        <>
          <GraphBoard
            rows={
              after("rows")
                ? counts.map((count, i) => ({ count, marked: after("solved") && i === match - 1 ? count : 0 }))
                : [{ count: fresh ? 0 : stars, marked: !fresh && stars ? 5 : 0 }]
            }
          />
          <g transform={after("rows") ? "translate(255 299)" : "translate(200 188)"}>
            <rect x="-100" y="-29" width="200" height="58" rx="10" fill="#fff1c7" stroke="#e9a656" strokeWidth="3" />
            {after("model") ? (
              <TallyMarks crossed={after("cross")} loose={loose}>
                {Array.from({ length: 4 + loose }, (_, i) => (
                  <path
                    key={i}
                    d={`M${-76 + i * 19 + (i >= 4 ? 20 : 0)} -16v${now === "model" ? 32 * Math.max(0, Math.min(1, progress * 4 - i)) : 32}`}
                  />
                ))}
                {after("cross") ? (
                  <path
                    d={`M-84 19l${75 * (now === "cross" ? progress : 1)} ${-38 * (now === "cross" ? progress : 1)}`}
                    stroke="#b43c25"
                  />
                ) : null}
              </TallyMarks>
            ) : null}
          </g>
          {!fresh && after("build") ? <Readout>{stars}</Readout> : null}
        </>
      );
    },
  };
}
export const RAIN_TALLIES_MOVIE = campMovie("rainTallies", story(2, 3, 1), story(4, 1, 3));
