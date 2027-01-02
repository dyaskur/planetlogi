import { campMovie, line, Readout, type Model } from "./CampMovie";
import { GraphBoard } from "./GraphBoard";
function story(a: number, b: number, c: number, d: number): Model {
  return {
    cues: [
      line(
        "hello",
        `Welcome to cadet camp on Terra Pebble! I'm Ali.`,
        `Assalamualaikum, aku Ali! Selamat datang di kemah kadet di Planet Kerikil.`,
      ),
      line("fall", `Oh no! Our sticker chart fell off the wall.`, `Aduh! Grafik stiker kita jatuh dari dinding.`),
      line("model", `I saved a picture. See the two rows of stars?`, `Untung ada fotonya. Lihat dua baris bintang itu?`),
      line(
        "key",
        `Each star stands for one sticker on my first rocket.`,
        `Setiap bintang mewakili satu stiker di roket pertamaku.`,
      ),
      line("space", `Look at row one. Those stars are far apart.`, `Lihat baris satu. Jarak antarbintangnya jauh sekali.`),
      line("close", `The stars in row two are close together.`, `Di baris dua, bintang-bintangnya berdekatan.`),
      line(
        "predict",
        `Which row has more stickers? Pick its number.`,
        `Baris mana yang stikernya lebih banyak? Pilih nomor barisnya.`,
      ),
      line(
        "compare",
        `Row two! A big gap takes up space but adds no stickers.`,
        `Baris dua! Jarak yang lebar tidak menambah stiker.`,
      ),
      line(
        "restore",
        `Let's put the stickers back. The rings show where they go.`,
        `Yuk, pasang lagi stikernya. Ada lingkaran di tiap tempatnya.`,
      ),
      line(
        "build",
        `Fill row one first, then row two. Tap once per star.`,
        `Isi baris satu dulu, lalu baris dua. Ketuk sekali untuk tiap bintang.`,
      ),
      line(
        "first",
        `We put ${a} stickers in row one. Count each just once.`,
        `Kita memasang ${a} stiker di baris satu. Hitung tiap stiker sekali saja.`,
      ),
      line(
        "second",
        `We put ${b} in row two. To find the total, add both rows.`,
        `Di baris dua ada ${b}. Untuk mencari jumlahnya, tambahkan kedua baris.`,
      ),
      line(
        "sum",
        `${a} plus ${b} makes ${a + b}. Now our rocket has all its stickers!`,
        `${a} ditambah ${b} sama dengan ${a + b}. Stiker roket kita sudah lengkap!`,
      ),
      line(
        "new",
        `Here's the badge chart. This time each star is one badge.`,
        `Ini grafik lencana. Kali ini tiap bintang mewakili satu lencana.`,
      ),
      line("alone", `How many badges are there altogether?`, `Ada berapa lencana semuanya?`),
      line(
        "solved",
        `You counted ${c} and ${d}. That's ${c + d} badges in all!`,
        `Ada ${c} dan ${d}. Jadi, semuanya ada ${c + d} lencana!`,
      ),
      line(
        "life",
        `Your class can draw a star for each book you read.`,
        `Di kelas, kamu bisa menggambar satu bintang untuk tiap buku yang kamu baca.`,
      ),
      line(
        "recap",
        `To read a picture graph, count the pictures. Add the rows for the total.`,
        `Untuk membaca grafik gambar, hitung gambarnya. Jumlahkan semua barisnya.`,
      ),
    ],
    predict: { options: [1, 2], answer: 2, hint: () => "gaps" },
    alone: { options: c > d ? [c, c + d, d] : [c + d, d, c], answer: c + d, hint: (n) => (n === c ? "top" : "bottom") },
    actions: ["one", "two"],
    moves: [...Array<string>(a).fill("one"), ...Array<string>(b).fill("two")],
    mistake: (step) => (step < a ? "start" : "full"),
    draw: ({ now, after, step, progress }) => {
      const restoring = after("restore");
      const rows = after("new")
        ? [{ count: c }, { count: d, spaced: true }]
        : [
            { count: restoring ? Math.min(step, a) : a, slots: a, spaced: !restoring },
            { count: restoring ? Math.max(0, step - a) : b, slots: b },
          ];
      return (
        <>
          <GraphBoard rows={rows} tilt={now === "fall" ? -9 * progress : 0} />
          {after("solved") ? (
            <Readout>
              {c} + {d} = {c + d}
            </Readout>
          ) : after("new") ? null : after("sum") ? (
            <Readout>
              {a} + {b} = {a + b}
            </Readout>
          ) : restoring ? (
            <Readout>
              {Math.min(step, a)} + {Math.max(0, step - a)}
            </Readout>
          ) : null}
        </>
      );
    },
  };
}
export const CAMP_CHART_MOVIE = campMovie("campChart", story(2, 3, 4, 2), story(3, 5, 3, 4));
