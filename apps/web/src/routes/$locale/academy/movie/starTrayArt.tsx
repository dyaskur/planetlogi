import type { ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { BigText } from "./props";

/** Y baseline of the launch table holding the 10-slot star tray. */
export const TRAY_Y = 354;

/** Illuminated launch bench extending edge-to-edge on any aspect ratio. */
export function TrayBench({ view }: { view: MovieView }) {
  return (
    <g>
      <rect x={view.x - 20} y={TRAY_Y} width={view.w + 40} height={36} fill="#1E1B4B" opacity="0.94" />
      <rect x={view.x - 20} y={TRAY_Y} width={view.w + 40} height={4} fill="#A78BFA" opacity="0.9" />
      <rect x={view.x - 20} y={TRAY_Y + 32} width={view.w + 40} height={3} fill="#6366F1" opacity="0.7" />
    </g>
  );
}

const STAR_POINTS = "0,-13 3.6,-4.4 13,-3.6 5.8,2.6 8,11.8 0,6.8 -8,11.8 -5.8,2.6 -13,-3.6 -3.6,-4.4";

/** 2x5 Ten-Frame Star Tray showing initial stars (gold), newly added stars (emerald), and empty slots. */
export function StarTray({
  x,
  y = TRAY_Y,
  have,
  added,
  showSlotNumbers = false,
  overflow = false,
}: {
  x: number;
  y?: number;
  have: number;
  added: number;
  showSlotNumbers?: boolean;
  overflow?: boolean;
}) {
  const total = Math.min(10, have + added);
  const full = total === 10 && !overflow;
  const w = 236;
  const h = 112;
  const left = x - w / 2;
  const top = y - h - 6;

  return (
    <g data-testid="star-tray">
      {/* Ground shadow */}
      <ellipse cx={x} cy={y + 3} rx={w / 2 + 4} ry={7} fill="#0B1026" opacity="0.5" />

      {/* Full-tray golden glow */}
      {full && <rect x={left - 8} y={top - 8} width={w + 16} height={h + 16} rx={22} fill="#FDE047" opacity="0.22" />}

      {/* Tray outer shell */}
      <rect
        x={left}
        y={top}
        width={w}
        height={h}
        rx={16}
        fill="#1E1B4B"
        stroke={overflow ? "#EF4444" : full ? "#FACC15" : "#A78BFA"}
        strokeWidth="3.5"
      />

      {/* 10 slots (2 rows x 5 cols) */}
      {Array.from({ length: 10 }, (_, idx) => {
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        const sx = left + 28 + col * 45;
        const sy = top + 30 + row * 50;
        const isHave = idx < have;
        const isAdded = idx >= have && idx < total;
        const filled = isHave || isAdded;

        return (
          <g key={idx} transform={`translate(${sx}, ${sy})`} data-testid={`slot-${idx + 1}`}>
            <rect
              x="-19"
              y="-19"
              width="38"
              height="38"
              rx="10"
              fill={filled ? "#312E81" : "#0F172A"}
              stroke={isAdded ? "#34D399" : isHave ? "#FACC15" : "#6366F1"}
              strokeWidth={filled ? "2.2" : "1.6"}
              strokeDasharray={filled ? undefined : "4 3"}
            />
            {filled ? (
              <polygon
                points={STAR_POINTS}
                fill={isAdded ? "#34D399" : "#FACC15"}
                stroke={isAdded ? "#065F46" : "#B45309"}
                strokeWidth="1.6"
                data-testid={isAdded ? `star-added-${idx + 1}` : `star-have-${idx + 1}`}
              />
            ) : (
              showSlotNumbers && (
                <text x="0" y="5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#94A3B8">
                  {idx + 1}
                </text>
              )
            )}
          </g>
        );
      })}

      {/* Overflow warning stars spilling above the tray during the "adding 10 more" misconception */}
      {overflow && (
        <g data-testid="overflow-stars">
          {Array.from({ length: 4 }, (_, i) => (
            <g key={i} transform={`translate(${left + 44 + i * 48}, ${top - 18}) rotate(${(i - 1.5) * 14})`}>
              <polygon points={STAR_POINTS} fill="#F87171" stroke="#991B1B" strokeWidth="1.6" />
            </g>
          ))}
        </g>
      )}
    </g>
  );
}

/** Floating starlight board in the upper sky for teaching rules, number bonds, and charts. */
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
        fillOpacity="0.92"
        stroke="#A78BFA"
        strokeWidth="2.5"
      />
      {children}
    </g>
  );
}

/** Classic part-whole Number Bond diagram (10 at top, two parts below, plus equation). */
export function NumberBondCard({
  x,
  y,
  partA,
  partB,
  alpha = 1,
}: {
  x: number;
  y: number;
  partA: number;
  partB: number | "?";
  alpha?: number;
}) {
  const cx = x + 114;
  return (
    <SkyBoard x={x} y={y} w={228} h={118} alpha={alpha}>
      {/* Connecting lines */}
      <line x1={cx} y1={y + 34} x2={cx - 52} y2={y + 82} stroke="#A78BFA" strokeWidth="3" />
      <line x1={cx} y1={y + 34} x2={cx + 52} y2={y + 82} stroke="#A78BFA" strokeWidth="3" />

      {/* Whole = 10 */}
      <circle cx={cx} cy={y + 34} r="20" fill="#FACC15" stroke="#FEF08A" strokeWidth="2.5" />
      <text x={cx} y={y + 40} textAnchor="middle" fontSize="18" fontWeight="800" fill="#0B1026">
        10
      </text>

      {/* Part A (already in tray) */}
      <circle cx={cx - 52} cy={y + 82} r="18" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      <text x={cx - 52} y={y + 88} textAnchor="middle" fontSize="16" fontWeight="800" fill="#0B1026">
        {partA}
      </text>

      {/* Part B (missing / added) */}
      <circle
        cx={cx + 52}
        cy={y + 82}
        r="18"
        fill={partB === "?" ? "#312E81" : "#34D399"}
        stroke={partB === "?" ? "#FDE68A" : "#A7F3D0"}
        strokeWidth="2"
      />
      <text
        x={cx + 52}
        y={y + 88}
        textAnchor="middle"
        fontSize="16"
        fontWeight="800"
        fill={partB === "?" ? "#FDE68A" : "#0B1026"}
      >
        {partB}
      </text>

      {/* Equation caption */}
      <BigText x={cx} y={y + 108} size={12} color="#E0E7FF">
        {`${partA} + ${partB} = 10`}
      </BigText>
    </SkyBoard>
  );
}

/** Reference chart showing all key number-bond pairs that make 10. */
export function MakeTenChart({
  x,
  y,
  title,
  alpha = 1,
}: {
  x: number;
  y: number;
  title: string;
  alpha?: number;
}) {
  const pairs = [
    "1 + 9 = 10",
    "2 + 8 = 10",
    "3 + 7 = 10",
    "4 + 6 = 10",
    "5 + 5 = 10",
    "0 + 10 = 10",
  ];
  return (
    <SkyBoard x={x} y={y} w={236} h={118} alpha={alpha}>
      <BigText x={x + 118} y={y + 22} size={13.5} color="#FDE68A">
        {title}
      </BigText>
      {pairs.map((eq, i) => {
        const col = i < 3 ? 0 : 1;
        const row = i % 3;
        return (
          <text
            key={eq}
            x={x + 62 + col * 112}
            y={y + 52 + row * 24}
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="800"
            fill={col === 0 ? "#93C5FD" : "#86EFAC"}
          >
            {eq}
          </text>
        );
      })}
    </SkyBoard>
  );
}
