import { noise } from "./props";

const HOUSES = Array.from({ length: 23 }, (_, i) => {
  const height = 46 + noise(i, 51) * 92;
  return { x: 200 + (i - 11) * 47, w: 34 + noise(i, 52) * 12, height, gold: i % 3 === 0, dome: noise(i, 53) > 0.55, columns: 3, floors: Math.floor((height - 14) / 15) };
});

/** Planet Lumina at night: a star-city with neon roofs and an orbital train. Stands on the horizon at y = 264. */
export function LuminaCity({ wall, calm }: { wall: number; calm: boolean }) {
  const train = calm ? 0.24 : (wall * 0.045 + 0.1) % 1;
  // The rail is the curve M-420 120 Q200 -10 820 120, so the train follows the same formula.
  const rail = (k: number) => ({ x: -420 + 1240 * k, y: 120 - 260 * k * (1 - k) });
  return (
    <g pointerEvents="none">
      <path d="M-420 120 Q200 -10 820 120" fill="none" stroke="#22D3EE" strokeOpacity="0.45" strokeWidth="3" />
      {[0, 1, 2].map((car) => {
        const { x, y } = rail((train - car * 0.021 + 1) % 1);
        return <rect key={car} x={x - 11} y={y - 12} width="22" height="11" rx="5" fill={car === 0 ? "#FDE68A" : "#CFFAFE"} opacity="0.8" />;
      })}
      {HOUSES.map(({ x, w, height, gold, dome, columns, floors }, i) => {
        const neon = gold ? "#FBBF24" : "#22D3EE";
        const top = 264 - height;
        return (
          <g key={x} opacity="0.75">
            {dome ? <path d={`M${x - w / 2} ${top} A${w / 2} ${w / 2.4} 0 0 1 ${x + w / 2} ${top} Z`} fill="#1E3A8A" stroke={neon} strokeWidth="2" /> : null}
            <rect x={x - w / 2} y={top} width={w} height={height + 10} fill="#14235E" />
            <path d={`M${x - w / 2} ${top} H${x + w / 2}`} stroke={neon} strokeWidth="3" strokeLinecap="round" />
            {Array.from({ length: floors * columns }, (_, n) =>
              noise(n + i * 40, 54) > 0.5 ? (
                <rect key={n} x={x - w / 2 + 6 + (n % columns) * ((w - 17) / 2)} y={top + 9 + Math.floor(n / columns) * 15} width="5" height="7" rx="1" fill={neon} opacity={0.3 + noise(n, 55 + i) * 0.4} />
              ) : null
            )}
          </g>
        );
      })}
    </g>
  );
}
