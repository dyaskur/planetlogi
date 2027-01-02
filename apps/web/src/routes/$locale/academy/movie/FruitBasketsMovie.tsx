import { campMovie, line, Readout, type Model } from "./CampMovie";

function story(groups: number, size: number, more: number, each: number): Model {
  const totals = Array.from({ length: groups }, (_, i) => (i + 1) * size);
  return {
    cues: [
      line(
        "hello",
        `Cabin B is hungry! I'm Ali, packing fruit for our first flight.`,
        `Assalamualaikum, aku Ali! Kabin B sudah lapar. Aku sedang menyiapkan buah untuk penerbangan pertama.`,
      ),
      line("order", `The crew ordered ${groups} baskets of apples.`, `Kru memesan ${groups} keranjang apel.`),
      line("model", `Let's put ${size} apples in the first basket.`, `Ayo masukkan ${size} apel ke keranjang pertama.`),
      line(
        "same",
        `Every basket must hold just as many. That's a fair share.`,
        `Tiap keranjang harus berisi sama banyak supaya adil.`,
      ),
      line("look", `One number tells us how many baskets to fill.`, `Satu bilangan menunjukkan banyaknya keranjang.`),
      line("inside", `The other tells us how many apples go in each basket.`, `Bilangan lainnya menunjukkan isi tiap keranjang.`),
      line(
        "predict",
        `How many apples do we need for all ${groups} baskets?`,
        `Berapa apel yang kita butuhkan untuk ${groups} keranjang?`,
      ),
      line("reset", `Let's check by packing the order from the start.`, `Ayo periksa dengan mengisi keranjang dari awal.`),
      line(
        "build",
        `Fill one basket at a time. When they're all full, send them!`,
        `Isi satu per satu. Kalau semua keranjang sudah penuh, kirim!`,
      ),
      line("count", `Count along with me. ${totals.join(", ")}!`, `Hitung bersamaku. ${totals.join(", ")}!`),
      line(
        "repeat",
        `We added ${size} each time, once for every basket.`,
        `Kita menambah ${size} setiap kali mengisi satu keranjang.`,
      ),
      line(
        "total",
        `That's ${groups * size} apples. Cabin B is ready to fly!`,
        `Semuanya ada ${groups * size} apel. Kabin B siap terbang!`,
      ),
      line("new", `Another order! This time there are ${more} baskets.`, `Ada pesanan lagi! Kali ini ada ${more} keranjang.`),
      line(
        "fill",
        `Each basket holds ${each} apples. Try counting in groups.`,
        `Tiap keranjang berisi ${each} apel. Coba hitung per kelompok.`,
      ),
      line("alone", `How many apples are in this order altogether?`, `Berapa jumlah semua apel dalam pesanan ini?`),
      line(
        "solved",
        `You added ${each} a total of ${more} times. That's ${more * each} apples!`,
        `Kamu menjumlahkan ${each} sebanyak ${more} kali. Hasilnya ${more * each} apel!`,
      ),
      line(
        "life",
        `You can count pairs of shoes this way. Add two for each pair.`,
        `Kamu juga bisa menghitung sepatu. Tambah dua untuk tiap pasang.`,
      ),
      line(
        "recap",
        `For equal groups, add the same number again for each group.`,
        `Untuk kelompok yang sama banyak, tambahkan isi tiap kelompok berulang kali.`,
      ),
    ],
    predict: {
      options: groups === 4 ? [groups + size, groups * size, size] : [size, groups + size, groups * size],
      answer: groups * size,
      hint: (n) => (n === size ? "single" : "adding"),
    },
    alone: {
      options: more === 5 ? [more * each, more + each, each] : [more + each, more * each, each],
      answer: more * each,
      hint: (n) => (n === each ? "single" : "adding"),
    },
    actions: ["pack", "send"],
    moves: [...Array<string>(groups).fill("pack"), "send"],
    mistake: (step) => (step < groups ? "empty" : "ready"),
    draw: ({ step, after, now, progress }) => {
      const next = after("new"),
        n = next ? more : groups,
        amount = next ? each : size;
      const filled = next
        ? n
        : now === "count"
          ? Math.min(n, 1 + Math.floor(n * progress))
          : after("reset")
            ? Math.min(step, n)
            : after("model")
              ? 1
              : 0;
      return (
        <>
          {Array.from({ length: n }, (_, i) => (
            <g key={i} transform={`translate(${200 + (i - (n - 1) / 2) * 74} 158)`}>
              <path d="M-30 0V-35A30 30 0 0 1 30 -35V0" fill="none" stroke="#ffcc87" strokeWidth="6" />
              {i < filled
                ? Array.from({ length: amount }, (_, j) => (
                    <g key={j} transform={`translate(${(j % 2) * 27 - 13} ${-10 - 26 * Math.floor(j / 2)})`}>
                      <circle r="12" fill="#f54b55" stroke="#ffe3bb" strokeWidth="2" />
                      <path d="M0 -10Q1 -21 12 -17Q10 -10 0 -10" fill="#98f49a" />
                      <circle cx="-5" cy="-4" r="3" fill="#fff" />
                    </g>
                  ))
                : null}
              <path d="M-34 0H34L26 43H-26Z" fill="#c56d36" stroke="#ffda87" strokeWidth="4" />
              <path d="M-27 14H27M-25 28H25" stroke="#ffbc66" strokeWidth="5" />
            </g>
          ))}
          {after("solved") ? (
            <Readout>
              {Array<number>(n).fill(amount).join(" + ")} = {n * amount}
            </Readout>
          ) : !next && after("build") ? (
            <Readout>{filled * amount}</Readout>
          ) : null}
        </>
      );
    },
  };
}
export const FRUIT_BASKETS_MOVIE = campMovie("fruitBaskets", story(4, 3, 5, 4), story(3, 3, 4, 2));
