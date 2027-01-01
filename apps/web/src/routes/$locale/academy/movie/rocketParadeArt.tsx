import type { ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { BigText, SceneButton } from "./props";
import { GROUND } from "./stage";

/** Y baseline where the 10 tiny rockets sit on the parade runway. */
export const PARADE_Y = 326;

/** Logical X center of rocket `pos` (1..10) from left (front) to right (back). */
export const rocketX = (pos: number) => 47 + (pos - 1) * 35;

/** Distinct body/nose colors for the 10 tiny rockets in the parade. */
const ROCKET_COLORS: readonly [body: string, nose: string, stripe: string][] = [
  ["#F87171", "#DC2626", "#FEF08A"], // 1st coral
  ["#FB923C", "#EA580C", "#FEF3C7"], // 2nd amber
  ["#FACC15", "#CA8A04", "#FFFBEB"], // 3rd gold
  ["#34D399", "#059669", "#FEF08A"], // 4th emerald
  ["#38BDF8", "#0284C7", "#E0F2FE"], // 5th sky
  ["#818CF8", "#4F46E5", "#E0E7FF"], // 6th indigo
  ["#C084FC", "#9333EA", "#F3E8FF"], // 7th purple
  ["#F472B6", "#DB2777", "#FCE7F3"], // 8th rose
  ["#2DD4BF", "#0D9488", "#CCFBF1"], // 9th teal
  ["#FBBF24", "#D97706", "#FEF9C3"], // 10th sunflower
];

/** Illuminated parade runway extending edge-to-edge on any aspect ratio, with a FRONT post on the left. */
export function ParadeTrack({
  view,
  frontX,
  frontLabel,
}: {
  view: MovieView;
  frontX: number;
  frontLabel: string;
}) {
  return (
    <g>
      {/* Runway surface */}
      <rect x={view.x - 20} y={PARADE_Y - 12} width={view.w + 40} height={66} fill="#1E1B4B" opacity="0.92" />
      <rect x={view.x - 20} y={PARADE_Y - 12} width={view.w + 40} height={4} fill="#A78BFA" opacity="0.85" />
      <rect x={view.x - 20} y={PARADE_Y + 50} width={view.w + 40} height={3} fill="#6366F1" opacity="0.7" />
      {/* Center dashed guide line */}
      <line
        x1={view.x - 10}
        y1={PARADE_Y + 2}
        x2={view.x + view.w + 10}
        y2={PARADE_Y + 2}
        stroke="#818CF8"
        strokeWidth="2"
        strokeDasharray="10 10"
        opacity="0.45"
      />
      {/* FRONT banner post on the left */}
      <g transform={`translate(${frontX}, ${PARADE_Y - 82})`} data-testid="front-marker">
        <line x1="0" y1="14" x2="0" y2="76" stroke="#FDE68A" strokeWidth="3.5" strokeLinecap="round" />
        <rect x="-18" y="-8" width="54" height="22" rx="8" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
        <text x={9} y={7} textAnchor="middle" fontSize={10} fontWeight="800" fill="#0B1026">
          {`◀ ${frontLabel}`}
        </text>
      </g>
    </g>
  );
}

/** One tiny parade rocket with an optional flag, ribbon, mystery star, badge, and optional interactive hitbox. */
export function TinyRocket({
  pos,
  x,
  y = PARADE_Y,
  badge,
  badgeHidden = false,
  highlighted = false,
  flagged = false,
  wrongFlag = false,
  ribbon = false,
  mystery = false,
  lift = 0,
  bob = 0,
  label,
  onPress,
}: {
  pos: number;
  x: number;
  y?: number;
  badge: string;
  badgeHidden?: boolean;
  highlighted?: boolean;
  flagged?: boolean;
  wrongFlag?: boolean;
  ribbon?: boolean;
  mystery?: boolean;
  lift?: number;
  bob?: number;
  label?: string;
  onPress?: () => void;
}) {
  const [body, nose, stripe] = ROCKET_COLORS[(pos - 1) % ROCKET_COLORS.length]!;
  const ry = y - lift + bob;

  const content = (
    <g data-testid={`rocket-${pos}`}>
      {/* Ground shadow */}
      <ellipse cx={x} cy={y + 8} rx={Math.max(4, 12 - lift * 0.08)} ry={4} fill="#0F172A" opacity={Math.max(0.15, 0.5 - lift * 0.004)} />

      {/* Highlight halo */}
      {highlighted && (
        <ellipse cx={x} cy={ry - 24} rx={19} ry={34} fill="#FDE68A" opacity="0.26" />
      )}

      {/* Rocket body */}
      <g transform={`translate(${x}, ${ry})`}>
        {/* Launch flame when lifting off */}
        {lift > 1 && (
          <path d="M -5 4 Q 0 22 5 4 Z" fill="#FDE047" stroke="#F97316" strokeWidth="1.5" />
        )}
        {/* Fins */}
        <path d="M -9 -8 L -15 4 L -7 2 Z" fill={nose} />
        <path d="M 9 -8 L 15 4 L 7 2 Z" fill={nose} />
        {/* Hull */}
        <path d="M -9 2 L -9 -26 Q -9 -40 0 -46 Q 9 -40 9 -26 L 9 2 Z" fill={body} stroke="#0F172A" strokeWidth="1.8" />
        {/* Nose cone */}
        <path d="M -7 -30 Q 0 -46 7 -30 Z" fill={nose} />
        {/* Stripe */}
        <rect x="-9" y="-12" width="18" height="5" fill={stripe} opacity="0.9" />
        {/* Window */}
        <circle cx="0" cy="-21" r="4.6" fill="#E0F2FE" stroke="#0F172A" strokeWidth="1.5" />
        <circle cx="-1.3" cy="-22.2" r="1.4" fill="#FFFFFF" />
        {/* Nozzle */}
        <rect x="-5" y="1" width="10" height="4" rx="1.5" fill="#475569" />

        {/* Golden star flag (correct ordinal) */}
        {flagged && (
          <g transform="translate(0, -50)" data-testid={`flag-${pos}`}>
            <line x1="0" y1="6" x2="0" y2="-22" stroke="#FEF08A" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M 0 -22 L 18 -15 L 0 -8 Z" fill="#FACC15" stroke="#FEF9C3" strokeWidth="1.3" />
            <circle cx="6" cy="-15" r="2.2" fill="#0B1026" />
          </g>
        )}

        {/* Misconception "group of 4" orange flag with X */}
        {wrongFlag && (
          <g transform="translate(0, -50)" data-testid={`wrong-flag-${pos}`}>
            <line x1="0" y1="6" x2="0" y2="-20" stroke="#FCA5A5" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M 0 -20 L 16 -14 L 0 -8 Z" fill="#EF4444" stroke="#FEE2E2" strokeWidth="1.2" />
          </g>
        )}

        {/* Trophy ribbon for 2nd challenge (e.g. 9th) */}
        {ribbon && (
          <g transform="translate(0, -52)" data-testid={`ribbon-${pos}`}>
            <path d="M -5 -4 L -9 8 L -2 4 Z" fill="#38BDF8" />
            <path d="M 5 -4 L 9 8 L 2 4 Z" fill="#38BDF8" />
            <circle cx="0" cy="-8" r="9" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="1.8" />
            <polygon points="0,-13 1.7,-9.5 5.5,-9 2.7,-6.5 3.4,-2.8 0,-4.6 -3.4,-2.8 -2.7,-6.5 -5.5,-9 -1.7,-9.5" fill="#FFFBEB" />
          </g>
        )}

        {/* Hovering mystery star for 3rd challenge */}
        {mystery && (
          <g transform="translate(0, -64)" data-testid={`mystery-star-${pos}`}>
            <circle cx="0" cy="0" r="13" fill="#FDE047" opacity="0.25" />
            <polygon
              points="0,-11 3.1,-3.6 11,-3 5,2.2 6.8,10 0,5.8 -6.8,10 -5,2.2 -11,-3 -3.1,-3.6"
              fill="#FDE047"
              stroke="#B45309"
              strokeWidth="1.5"
            />
          </g>
        )}
      </g>

      {/* Ordinal badge pill below the rocket */}
      <g transform={`translate(${x}, ${y + 30})`}>
        <rect
          x="-15"
          y="-12"
          width="30"
          height="22"
          rx="8"
          fill={highlighted || flagged || ribbon ? "#FDE68A" : "#312E81"}
          stroke={highlighted || flagged || ribbon ? "#F59E0B" : "#818CF8"}
          strokeWidth={highlighted || flagged || ribbon ? "2" : "1.4"}
        />
        <text
          x={0}
          y={4}
          textAnchor="middle"
          fontSize={badge.length > 3 ? 9.5 : 10.5}
          fontWeight="800"
          fill={highlighted || flagged || ribbon ? "#0B1026" : "#E0E7FF"}
        >
          {badgeHidden ? "?" : badge}
        </text>
      </g>
    </g>
  );

  if (!onPress || !label) return content;
  return (
    <SceneButton label={label} onPress={onPress}>
      <rect x={x - 16} y={y - 54} width={32} height={96} rx={10} fill="transparent" />
      {content}
    </SceneButton>
  );
}

/** Floating starlight board in the upper sky for teaching rules, comparisons, and real-life examples. */
export function SkyBoard({
  x,
  y,
  w,
  h,
  alpha = 1,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha?: number;
  children: ReactNode;
}) {
  return (
    <g opacity={alpha}>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="18"
        fill="#0F172A"
        fillOpacity="0.9"
        stroke="#A78BFA"
        strokeWidth="2.5"
      />
      {children}
    </g>
  );
}

/** Visual comparison on the SkyBoard: "4 rockets" (group) vs "4th rocket" (1 position). */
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
              <rect x="0" y="6" width="11" height="16" rx="4" fill="#F87171" />
              <circle cx="5.5" cy="2" r="3.5" fill="#EF4444" />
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
                <rect x="0" y="6" width="11" height="16" rx="4" fill={isTarget ? "#34D399" : "#94A3B8"} />
                {isTarget && <polygon points="5.5,-4 7.5,1 12,1 8.5,3.5 9.8,7.5 5.5,5 1.2,7.5 2.5,3.5 -1,1 3.5,1" fill="#FDE047" />}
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

/** Real-life ordinals illustration: race podium (1st, 2nd, 3rd) and astronaut line. */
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

      {/* Astronaut queue */}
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

/** Ground horizon helper re-exported for consistent positioning. */
export const PARADE_GROUND = GROUND;
