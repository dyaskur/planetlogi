import type { MovieView } from "./MoviePlayer";
import { BigText } from "./props";
import { SkyBoard } from "./starTrayArt";
import { clamp01, easeInOut, lerp } from "./timeline";

/** The road under the wheels of the ten waiting cars. */
export const LINE_Y = 326;
/** The road behind Ali that goes up to the ferry. */
const RAMP_Y = 268;
export const FERRY_X = 272;

/** Middle of the car at `pos` (1 to 10), from the front on the left to the back on the right. */
export const carX = (pos: number) => 47 + (pos - 1) * 35;

const PAINT = [
  ["#F87171", "#B91C1C"],
  ["#FDBA74", "#C2410C"],
  ["#FDE047", "#A16207"],
  ["#4ADE80", "#15803D"],
  ["#7DD3FC", "#0369A1"],
  ["#A5B4FC", "#4338CA"],
  ["#D8B4FE", "#7E22CE"],
  ["#F9A8D4", "#BE185D"],
  ["#5EEAD4", "#0F766E"],
  ["#F8FAFC", "#64748B"],
] as const;

/** One car seen from the side, 32 long, with its wheels on (0, 0). It drives to the left. Cars, vans and pickups take turns. */
function Car({ pos, roll = 0 }: { pos: number; roll?: number }) {
  const [light, dark] = PAINT[pos - 1]!;
  const line = { stroke: dark, strokeWidth: 1.5, strokeLinejoin: "round" as const };
  const kind = pos % 3;
  return (
    <g>
      {kind === 1 ? (
        <>
          <path d="M-16 -5 V-11 C-16 -14 -12 -15 -9 -15 L-4 -23 H7 L12 -15 C15 -15 16 -13 16 -11 V-5 Z" fill={light} {...line} />
          <path d="M-6 -15 L-2 -21 H1 V-15 Z M3 -15 V-21 H6 L9 -15 Z" fill="#DBEAFE" />
        </>
      ) : kind === 2 ? (
        <>
          <path d="M-16 -5 V-13 L-11 -24 C-10 -26 -9 -26 -7 -26 H13 C15 -26 16 -25 16 -23 V-5 Z" fill={light} {...line} />
          <path d="M-12 -14 L-8 -22 H-3 V-14 Z M0 -14 V-22 H6 V-14 Z M9 -14 V-22 H13 V-14 Z" fill="#DBEAFE" />
        </>
      ) : (
        <>
          <rect x="3" y="-21" width="9" height="9" rx="1.5" fill="#D6A15E" stroke="#7C4A1E" strokeWidth="1.3" />
          <path d="M-16 -5 V-12 C-16 -14 -13 -15 -11 -15 L-7 -23 H0 V-14 H16 V-5 Z" fill={light} {...line} />
          <path d="M-8 -15 L-5 -21 H-2 V-15 Z" fill="#DBEAFE" />
        </>
      )}
      <rect x="-16" y="-10" width="3" height="3.5" rx="1" fill="#FEF9C3" />
      {[-9, 9].map((x) => (
        <g key={x} transform={`translate(${x} -4.5) rotate(${roll})`}>
          <circle r="5" fill="#1E293B" />
          <circle r="2.2" fill="#CBD5E1" />
          <path d="M0 -4 V-2.5" stroke="#CBD5E1" strokeWidth="1.2" />
        </g>
      ))}
    </g>
  );
}

/** A gull that sits on a car roof, with its feet on (0, 0). Like the other animals, it shows no face. */
function Gull({ wall }: { wall: number }) {
  return (
    <g transform={`rotate(${Math.sin(wall * 2.2) * 4})`}>
      <path d="M-2 -5 V0 M3 -5 V0" stroke="#EA8A1F" strokeWidth="2" strokeLinecap="round" />
      <path d="M-13 -18 L-21 -15 L-13 -12 Z" fill="#F59E0B" stroke="#B45309" strokeWidth="1" strokeLinejoin="round" />
      <path d="M17 -10 L26 -12 L18 -6 Z" fill="#334155" />
      <path d="M-15 -17 C-15 -24 -5 -24 -5 -17 C2 -18 13 -16 19 -9 C12 -3 -4 -2 -9 -8 C-11 -11 -15 -13 -15 -17 Z" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M-3 -13 C5 -16 14 -13 18 -9 C11 -6 2 -7 -3 -13 Z" fill="#94A3B8" />
    </g>
  );
}

/** Sea, island, ferry and quay, with a sign at the front of the line. */
export function Harbor({ view, X, wall, calm, frontLabel }: { view: MovieView; X: (x: number) => number; wall: number; calm: boolean; frontLabel: string }) {
  const left = view.x - 20;
  const w = view.w + 40;
  const wave = calm ? 0 : (wall * 9) % 60;
  return (
    <g>
      <path d={`M${X(20)} 214 q34 -40 74 -34 q22 -20 50 2 q36 2 52 32 Z`} fill="#4C9A63" />
      <rect x={left} y="210" width={w} height="90" fill="#2F8FC4" />
      {[222, 240].map((y, row) => (
        <path
          key={y}
          d={`M${left - 60 + (row ? wave : 60 - wave)} ${y} ${Array.from({ length: Math.ceil(w / 60) + 2 }, () => "q15 -7 30 0 q15 7 30 0").join(" ")}`}
          fill="none"
          stroke="#8FD3F2"
          strokeWidth="2.5"
          opacity="0.7"
        />
      ))}
      <Ferry x={X(FERRY_X)} y={calm ? 0 : Math.sin(wall * 1.1) * 1.5} />
      {/* The quay, with the road behind Ali that goes to the ferry */}
      <rect x={left} y="268" width={X(FERRY_X) - 112 - left} height="40" fill="#8D99AB" />
      <path d={`M${X(FERRY_X) - 114} 268 L${X(FERRY_X) - 88} 262 V272 L${X(FERRY_X) - 114} 282 Z`} fill="#64748B" />
      <rect x={left} y="292" width={w} height="200" fill="#A8B3C2" />
      <rect x={left} y="292" width={w} height="5" fill="#E2E8F0" />
      <rect x={left} y="306" width={w} height="32" fill="#475569" />
      <path d={`M${left} 336 H${left + w}`} stroke="#F8FAFC" strokeWidth="2.5" strokeDasharray="16 12" />
      <g transform={`translate(${view.x + view.w - 52} 428)`} stroke="#5B3A22" strokeWidth="2" strokeLinejoin="round">
        <path d="M-34 0 V-26 H-4 V0 Z M0 0 V-30 H34 V0 Z M-22 -27 V-50 H8 V-27 Z" fill="#C98F55" />
        <path d="M-34 0 L-4 -26 M0 0 L34 -30 M-22 -27 L8 -50" strokeWidth="1.6" />
      </g>
      <g transform={`translate(${X(26) - 6} 246)`} data-testid="front-marker">
        <rect x="-2" y="10" width="5" height="60" rx="2" fill="#475569" />
        <rect x="-17" y="-10" width="58" height="23" rx="6" fill="#FBBF24" stroke="#0B1026" strokeWidth="2" />
        <text x="12" y="6" textAnchor="middle" fontSize="11" fontWeight="800" fill="#0B1026">
          {`◀ ${frontLabel}`}
        </text>
      </g>
    </g>
  );
}

const DECK_Y = 262;
/** Where the car at `pos` stands on the ferry. The first car drives the farthest. */
const deckX = (pos: number) => 92 - (pos - 1) * 19.5;

function Ferry({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="26" y="150" width="20" height="24" rx="3" fill="#F97316" stroke="#9A3412" strokeWidth="2" />
      <rect x="-64" y="172" width="142" height="26" rx="6" fill="#FFFFFF" stroke="#64748B" strokeWidth="2" />
      {[-52, -30, -8, 14, 36, 58].map((dx) => (
        <rect key={dx} x={dx} y="179" width="14" height="11" rx="3" fill="#7DD3FC" />
      ))}
      <rect x="-106" y="196" width="218" height="40" rx="5" fill="#F8FAFC" stroke="#64748B" strokeWidth="2" />
      <path d="M-98 206 H104" stroke="#0EA5E9" strokeWidth="5" />
      {/* The open car deck */}
      <rect x="-102" y="230" width="210" height="36" fill="#1E3A5F" />
      <path d="M-110 262 H124 L108 292 H-98 Z" fill="#DC2626" stroke="#7F1D1D" strokeWidth="2" strokeLinejoin="round" />
      <path d="M-104 275 H115" stroke="#FEE2E2" strokeWidth="3" />
    </g>
  );
}

/** The number below a car. */
function Badge({ text, gold = false }: { text: string; gold?: boolean }) {
  return (
    <g transform="translate(0 30)">
      <rect x="-16" y="-12" width="32" height="23" rx="7" fill={gold ? "#FDE68A" : "#1E293B"} stroke={gold ? "#B45309" : "#CBD5E1"} strokeWidth={gold ? 2 : 1.4} />
      <text y="4" textAnchor="middle" fontSize={text.length > 4 ? 10 : 11} fontWeight="800" fill={gold ? "#0B1026" : "#FFFFFF"}>
        {text}
      </text>
    </g>
  );
}

/** Ten cars that drive onto the ferry one after the other, each with its number until it is out of sight. `e` is the time since the last cue started. */
export function BoardingCars({ view, X, e, calm, scale, badge }: { view: MovieView; X: (x: number) => number; e: number; calm: boolean; scale: number; badge: (pos: number) => string }) {
  const away = view.x - 40;
  return Array.from({ length: 10 }, (_, i) => {
    const pos = i + 1;
    const own = calm ? (e < 0.8 ? 0 : 9) : e - 0.5 - i * 0.14;
    const leave = clamp01(own / 1.3);
    const climb = clamp01((own - 1.3) / 1.5);
    const from = X(carX(pos));
    if (climb > 0) {
      const at = X(FERRY_X) + deckX(pos);
      // Cars come back from the left on the road behind Ali, so they drive to the right now.
      const x = lerp(away, at, easeInOut(climb));
      const onDeck = clamp01((x - X(FERRY_X) + 114) / 26);
      return (
        <g key={pos} transform={`translate(${x} ${lerp(RAMP_Y + 10, DECK_Y, onDeck)}) scale(${-lerp(0.8, 0.56, onDeck)} ${lerp(0.8, 0.56, onDeck)})`} data-testid={`boarded-${pos}`}>
          <Car pos={pos} roll={x * -9} />
        </g>
      );
    }
    const x = lerp(from, away, leave * leave);
    return (
      <g key={pos} transform={`translate(${x} ${LINE_Y}) scale(${scale})`}>
        <ellipse cx="0" cy="1" rx="17" ry="3" fill="#0F172A" opacity="0.45" />
        <Car pos={pos} roll={(x - from) * 11} />
        <Badge text={badge(pos)} />
      </g>
    );
  });
}

/** One waiting car with its number below it. */
export function WaitingCar({
  pos,
  x,
  scale,
  badge,
  wall,
  calm,
  badgeHidden,
  highlighted,
  ticket,
  wrongTicket,
  flag,
  gull,
}: {
  pos: number;
  x: number;
  scale: number;
  badge: string;
  wall: number;
  calm: boolean;
  badgeHidden: boolean;
  highlighted: boolean;
  ticket: boolean;
  wrongTicket: boolean;
  flag: boolean;
  gull: boolean;
}) {
  const gold = highlighted || ticket || flag;
  return (
    <g transform={`translate(${x} ${LINE_Y}) scale(${scale})`} data-testid={`car-${pos}`}>
      {highlighted ? <rect data-testid="lit" x="-17.5" y="-32" width="35" height="36" rx="8" fill="#FDE68A" opacity="0.55" /> : null}
      <ellipse cx="0" cy="1" rx="17" ry="3" fill="#0F172A" opacity="0.45" />
      {/* The engine runs, so the car shakes a little. */}
      <g transform={`translate(0 ${calm ? 0 : Math.sin(wall * 30 + pos) * 0.35})`}>
        <Car pos={pos} />
      </g>
      {ticket || wrongTicket ? (
        <g transform="translate(0 -39) rotate(-8)" data-testid={`${ticket ? "ticket" : "wrong-ticket"}-${pos}`}>
          <path d="M-13 -8 H13 V-3 A3 3 0 0 0 13 3 V8 H-13 V3 A3 3 0 0 0 -13 -3 Z" fill={ticket ? "#FDE047" : "#FCA5A5"} stroke={ticket ? "#A16207" : "#991B1B"} strokeWidth="1.8" strokeLinejoin="round" />
          {ticket ? <path d="M-5 0 L-1 4 L6 -4" fill="none" stroke="#166534" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M-4 -4 L4 4 M4 -4 L-4 4" stroke="#991B1B" strokeWidth="2.4" strokeLinecap="round" />}
        </g>
      ) : null}
      {flag ? (
        <g transform={`translate(4 -22) rotate(${calm ? 8 : 8 + Math.sin(wall * 7) * 10})`} data-testid={`flag-${pos}`}>
          <path d="M0 2 V-28" stroke="#F8FAFC" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M0 -28 q7 -4 11 0 t10 0 V-15 q-5 4 -10 0 t-11 0 Z" fill="#2563EB" stroke="#DBEAFE" strokeWidth="1.3" strokeLinejoin="round" />
        </g>
      ) : null}
      {gull ? (
        <g transform="translate(1 -23)" data-testid={`gull-${pos}`}>
          <Gull wall={calm ? 0 : wall} />
        </g>
      ) : null}
      <Badge text={badgeHidden ? "?" : badge} gold={gold} />
    </g>
  );
}

const MiniCar = ({ color }: { color: string }) => (
  <g fill={color}>
    <path d="M0 20 V14 H3 L5 8 H11 L13 14 H15 V20 Z" />
    <circle cx="4" cy="20" r="2.4" fill="#E2E8F0" />
    <circle cx="11" cy="20" r="2.4" fill="#E2E8F0" />
  </g>
);

/** "4 cars" (a group) next to "4th car" (one position). */
export function CardinalVsOrdinalCard({
  x,
  y,
  target,
  groupLabel,
  ordinalLabel,
  alpha = 1,
}: {
  x: number;
  y: number;
  target: number;
  groupLabel: string;
  ordinalLabel: string;
  alpha?: number;
}) {
  return (
    <SkyBoard x={x} y={y} w={236} h={108} alpha={alpha}>
      {/* Left side: cardinal group */}
      <g transform={`translate(${x + 58}, ${y + 30})`}>
        <BigText x={0} y={0} size={13} color="#FCA5A5">
          {groupLabel}
        </BigText>
        <g transform="translate(-38, 14)">
          {Array.from({ length: Math.min(5, target) }, (_, i) => (
            <g key={i} transform={`translate(${i * 18}, 0)`}>
              <MiniCar color="#F87171" />
            </g>
          ))}
        </g>
        <text x={0} y={58} textAnchor="middle" fontSize={12} fontWeight="800" fill="#FECACA">
          ✗
        </text>
      </g>

      {/* Divider */}
      <line x1={x + 118} y1={y + 16} x2={x + 118} y2={y + 92} stroke="#475569" strokeWidth="2" strokeDasharray="4 4" />

      {/* Right side: ordinal single position */}
      <g transform={`translate(${x + 178}, ${y + 30})`}>
        <BigText x={0} y={0} size={13} color="#86EFAC">
          {ordinalLabel}
        </BigText>
        <g transform="translate(-38, 14)">
          {Array.from({ length: Math.min(5, target) }, (_, i) => {
            const isTarget = i + 1 === target;
            return (
              <g key={i} transform={`translate(${i * 18}, 0)`} opacity={isTarget ? 1 : 0.35}>
                <MiniCar color={isTarget ? "#34D399" : "#94A3B8"} />
                {isTarget && <rect x="1" y="-4" width="13" height="8" rx="2" fill="#FDE047" />}
              </g>
            );
          })}
        </g>
        <text x={0} y={58} textAnchor="middle" fontSize={12} fontWeight="800" fill="#86EFAC">
          ✓
        </text>
      </g>
    </SkyBoard>
  );
}

/** Order in real life: a race podium (1st, 2nd, 3rd) and children in a line. */
export function RealOrdinalsBoard({
  x,
  y,
  first,
  second,
  third,
  podiumLabel,
  lineLabel,
  alpha = 1,
}: {
  x: number;
  y: number;
  first: string;
  second: string;
  third: string;
  podiumLabel: string;
  lineLabel: string;
  alpha?: number;
}) {
  return (
    <SkyBoard x={x} y={y} w={244} h={112} alpha={alpha}>
      {/* Podium */}
      <g transform={`translate(${x + 62}, ${y + 24})`}>
        <BigText x={0} y={0} size={12} color="#FDE68A">
          {podiumLabel}
        </BigText>
        {/* 2nd */}
        <rect x="-44" y="34" width="26" height="34" rx="4" fill="#94A3B8" />
        <text x={-31} y={54} textAnchor="middle" fontSize={10} fontWeight="800" fill="#0B1026">
          {second}
        </text>
        {/* 1st */}
        <rect x="-14" y="18" width="28" height="50" rx="4" fill="#FACC15" />
        <text x={0} y={44} textAnchor="middle" fontSize={11} fontWeight="800" fill="#0B1026">
          {first}
        </text>
        {/* 3rd */}
        <rect x="18" y="44" width="26" height="24" rx="4" fill="#FB923C" />
        <text x={31} y={60} textAnchor="middle" fontSize={10} fontWeight="800" fill="#0B1026">
          {third}
        </text>
      </g>

      <line x1={x + 124} y1={y + 16} x2={x + 124} y2={y + 96} stroke="#475569" strokeWidth="2" strokeDasharray="4 4" />

      {/* Children in a line */}
      <g transform={`translate(${x + 184}, ${y + 24})`}>
        <BigText x={0} y={0} size={12} color="#93C5FD">
          {lineLabel}
        </BigText>
        {Array.from({ length: 5 }, (_, i) => (
          <g key={i} transform={`translate(${-40 + i * 20}, 34)`}>
            <circle cx="0" cy="0" r="7" fill={i === 2 ? "#FDE047" : "#E0E7FF"} stroke="#1E293B" strokeWidth="1.5" />
            <rect x="-5" y="8" width="10" height="14" rx="4" fill={i === 2 ? "#34D399" : "#6366F1"} />
          </g>
        ))}
        <text x={0} y={76} textAnchor="middle" fontSize={10} fontWeight="800" fill="#C4B5FD">
          {`${first} • ${second} • ${third}...`}
        </text>
      </g>
    </SkyBoard>
  );
}
