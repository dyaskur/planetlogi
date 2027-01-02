import { campMovie, line, Readout, type Model } from "./CampMovie";
import { GraphBoard } from "./GraphBoard";
import { BigText } from "./props";
function story(a: number, b: number, c: number, d: number): Model {
  return {
    cues: [
      line("hello", `I'm Ali. Our rocket crew is decorating their helmets.`, `Assalamualaikum, aku Ali! Kru roket kita sedang menghias helm.`),
      line(
        "lost",
        `Budi lost his sticker list. Can we build his row again?`,
        `Daftar stiker Budi hilang. Bisa kita susun lagi barisnya?`,
      ),
      line("model", `The first row shows the red team's stickers.`, `Baris pertama menunjukkan stiker tim merah.`),
      line("count", `Count the stars. The red team has ${a} stickers.`, `Hitung bintangnya. Tim merah punya ${a} stiker.`),
      line("story", `Budi has ${b} more stickers than the red team.`, `Stiker Budi ${b} lebih banyak daripada stiker tim merah.`),
      line("meaning", `More than the team means he has some extra stickers.`, `Lebih banyak berarti Budi punya tambahan stiker.`),
      line("predict", `How many stickers should go in Budi's row?`, `Berapa stiker yang harus kita pasang di baris Budi?`),
      line(
        "base",
        `Start with just as many as the team. That makes the rows even.`,
        `Mulailah dengan jumlah yang sama dengan tim merah. Kedua baris jadi sama banyak.`,
      ),
      line(
        "build",
        `Copy row one. Then add each extra sticker to row two.`,
        `Salin baris satu. Lalu tambahkan stiker satu per satu ke baris dua.`,
      ),
      line(
        "match",
        `The first ${a} stars match the team. See the boxes around them?`,
        `${a} bintang pertama sama dengan milik tim. Lihat kotak di sekelilingnya?`,
      ),
      line(
        "extra",
        `The other ${b} are the extra stickers Budi told us about.`,
        `${b} bintang lainnya adalah stiker tambahan yang Budi maksud.`,
      ),
      line(
        "sum",
        `${a} plus ${b} makes ${a + b}. Budi's helmet is ready!`,
        `${a} ditambah ${b} jadi ${a + b}. Helm Budi sudah siap!`,
      ),
      line(
        "new",
        `Now look at a new team in row one. Each star is one sticker.`,
        `Sekarang lihat tim baru di baris satu. Tiap bintang berarti satu stiker.`,
      ),
      line("next", `Rina has ${d} more than this team.`, `Stiker Rina ${d} lebih banyak daripada stiker tim ini.`),
      line("alone", `How many stickers does Rina have?`, `Berapa stiker Rina?`),
      line(
        "solved",
        `Start at ${c} and add ${d}. Rina has ${c + d} stickers!`,
        `Mulai dari ${c}, lalu tambah ${d}. Rina punya ${c + d} stiker!`,
      ),
      line(
        "life",
        `Try this with blocks. Copy a tower, then make yours two blocks taller.`,
        `Coba dengan balok. Tiru sebuah menara, lalu tambah dua balok lagi.`,
      ),
      line(
        "recap",
        `Read the starting row. For more, copy it and add the extras.`,
        `Baca baris awal. Untuk mencari yang lebih banyak, salin lalu tambahkan sisanya.`,
      ),
    ],
    predict: { options: a === 5 ? [b, a + b, a] : [a + b, a, b], answer: a + b, hint: (n) => (n === b ? "only" : "base") },
    alone: { options: c === 3 ? [c, d, c + d] : [d, c + d, c], answer: c + d, hint: (n) => (n === d ? "only" : "base") },
    actions: ["copy", "add"],
    moves: ["copy", ...Array<string>(b).fill("add")],
    mistake: (s) => (s === 0 ? "first" : "once"),
    draw: ({ step, now, progress, after, label }) => {
      const next = after("new"),
        ref = next ? c : a,
        extra = next ? d : b,
        cols = ref + extra;
      const built = next ? (after("solved") ? cols : 0) : step ? ref + step - 1 : 0;
      return (
        <>
          <GraphBoard
            rows={[
              { count: now === "model" ? Math.ceil(ref * progress) : ref, columns: cols },
              { count: built, columns: cols, marked: built ? ref : 0 },
            ]}
          >
            <BigText x={200} y={78} size={19}>
              {label(next ? "rina" : "budi")}
              {after(next ? "next" : "story") ? `  (+${extra})` : null}
            </BigText>
          </GraphBoard>
          {after("solved") || (!next && after("sum")) ? (
            <Readout>
              {ref} + {extra} = {cols}
            </Readout>
          ) : built ? (
            <Readout>
              {ref} + {built - ref}
            </Readout>
          ) : null}
        </>
      );
    },
  };
}
export const CREW_STICKERS_MOVIE = campMovie("crewStickers", story(5, 4, 3, 2), story(4, 3, 5, 1));
