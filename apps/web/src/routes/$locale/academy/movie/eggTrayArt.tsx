import type { MovieView } from "./MoviePlayer";
import { noise } from "./props";
import { flight } from "./stage";
import { TRAY_Y } from "./starTrayArt";

const WOOD = "#B98352";
const WOOD_DARK = "#5B3A22";
const EGG = "M0 -15 C7 -15 11.5 -4 11.5 3 C11.5 11 6.5 15 0 15 C-6.5 15 -11.5 11 -11.5 3 C-11.5 -4 -7 -15 0 -15 Z";

function Egg({ added = false }: { added?: boolean }) {
  return (
    <g>
      <path d={EGG} fill={added ? "#E0A268" : "#FFF6E0"} stroke={added ? "#8A4B1C" : "#B98B4E"} strokeWidth="1.8" />
      <ellipse cx="-4" cy="-5" rx="2.4" ry="4.2" fill="#FFFFFF" opacity="0.7" transform="rotate(18 -4 -5)" />
    </g>
  );
}

const FEATHERS = { white: ["#F8FAFC", "#94A3B8"], brown: ["#C2703A", "#7C3A16"], gold: ["#F2B84B", "#A8650F"] } as const;

/** One hen that stands on (0, 0), or sits with `sitting`. Like the other animals, it shows no face. `peck` bends it down, from 0 to 1. */
export function Hen({ color, peck = 0, sitting = false }: { color: keyof typeof FEATHERS; peck?: number; sitting?: boolean }) {
  const [light, dark] = FEATHERS[color];
  return (
    <g>
      {sitting ? null : (
        <>
          <ellipse cx="0" cy="1" rx="24" ry="4" fill="#1F5F40" opacity="0.45" />
          <path d="M-5 -14 V-1 M-9 0 H2 M5 -14 V-1 M1 0 H12" stroke="#EA8A1F" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      <g transform={`rotate(${peck * 48} 0 -16)`}>
        <path d="M-20 -24 C-34 -30 -38 -44 -33 -52 C-27 -50 -24 -45 -22 -40 C-22 -46 -19 -50 -15 -51 C-13 -44 -11 -40 -8 -36 Z" fill={dark} />
        <path d="M12 -56 q-3 -8 3 -8 q3 -5 6 0 q6 -2 4 6 Z" fill="#E23B3B" />
        <path d="M25 -52 L36 -47 L25 -44 Z" fill="#F59E0B" stroke="#B45309" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M21 -44 q7 2 3 10 q-6 -1 -6 -8 Z" fill="#E23B3B" />
        <path d="M-25 -26 C-25 -38 -12 -39 -4 -38 C4 -38 7 -46 9 -52 C12 -60 26 -59 26 -48 C26 -36 27 -12 2 -11 C-15 -10 -25 -16 -25 -26 Z" fill={light} stroke={dark} strokeWidth="2" strokeLinejoin="round" />
        <path d="M-17 -28 C-8 -35 7 -32 8 -23 C2 -15 -12 -16 -17 -28 Z" fill={dark} opacity="0.45" />
      </g>
    </g>
  );
}

/** A hen on her nest. Her eggs go from here to the tray. */
export function Nest() {
  return (
    <g>
      <ellipse cx="0" cy="2" rx="44" ry="7" fill="#1F5F40" opacity="0.45" />
      <g transform="translate(-2 2)">
        <Hen color="brown" sitting />
      </g>
      <g transform="translate(-25 -13) scale(.72)">
        <Egg added />
      </g>
      <g transform="translate(28 -12) scale(.72)">
        <Egg added />
      </g>
      <path d="M-42 -12 Q0 -2 42 -12 C42 2 28 7 0 7 C-28 7 -42 2 -42 -12 Z" fill="#E3B65B" stroke="#9A6B1D" strokeWidth="2" strokeLinejoin="round" />
      <path d="M-34 -5 L-20 3 M-16 -4 L0 4 M6 -5 L-8 4 M14 -4 L28 2 M34 -6 L18 4" stroke="#9A6B1D" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  );
}

/** Barn, fence and hens behind the table. */
export function FarmYard({ view, X, wall, calm }: { view: MovieView; X: (x: number) => number; wall: number; calm: boolean }) {
  // A hen pecks a few times and then looks around for a while.
  const peck = (start: number) => (calm ? 0 : Math.max(0, Math.sin(wall * 5 + start)) * (Math.sin(wall * 0.7 + start) > 0 ? 1 : 0));
  return (
    <g>
      <g transform={`translate(${X(52)} 272)`}>
        <path d="M-74 0 V-72 L-50 -112 L0 -134 L50 -112 L74 -72 V0 Z" fill="#B8433A" stroke="#7A2620" strokeWidth="3" strokeLinejoin="round" />
        <path d="M-84 -68 L-54 -114 L0 -138 L54 -114 L84 -68" fill="none" stroke="#F4E3C8" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
        <rect x="-15" y="-112" width="30" height="24" rx="3" fill="#5B1D18" stroke="#F4E3C8" strokeWidth="4" />
        <path d="M-34 0 V-62 H34 V0 M-34 -62 L34 0 M34 -62 L-34 0" fill="#8F2F28" stroke="#F4E3C8" strokeWidth="4" strokeLinejoin="round" />
      </g>
      <g stroke="#E8D5B0" strokeWidth="6" strokeLinecap="round">
        <path d={`M${view.x - 10} 262 H${view.x + view.w + 10} M${view.x - 10} 278 H${view.x + view.w + 10}`} strokeWidth="5" />
        {Array.from({ length: Math.ceil(view.w / 44) + 1 }, (_, i) => (
          <path key={i} d={`M${view.x + 12 + i * 44} 250 V292`} />
        ))}
      </g>
      {Array.from({ length: 26 }, (_, i) => (
        <path key={i} d={`M${view.x + noise(i, 51) * view.w} ${308 + noise(i, 52) * 120} q-2 -7 -5 -9 m5 9 q0 -8 1 -11 m-1 11 q3 -6 6 -8`} fill="none" stroke="#3D8B45" strokeWidth="2" strokeLinecap="round" />
      ))}
      <g transform={`translate(${X(176)} 318) scale(-.62 .62)`}>
        <Hen color="gold" peck={peck(1)} />
      </g>
      <g transform={`translate(${X(30)} 408)`}>
        <Hen color="white" peck={peck(4)} />
      </g>
      <g transform={`translate(${X(258) + 52} 428) scale(-1 1)`}>
        <Hen color="gold" peck={peck(0)} />
      </g>
    </g>
  );
}

/** The table under the egg tray. */
export function FarmTable({ x }: { x: number }) {
  return (
    <g>
      <ellipse cx={x} cy="414" rx="132" ry="9" fill="#1F5F40" opacity="0.4" />
      {[-112, 112].map((dx) => (
        <rect key={dx} x={x + dx - 7} y={TRAY_Y} width="14" height="60" rx="4" fill="#8C5D36" stroke={WOOD_DARK} strokeWidth="2" />
      ))}
      <rect x={x - 134} y={TRAY_Y - 2} width="268" height="16" rx="6" fill={WOOD} stroke={WOOD_DARK} strokeWidth="2.5" />
      <path d={`M${x - 118} ${TRAY_Y + 6} H${x - 30} M${x + 4} ${TRAY_Y + 5} H${x + 112}`} stroke="#8C5D36" strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

/**
 * Cardboard egg tray with two rows of five holes. `added` eggs fly in from `nest`, and `arrive` says how far each one
 * is, from 0 to 1. With `overflow`, some eggs have no hole.
 */
export function EggTray({
  x,
  have,
  added,
  nest,
  arrive,
  showNumbers = false,
  overflow = false,
}: {
  x: number;
  have: number;
  added: number;
  nest: { x: number; y: number };
  arrive: (i: number) => number;
  showNumbers?: boolean;
  overflow?: boolean;
}) {
  const total = Math.min(10, have + added);
  const full = total === 10 && !overflow && arrive(added - 1) >= 1;
  const left = x - 118;
  const top = TRAY_Y - 118;
  const hole = (i: number) => ({ x: left + 28 + (i % 5) * 45, y: top + 30 + Math.floor(i / 5) * 50 });
  return (
    <g data-testid="egg-tray">
      {full ? <rect x={left - 9} y={top - 9} width="254" height="130" rx="24" fill="#FDE047" opacity="0.55" /> : null}
      <rect x={left} y={top} width="236" height="114" rx="16" fill="#A99B86" stroke={overflow ? "#DC2626" : full ? "#FACC15" : "#6B5F4D"} strokeWidth="3.5" />
      {Array.from({ length: 10 }, (_, i) => {
        const at = hole(i);
        const isHave = i < have;
        const isAdded = !isHave && i < total;
        return (
          <g key={i} transform={`translate(${at.x} ${at.y})`} data-testid={`hole-${i + 1}`}>
            <circle r="20" fill={isHave || isAdded ? "#7D705D" : "#5F5444"} stroke={isAdded ? "#34D399" : isHave ? "#FBBF24" : "#D8CDB8"} strokeWidth={isHave || isAdded ? 3 : 1.8} strokeDasharray={isHave || isAdded ? undefined : "4 3"} />
            {isHave ? (
              <g data-testid={`egg-have-${i + 1}`}>
                <Egg />
              </g>
            ) : !isAdded && showNumbers ? (
              <text y="5.5" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
                {i + 1}
              </text>
            ) : null}
          </g>
        );
      })}
      {/* Last, so a flying egg passes in front of the others. */}
      {Array.from({ length: total - have }, (_, i) => {
        const k = arrive(i);
        const at = flight(k, nest, hole(have + i), 34);
        return k > 0 ? (
          <g key={i} transform={`translate(${at.x} ${at.y}) rotate(${(1 - k) * -200})`} data-testid={`egg-added-${have + i + 1}`}>
            <Egg added />
          </g>
        ) : null;
      })}
      {overflow ? (
        <g data-testid="overflow-eggs">
          {[0, 1, 2, 3].map((i) => (
            <g key={i} transform={`translate(${left + 46 + i * 48} ${top - 17}) rotate(${(i - 1.5) * 26})`}>
              <path d={EGG} fill="#FECACA" stroke="#B91C1C" strokeWidth="2" />
              <path d="M-11 1 L-6 -4 L-1 2 L4 -4 L11 1" fill="none" stroke="#B91C1C" strokeWidth="2" strokeLinejoin="round" />
            </g>
          ))}
        </g>
      ) : null}
    </g>
  );
}
