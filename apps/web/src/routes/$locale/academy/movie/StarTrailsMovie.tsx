import { campMovie, line, Readout, type Model } from "./CampMovie";
import { GraphBoard } from "./GraphBoard";
function story(a: number, b: number, c: number, x: number, y: number, z: number): Model {
  const out = [a, b, c],
    back = [x, y, z],
    maximum = Math.max(...out),
    minimum = Math.min(...out);
  const most = out.indexOf(maximum) + 1,
    least = out.indexOf(minimum) + 1,
    home = back.indexOf(Math.max(...back)) + 1;
  const actions = ["one", "two", "three"];
  return {
    cues: [
      line(
        "hello",
        `I'm Ali. A treasure map just landed beside my rocket!`,
        `Assalamualaikum, aku Ali! Ada peta harta karun jatuh di samping roketku!`,
      ),
      line(
        "map",
        `Three trails cross Terra Pebble. One leads to a treasure chest.`,
        `Ada tiga jalur di Planet Kerikil. Salah satunya menuju peti harta.`,
      ),
      line("model", `The map shows a row of stars for each trail.`, `Di peta ada satu baris bintang untuk setiap jalur.`),
      line(
        "rule",
        `The treasure is at the end of the trail with the most stars.`,
        `Harta karun ada di ujung jalur dengan bintang terbanyak.`,
      ),
      line(
        "big",
        `Some stars look huge! Does a bigger star count twice?`,
        `Ada bintang besar sekali! Apa bintang besar dihitung dua kali?`,
      ),
      line("unit", `Even the biggest star is just one step on the trail.`, `Bintang sebesar apa pun tetap berarti satu langkah.`),
      line(
        "predict",
        `Which row has the most stars? Choose its number.`,
        `Baris mana yang bintangnya paling banyak? Pilih nomor barisnya.`,
      ),
      line(
        "won",
        `Trail ${most} has ${maximum} stars. We found a key!`,
        `Jalur ${most} punya ${maximum} bintang. Kita menemukan kunci!`,
      ),
      line(
        "lock",
        `The key says to light every star on the trail with the fewest stars.`,
        `Untuk membuka peti, nyalakan semua bintang di jalur yang paling sedikit bintangnya.`,
      ),
      line(
        "build",
        `Pick the row with the fewest stars. Tap it once per star.`,
        `Pilih baris yang bintangnya paling sedikit. Ketuk sekali untuk tiap bintang.`,
      ),
      line(
        "least",
        `Row ${least} has only ${minimum} stars. The chest opens!`,
        `Baris ${least} hanya punya ${minimum} bintang. Petinya terbuka!`,
      ),
      line("compare", `Count all three rows with me. ${a}, ${b}, and ${c}.`, `Ayo hitung tiap baris. ${a}, ${b}, dan ${c}.`),
      line(
        "sort",
        `The largest count is the most. The smallest is the least.`,
        `Jumlah terbesar berarti terbanyak. Jumlah terkecil berarti paling sedikit.`,
      ),
      line(
        "new",
        `Inside is a map for our trip home. The trails have changed!`,
        `Di dalam peti ada peta jalan pulang. Jalurnya berbeda!`,
      ),
      line("alone", `Which row has the most stars on this new map?`, `Di peta baru ini, baris mana yang bintangnya terbanyak?`),
      line(
        "solved",
        `Row ${home} wins with ${Math.max(...back)} stars. Let's go home!`,
        `Baris ${home} menang dengan ${Math.max(...back)} bintang. Ayo pulang!`,
      ),
      line(
        "life",
        `Your class can draw a star for each vote for a game.`,
        `Di kelas, gambarlah satu bintang untuk tiap suara saat memilih permainan.`,
      ),
      line(
        "recap",
        `Compare the counts to find the most and the least. Size doesn't matter.`,
        `Bandingkan jumlahnya untuk mencari yang terbanyak dan paling sedikit. Ukuran tidak berpengaruh.`,
      ),
    ],
    predict: { options: [1, 2, 3], answer: most, hint: (n) => (n === least ? "size" : "more") },
    alone: { options: [1, 2, 3], answer: home, hint: (n) => (back[n - 1] === Math.min(...back) ? "size" : "more") },
    actions,
    moves: Array<string>(minimum).fill(actions[least - 1]!),
    mistake: (_, action) => (action === actions[most - 1] ? "reverse" : "less"),
    draw: ({ step, after, now, progress }) => {
      const next = after("new"),
        rows = next ? back : out;
      return (
        <>
          <GraphBoard
            rows={rows.map((count, i) => ({
              count,
              large: count === Math.min(...rows),
              marked: next ? (after("solved") && i === home - 1 ? count : 0) : i === least - 1 ? step : 0,
            }))}
          />
          {after("solved") || (!next && after("compare")) ? (
            <Readout>{rows.join("   ,   ")}</Readout>
          ) : after("least") && !next ? (
            <g transform="translate(252 306)">
              <path d="M-48 0H48V40H-48Z" fill="#ad5222" stroke="#ffdb68" strokeWidth="6" />
              <path
                d="M-48 0V-20Q0 -45 48 -20V0Z"
                fill="#ed8840"
                stroke="#ffdb68"
                strokeWidth="6"
                transform={`rotate(${-28 * (now === "least" ? progress : 1)} -48 0)`}
              />
              <rect x="-8" y="4" width="16" height="18" rx="3" fill="#fff6a1" />
            </g>
          ) : null}
        </>
      );
    },
  };
}
export const STAR_TRAILS_MOVIE = campMovie("starTrails", story(4, 2, 6, 5, 3, 4), story(5, 7, 3, 3, 4, 6));
