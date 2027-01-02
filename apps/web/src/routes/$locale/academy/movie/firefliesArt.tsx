import type { MovieView } from "./MoviePlayer";
import { BigText, noise } from "./props";
import { lerp } from "./timeline";
import { SkyBoard } from "./starTrayArt";

/** Where the fireflies fly that do not hide, from the middle of the open garden. */
export const OPEN_SPOTS = [[-40, 206], [4, 184], [40, 220], [-14, 246], [-46, 286], [30, 270], [-4, 312]] as const;
/** Where the others come out above the bush, from the middle of the bush. */
export const BUSH_SPOTS = [[-46, 190], [-2, 168], [42, 186], [-32, 232], [12, 214], [50, 236]] as const;
export const OPEN_X = 192;
export const BUSH_X = 322;

/** One firefly with its middle on (0, 0). Its light is gold, or green when it was hiding. */
function Firefly({ i, wall, calm, found = false }: { i: number; wall: number; calm: boolean; found?: boolean }) {
  const pulse = calm ? 0.7 : 0.55 + 0.45 * Math.sin(wall * 2.6 + i * 1.9);
  const light = found ? "#6EE7A8" : "#FDE047";
  return (
    <g transform={calm ? undefined : `translate(${Math.sin(wall * 1.3 + i * 2.1) * 3} ${Math.cos(wall * 1.7 + i) * 3})`}>
      <g transform={i % 2 ? "scale(-1 1)" : undefined}>
        <circle cx="-6" cy="2" r="18" fill={light} opacity={0.12 + 0.2 * pulse} />
        <g fill="#E0E7FF" stroke="#94A3B8" strokeWidth="1" opacity="0.8">
          <ellipse cx="-1" cy="-9" rx="4" ry="9" transform="rotate(-34 -1 -9)" />
          <ellipse cx="5" cy="-9" rx="4" ry="9" transform="rotate(16 5 -9)" />
        </g>
        <path d="M11 -4 q4 -6 7 -6 M12 -2 q5 -2 8 0" fill="none" stroke="#CBD5E1" strokeWidth="1.4" strokeLinecap="round" />
        <ellipse cx="6" cy="0" rx="8.5" ry="5" fill="#4B3A36" stroke="#CBD5E1" strokeWidth="1" />
        <ellipse cx="-6" cy="2" rx="9" ry="6.5" fill={light} stroke="#FFFFFF" strokeWidth="1.4" />
      </g>
    </g>
  );
}

/** The fireflies in the open garden. `marked` draws a line around them. */
export function OpenFireflies({ x, count, wall, calm, marked }: { x: number; count: number; wall: number; calm: boolean; marked: boolean }) {
  return (
    <g>
      {marked ? <rect x={x - 70} y="154" width="134" height="186" rx="26" fill="#F59E0B" fillOpacity="0.16" stroke="#FBBF24" strokeWidth="3" strokeDasharray="8 6" /> : null}
      {OPEN_SPOTS.slice(0, count).map(([dx, y], i) => (
        <g key={i} transform={`translate(${x + dx} ${y})`} data-testid={`shown-firefly-${i + 1}`}>
          <Firefly i={i} wall={wall} calm={calm} />
        </g>
      ))}
    </g>
  );
}

/** The bush and the fireflies behind it. `out` says how far each one is out of the bush, from 0 to 1. */
export function HidingBush({ x, count, out, found, wall, calm }: { x: number; count: number; out: (i: number) => number; found: boolean; wall: number; calm: boolean }) {
  const closed = Array.from({ length: count }, (_, i) => out(i)).every((k) => k <= 0);
  const sway = calm ? 0 : Math.sin(wall * 0.9) * 1.5;
  return (
    <g>
      {BUSH_SPOTS.slice(0, count).map(([dx, y], i) => {
        const k = out(i);
        return k > 0 ? (
          <g key={i} transform={`translate(${x + lerp(dx * 0.6, dx, k)} ${lerp(318, y, k)})`} data-testid={`hiding-firefly-${i + 1}`}>
            <Firefly i={i + 3} wall={wall} calm={calm} found={found} />
          </g>
        ) : null;
      })}
      <g data-testid="bush" data-closed={closed}>
        <ellipse cx={x} cy="374" rx="62" ry="8" fill="#0B1F1B" opacity="0.6" />
        {[[-46, 338, 32], [46, 336, 33], [-24, 306, 31], [26, 304, 32], [0, 332, 42]].map(([dx, y, r], i) => (
          <circle key={i} cx={x + dx! + sway * ((376 - y!) / 60)} cy={y} r={r} fill={i % 2 ? "#2F7A4F" : "#276844"} stroke="#4FA673" strokeWidth="1.5" />
        ))}
        {Array.from({ length: 15 }, (_, i) => (
          <ellipse key={i} cx={x - 58 + (i % 5) * 29 + noise(i, 71) * 8} cy={302 + Math.floor(i / 5) * 24 + noise(i, 72) * 8} rx="7" ry="3.4" fill="#58B27C" opacity="0.6" transform={`rotate(${noise(i, 73) * 120 - 60} ${x - 58 + (i % 5) * 29} ${302 + Math.floor(i / 5) * 24})`} />
        ))}
        {closed && !found ? (
          <BigText x={x} y={330} size={46} color="#FDE68A">
            ?
          </BigText>
        ) : null}
      </g>
    </g>
  );
}

/** House, grass and flowers of Grandpa's garden. `sign` is on a board in the grass. */
export function NightGarden({ view, X, sign }: { view: MovieView; X: (x: number) => number; sign: string }) {
  return (
    <g>
      <g transform={`translate(${X(40)} 274)`}>
        <rect x="-66" y="-66" width="132" height="66" fill="#3A4470" stroke="#232B4F" strokeWidth="2.5" />
        <path d="M-82 -62 L0 -116 L82 -62 Z" fill="#55406B" stroke="#33264A" strokeWidth="3" strokeLinejoin="round" />
        <circle cx="-14" cy="-84" r="26" fill="#FDE68A" opacity="0.14" />
        <circle cx="-14" cy="-84" r="11" fill="#FDE68A" stroke="#232B4F" strokeWidth="3" />
        <path d="M-14 -95 V-73 M-25 -84 H-3" stroke="#232B4F" strokeWidth="2.5" />
      </g>
      {Array.from({ length: 30 }, (_, i) => {
        const x = view.x + noise(i, 81) * view.w;
        const y = 300 + noise(i, 82) * 126;
        return (
          <g key={i}>
            <path d={`M${x} ${y} q-2 -8 -5 -10 m5 10 q0 -9 1 -12 m-1 12 q3 -7 6 -9`} fill="none" stroke="#4FA673" strokeWidth="2" strokeLinecap="round" />
            {i % 4 === 0 ? <circle cx={x + 1} cy={y - 14} r="3.6" fill={i % 8 ? "#C4B5FD" : "#FBCFE8"} /> : null}
          </g>
        );
      })}
      <g transform={`translate(${X(OPEN_X) - 8} 386)`}>
        <rect x="-4" y="6" width="8" height="34" fill="#6B4A2F" />
        <rect x="-68" y="-18" width="136" height="32" rx="7" fill="#8C5D36" stroke="#FDE68A" strokeWidth="2.5" />
        <text y="4" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
          {sign}
        </text>
      </g>
    </g>
  );
}

const CRAYONS = ["#FB7185", "#FBBF24", "#38BDF8", "#34D399", "#C084FC", "#FB923C", "#A3E635", "#F472B6"];
const Crayon = ({ color }: { color: string }) => <path d="M-5 0 V-27 L-2 -36 H2 L5 -27 V0 Z M-5 -7 H5 M-5 -22 H5" fill={color} stroke="#0B1026" strokeWidth="1.5" strokeLinejoin="round" />;

/** Three crayons outside and five in the box. */
export function CrayonCard({ x, y, title, line, alpha }: { x: number; y: number; title: string; line: string; alpha: number }) {
  return (
    <SkyBoard x={x} y={y} w={228} h={116} alpha={alpha}>
      <BigText x={x + 114} y={y + 19} size={14} color="#FDE68A">
        {title}
      </BigText>
      {CRAYONS.slice(0, 3).map((color, i) => (
        <g key={color} transform={`translate(${x + 40 + i * 19} ${y + 84})`}>
          <Crayon color={color} />
        </g>
      ))}
      {CRAYONS.slice(3).map((color, i) => (
        <g key={color} transform={`translate(${x + 134 + i * 13} ${y + 76})`}>
          <Crayon color={color} />
        </g>
      ))}
      <rect x={x + 122} y={y + 56} width="76" height="29" rx="4" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      <text x={x + 114} y={y + 104} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#86EFAC">
        {line}
      </text>
    </SkyBoard>
  );
}

/** Part-Whole Bar Model card on the SkyBoard showing Whole at top, Shown + Hidden bars below, and subtraction equation. */
export function PartWholeBarCard({
  x,
  y,
  whole,
  shown,
  hidden,
  revealed,
  alpha = 1,
}: {
  x: number;
  y: number;
  whole: number;
  shown: number;
  hidden: number;
  revealed: boolean;
  alpha?: number;
}) {
  const barW = 196;
  const barX = x + 16;
  const barY = y + 46;
  const barH = 34;
  const splitW = Math.max(38, Math.min(barW - 38, Math.round((shown / whole) * barW)));

  return (
    <SkyBoard x={x} y={y} w={228} h={114} alpha={alpha}>
      {/* Whole bracket */}
      <path
        d={`M ${barX} ${barY - 6} L ${barX} ${barY - 12} L ${barX + barW} ${barY - 12} L ${barX + barW} ${barY - 6}`}
        fill="none"
        stroke="#FDE68A"
        strokeWidth="2"
      />
      <BigText x={barX + barW / 2} y={y + 20} size={15} color="#FDE68A">
        {whole}
      </BigText>

      {/* Shown part bar */}
      <rect x={barX} y={barY} width={splitW - 2} height={barH} rx="8" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      <text x={barX + (splitW - 2) / 2} y={barY + 23} textAnchor="middle" fontSize="16" fontWeight="800" fill="#0B1026">
        {shown}
      </text>

      {/* Hidden part bar */}
      <rect
        x={barX + splitW + 2}
        y={barY}
        width={barW - splitW - 2}
        height={barH}
        rx="8"
        fill={revealed ? "#34D399" : "#312E81"}
        stroke={revealed ? "#A7F3D0" : "#C4B5FD"}
        strokeWidth="2"
        strokeDasharray={revealed ? undefined : "4 3"}
      />
      <text
        x={barX + splitW + 2 + (barW - splitW - 2) / 2}
        y={barY + 23}
        textAnchor="middle"
        fontSize="16"
        fontWeight="800"
        fill={revealed ? "#0B1026" : "#FDE68A"}
      >
        {revealed ? hidden : "?"}
      </text>

      {/* Equation caption */}
      <text x={x + 114} y={y + 102} textAnchor="middle" fontSize="14" fontWeight="800" fill="#E0E7FF">
        {revealed ? `${whole} − ${shown} = ${hidden}` : `${whole} − ${shown} = ?`}
      </text>
    </SkyBoard>
  );
}
