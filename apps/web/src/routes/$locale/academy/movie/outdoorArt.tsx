import type { MovieView } from "./MoviePlayer";
import { noise } from "./props";

/** Sun and slow clouds, for movies on Earth. */
export function DaySky({ view, wall, sun = 338 }: { view: MovieView; wall: number; sun?: number }) {
  return (
    <g>
      <circle cx={200 + (sun - 200) * (view.w / 400)} cy="48" r="42" fill="#FEF9C3" opacity="0.35" />
      <circle cx={200 + (sun - 200) * (view.w / 400)} cy="48" r="27" fill="#FDE047" />
      {[[0.16, 62, 1], [0.52, 30, 0.7], [0.82, 104, 0.85]].map(([part, y, scale], i) => (
        <g key={part} transform={`translate(${view.x + part! * view.w + Math.sin(wall * 0.12 + i * 2) * 14} ${y}) scale(${scale})`} fill="#FFFFFF" opacity="0.8">
          <circle cx="-26" cy="4" r="15" />
          <circle cx="-4" cy="-6" r="21" />
          <circle cx="22" cy="2" r="16" />
          <rect x="-41" y="2" width="79" height="17" rx="8.5" />
        </g>
      ))}
    </g>
  );
}

/** A row of trees in the distance, on both sides as far as the widest screen. */
export function FarTrees() {
  return (
    <g>
      {Array.from({ length: 34 }, (_, i) => {
        const x = -640 + i * 50 + noise(i, 41) * 22;
        const h = 78 + noise(i, 42) * 62;
        return (
          <g key={i} transform={`translate(${x} 264)`}>
            <rect x="-5" y={-h * 0.4} width="10" height={h * 0.4} fill="#5B4636" />
            <path d={`M0 ${-h} L26 ${-h * 0.5} H15 L33 ${-h * 0.18} H-33 L-15 ${-h * 0.5} H-26 Z`} fill={i % 2 ? "#2F7D55" : "#26704B"} stroke="#1F5F40" strokeWidth="2" strokeLinejoin="round" />
          </g>
        );
      })}
    </g>
  );
}

/** Moon and stars, for movies on Earth at night. */
export function NightSky({ view, wall, moon = 46 }: { view: MovieView; wall: number; moon?: number }) {
  return (
    <g>
      {Array.from({ length: 40 }, (_, i) => (
        <circle key={i} cx={view.x + noise(i, 61) * view.w} cy={view.y + noise(i, 62) * 210} r={0.7 + noise(i, 63) * 1.2} fill="#FFFFFF" opacity={0.35 + 0.4 * Math.abs(Math.sin(wall * (0.4 + noise(i, 64)) + i))} />
      ))}
      <g transform={`translate(${200 + (moon - 200) * (view.w / 400)} 58)`}>
        <circle r="44" fill="#FEF3C7" opacity="0.12" />
        <path d="M8 -28 A29 29 0 1 0 27 14 A24 24 0 1 1 8 -28 Z" fill="#FEF3C7" />
      </g>
    </g>
  );
}
