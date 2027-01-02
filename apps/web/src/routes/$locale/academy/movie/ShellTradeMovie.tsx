import { campMovie, line, Readout, type Model } from "./CampMovie";
import { MapStallDisplay, MarketBoxes, MarketStall, PilotHatDisplay, TrayShell } from "./shellTradeArt";

function story(a: number, b: number, c: number, x: number, y: number, z: number): Model {
  const left = a + b - c,
    final = x + y - z;
  return {
    cues: [
      line(
        "hello",
        `I'm Ali. Come to Star Market with me before our rocket leaves!`,
        `Assalamualaikum, aku Ali! Yuk, ke Pasar Bintang sebelum roket kita berangkat!`,
      ),
      line("hat", `That pilot's hat would fit me. It costs ${c} shells.`, `Topi pilot itu cocok untukku. Harganya ${c} kerang.`),
      line("model", `Here are my ${a} shells. I'll put them on the counter.`, `Aku punya ${a} kerang. Kutaruh dulu di meja.`),
      line(
        "help",
        `The seller has boxes to move. I carry them and earn ${b} shells!`,
        `Penjual mau memindahkan kotak. Aku bantu mengangkatnya dan dapat upah ${b} kerang!`,
      ),
      line("plus", `When I earn shells, they come onto my tray.`, `Saat aku dapat upah, kerangnya masuk ke bakiku.`),
      line(
        "minus",
        `Then I buy the hat. Those shells leave my tray.`,
        `Lalu aku membeli topi. Kerang untuk membayar keluar dari bakiku.`,
      ),
      line(
        "predict",
        `After I earn shells and buy the hat, how many will I have left?`,
        `Setelah dapat upah dan membeli topi, berapa sisa kerangku?`,
      ),
      line("plan", `Let's act it out. Start with the shells on the counter.`, `Ayo kita peragakan. Mulai dari kerang di meja.`),
      line("build", `Take the shells I earned, then pay for the hat.`, `Ambil upahku, lalu bayar topinya.`),
      line(
        "earned",
        `First we added ${b}. I had ${a + b} shells just before I paid.`,
        `Mula-mula kita menambah ${b}. Sebelum membayar, ada ${a + b} kerang.`,
      ),
      line(
        "paid",
        `Then ${c} went to the seller. I have ${a + b - c} shells left!`,
        `Lalu ${c} kerang kuberikan kepada penjual. Sisanya ${a + b - c} kerang!`,
      ),
      line("new", `Now Rina has ${x} shells at the next stall.`, `Sekarang Rina punya ${x} kerang di kios sebelah.`),
      line(
        "rinaHelps",
        `She tidies the maps and earns ${y} more. Then she pays ${z} for one map.`,
        `Ia merapikan peta dan dapat upah ${y} kerang. Lalu ia membayar ${z} kerang untuk satu peta.`,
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
      hint: (n) => (n === a + b ? "payToo" : "earnFirst"),
    },
    alone: {
      options: x === 6 ? [x + y, x - z, final] : [x - z, final, x + y],
      answer: final,
      hint: (n) => (n === x + y ? "map" : "rinaEarned"),
    },
    actions: ["earn", "pay"],
    moves: ["earn", "pay"],
    mistake: (step) => (step === 0 ? "earnFirst" : "once"),
    draw: ({ step: played, after, now, progress }) => {
      // In `earned` Ali looks back at the moment just before paying.
      const step = now === "earned" ? 1 : played;
      const nextStall = after("new");
      const boxPhase = now === "help" ? "moving" : after("help") ? "moved" : "waiting";
      const hatBought = step >= 2;
      const stallProps = nextStall ? (
        <MapStallDisplay
          price={z}
          tidyProgress={now === "rinaHelps" ? progress : after("rinaHelps") ? 1 : 0}
          showPrice={after("rinaHelps")}
          bought={after("solved")}
        />
      ) : (
        <>
          <MarketBoxes phase={boxPhase} progress={progress} />
          {after("hat") ? <PilotHatDisplay price={c} bought={hatBought} /> : null}
        </>
      );

      if (!after("model")) {
        return (
          <>
            <MarketStall nextStall={false} />
            {stallProps}
          </>
        );
      }

      const count = after("solved") ? final : nextStall ? x : step === 1 ? a + b : step === 2 ? left : a;
      return (
        <>
          <MarketStall nextStall={nextStall} />
          {stallProps}
          {Array.from({ length: count }, (_, i) => (
            <TrayShell
              key={i}
              x={50 + (i % 7) * 50}
              y={103 + Math.floor(i / 7) * 58}
              scale={now === "model" ? Math.min(1, Math.max(0, progress * a - i)) : 1}
            />
          ))}
          <Readout>
            {after("solved")
              ? `${x} + ${y} − ${z} = ${final}`
              : after("rinaHelps")
                ? `${x} + ${y} − ${z}`
                : nextStall
                  ? x
                  : step === 1
                    ? `${a} + ${b} = ${a + b}`
                    : step === 2
                      ? `${a + b} − ${c} = ${left}`
                      : after("minus")
                        ? `${a} + ${b} − ${c}`
                        : after("help")
                          ? `${a} + ${b}`
                          : a}
          </Readout>
        </>
      );
    },
  };
}
export const SHELL_TRADE_MOVIE = campMovie("shellTrade", story(8, 5, 3, 6, 5, 2), story(7, 4, 2, 8, 4, 5));
