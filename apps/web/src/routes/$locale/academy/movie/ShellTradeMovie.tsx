import { campMovie, line, Readout, type Model } from "./CampMovie";

function story(a: number, b: number, c: number, x: number, y: number, z: number): Model {
  const left = a + b - c,
    final = x + y - z;
  return {
    cues: [
      line(
        "hello",
        `I'm Ali. Come to Star Market with me before our rocket leaves!`,
        `Aku Ali. Yuk, ke Pasar Bintang sebelum roket kita berangkat!`,
      ),
      line("hat", `That pilot's hat would fit me. It costs ${c} shells.`, `Topi pilot itu cocok untukku. Harganya ${c} kerang.`),
      line("model", `Here are my ${a} shells. I'll put them on the counter.`, `Aku punya ${a} kerang. Kutaruh dulu di meja.`),
      line("game", `I won ${b} more in the ring toss!`, `Aku menang ${b} kerang lagi di permainan lempar gelang!`),
      line("plus", `When I win shells, they come onto my tray.`, `Saat aku menang, kerang hadiah masuk ke bakiku.`),
      line(
        "minus",
        `Then I buy the hat. Those shells leave my tray.`,
        `Lalu aku membeli topi. Kerang untuk membayar keluar dari bakiku.`,
      ),
      line(
        "predict",
        `After both trades, how many shells will I have left?`,
        `Setelah menang dan membeli topi, berapa sisa kerangku?`,
      ),
      line("plan", `Let's act it out. Start with the shells on the counter.`, `Ayo kita peragakan. Mulai dari kerang di meja.`),
      line("build", `Collect my prize, then pay for the hat.`, `Ambil hadiahku, lalu bayar topinya.`),
      line(
        "won",
        `Remember the prize? I had ${a + b} shells just before I paid.`,
        `Mula-mula kita menambah ${b}. Sebelum membayar, ada ${a + b} kerang.`,
      ),
      line(
        "paid",
        `Then ${c} went to the seller. I have ${a + b - c} shells left!`,
        `Lalu ${c} kerang kuberikan kepada penjual. Sisanya ${a + b - c} kerang!`,
      ),
      line("new", `Now Rina has ${x} shells at the next stall.`, `Sekarang Rina punya ${x} kerang di kios sebelah.`),
      line(
        "prize",
        `She wins ${y} more and pays ${z} for a map.`,
        `Ia menang ${y} kerang lagi dan membayar ${z} kerang untuk peta.`,
      ),
      line("alone", `How many shells does Rina have left?`, `Berapa sisa kerang Rina?`),
      line(
        "solved",
        `${x} plus ${y} makes ${x + y}. Take away ${z} and ${x + y - z} are left.`,
        `${x} ditambah ${y} jadi ${x + y}. Dikurangi ${z}, sisanya ${x + y - z}.`,
      ),
      line(
        "life",
        `Try this with buttons at home. Move one for each shell.`,
        `Coba pakai kancing di rumah. Pindahkan satu kancing untuk tiap kerang.`,
      ),
      line(
        "recap",
        `Act out every trade in order. Count what's left at the end.`,
        `Peragakan tiap pertukaran secara berurutan. Hitung sisanya di akhir.`,
      ),
    ],
    predict: {
      options: a === 8 ? [a + b, left, a - c] : [left, a - c, a + b],
      answer: left,
      hint: (n) => (n === a + b ? "payToo" : "winFirst"),
    },
    alone: {
      options: x === 6 ? [x + y, x - z, final] : [x - z, final, x + y],
      answer: final,
      hint: (n) => (n === x + y ? "map" : "prize"),
    },
    actions: ["win", "pay"],
    moves: ["win", "pay"],
    mistake: (step) => (step === 0 ? "winFirst" : "once"),
    draw: ({ step, after, now, progress }) => {
      const tray = <rect x="16" y="54" width="368" height="174" rx="26" fill="#422841" stroke="#ffb563" strokeWidth="5" />;
      if (!after("model")) return tray;
      const count = after("solved") ? final : after("new") ? x : step === 1 ? a + b : step === 2 ? left : a;
      return (
        <>
          {tray}
          {Array.from({ length: count }, (_, i) => (
            <g
              key={i}
              data-shell=""
              transform={`translate(${50 + (i % 7) * 50} ${111 + Math.floor(i / 7) * 62}) scale(${now === "model" ? Math.min(1, Math.max(0, progress * a - i)) : 1})`}
            >
              <path d="M-7 17 Q-31 -5 -15 -14 Q0 -26 15 -14 Q31 -5 7 17Z" fill="#ffad96" stroke="#fff2ca" strokeWidth="3" />
              <path d="M0 14V-13M-4 12L-13 -7M4 12L13 -7" stroke="#a43e5d" strokeWidth="3" strokeLinecap="round" />
            </g>
          ))}
          <Readout>
            {after("solved")
              ? `${x} + ${y} − ${z} = ${final}`
              : after("prize")
                ? `${x} + ${y} − ${z}`
                : after("new")
                  ? x
                  : step === 1
                    ? `${a} + ${b} = ${a + b}`
                    : step === 2
                      ? `${a + b} − ${c} = ${left}`
                      : after("minus")
                        ? `${a} + ${b} − ${c}`
                        : after("game")
                          ? `${a} + ${b}`
                          : a}
          </Readout>
        </>
      );
    },
  };
}
export const SHELL_TRADE_MOVIE = campMovie("shellTrade", story(8, 5, 3, 6, 5, 2), story(7, 4, 2, 8, 4, 5));
