import type { ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { BigText } from "./props";

/** Y baseline of the pod shelf holding the code lockers. */
export const SHELF_Y = 354;

/** Glowing pod deck shelf extending edge-to-edge on any aspect ratio. */
export function PodShelf({ view }: { view: MovieView }) {
  return (
    <g>
      <rect x={view.x - 20} y={SHELF_Y} width={view.w + 40} height={36} fill="#1E1B4B" opacity="0.94" />
      <rect x={view.x - 20} y={SHELF_Y} width={view.w + 40} height={4} fill="#A78BFA" opacity="0.9" />
      <rect x={view.x - 20} y={SHELF_Y + 32} width={view.w + 40} height={3} fill="#6366F1" opacity="0.7" />
    </g>
  );
}

/** Neatly arranged glowing star dots inside an opened locker (0..10 in a 5-per-row ten-frame grid). */
function LockerDots({ count, cx, cy }: { count: number; cx: number; cy: number }) {
  return (
    <g data-testid={`locker-dots-${count}`}>
      {Array.from({ length: count }, (_, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        const dx = (col - 2) * 20;
        const dy = (row - 0.5) * 22;
        return (
          <g key={i} transform={`translate(${cx + dx}, ${cy + dy})`}>
            <circle r="7.5" fill="#FDE047" stroke="#B45309" strokeWidth="1.6" />
            <circle cx="-2" cy="-2" r="2.2" fill="#FFFBEB" />
          </g>
        );
      })}
    </g>
  );
}

/** A cosmic supply locker that shows a word label when closed and glowing dots + numeral = word when open. */
export function CodeLocker({
  x,
  y = SHELF_Y,
  wordLabel,
  numeral,
  open,
  active = false,
  shake = 0,
  testId,
}: {
  x: number;
  y?: number;
  wordLabel: string;
  numeral: number;
  open: boolean;
  active?: boolean;
  shake?: number;
  testId: string;
}) {
  return (
    <g transform={`translate(${x + shake}, ${y})`} data-testid={testId}>
      {/* Shadow */}
      <ellipse cx="0" cy="4" rx="64" ry="8" fill="#0B1026" opacity="0.5" />

      {/* Active glow */}
      {active && !open && (
        <rect x="-66" y="-134" width="132" height="136" rx="20" fill="#FDE68A" opacity="0.18" />
      )}

      {/* Locker outer frame */}
      <rect
        x="-60"
        y="-128"
        width="120"
        height="128"
        rx="16"
        fill="#312E81"
        stroke={open ? "#34D399" : active ? "#FDE68A" : "#818CF8"}
        strokeWidth="3.5"
      />

      {open ? (
        <g data-testid={`${testId}-open`}>
          {/* Dark interior cavity */}
          <rect x="-50" y="-118" width="100" height="76" rx="10" fill="#0F172A" stroke="#34D399" strokeWidth="2" />
          <LockerDots count={numeral} cx={0} cy={-80} />
          {/* Equation plate at bottom */}
          <rect x="-50" y="-36" width="100" height="28" rx="9" fill="#065F46" stroke="#34D399" strokeWidth="1.8" />
          <text x="0" y="-17" textAnchor="middle" fontSize="14" fontWeight="800" fill="#ECFDF5">
            {`${numeral} = ${wordLabel}`}
          </text>
        </g>
      ) : (
        <g data-testid={`${testId}-closed`}>
          {/* Closed metal door */}
          <rect x="-50" y="-118" width="100" height="108" rx="10" fill="#4338CA" stroke="#A5B4FC" strokeWidth="2" />
          {/* Top word nameplate */}
          <rect x="-44" y="-108" width="88" height="38" rx="10" fill="#0F172A" stroke="#FDE68A" strokeWidth="2" />
          <text
            x="0"
            y="-84"
            textAnchor="middle"
            fontSize={wordLabel.length > 7 ? 14 : 17}
            fontWeight="800"
            fill="#FDE68A"
          >
            {wordLabel}
          </text>
          {/* Keyhole */}
          <circle cx="0" cy="-46" r="14" fill="#1E1B4B" stroke="#C4B5FD" strokeWidth="2.2" />
          <circle cx="0" cy="-49" r="4.5" fill="#FDE68A" />
          <path d="M -2.5 -46 L 2.5 -46 L 4 -36 L -4 -36 Z" fill="#FDE68A" />
        </g>
      )}
    </g>
  );
}

/** Giant golden numeral key displayed during the reverse challenge (numeral -> word). */
export function GiantKey({
  x,
  y,
  numeral,
  promptLabel,
}: {
  x: number;
  y: number;
  numeral: number;
  promptLabel: string;
}) {
  return (
    <g transform={`translate(${x}, ${y})`} data-testid="giant-key">
      {/* Key shaft & teeth */}
      <rect x="20" y="-10" width="62" height="18" rx="6" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2.5" />
      <rect x="52" y="8" width="10" height="14" rx="2" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      <rect x="68" y="8" width="10" height="18" rx="2" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      {/* Key bow (head) */}
      <circle cx="0" cy="0" r="34" fill="#FACC15" stroke="#FEF3C7" strokeWidth="3.5" />
      <circle cx="0" cy="0" r="24" fill="#0F172A" stroke="#F59E0B" strokeWidth="2" />
      <BigText x={0} y={1} size={30} color="#FDE68A">
        {numeral}
      </BigText>
      <text x="16" y="-44" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#E0E7FF">
        {promptLabel}
      </text>
    </g>
  );
}

/** Floating starlight board in the upper sky for teaching comparisons and charts. */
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

/** Side-by-side comparison card for the 6 ("six") vs 7 ("seven") misconception. */
export function SixVsSevenCard({
  x,
  y,
  sixWord,
  sevenWord,
  alpha = 1,
}: {
  x: number;
  y: number;
  sixWord: string;
  sevenWord: string;
  alpha?: number;
}) {
  return (
    <SkyBoard x={x} y={y} w={236} h={114} alpha={alpha}>
      {/* Left: 6 */}
      <g transform={`translate(${x + 59}, ${y + 28})`}>
        <BigText x={0} y={0} size={22} color="#34D399">
          6
        </BigText>
        <text x="0" y="24" textAnchor="middle" fontSize="14" fontWeight="800" fill="#A7F3D0">
          {sixWord}
        </text>
        <g transform="translate(0, 52)">
          {Array.from({ length: 6 }, (_, i) => (
            <circle
              key={i}
              cx={((i % 3) - 1) * 16}
              cy={Math.floor(i / 3) * 14 - 4}
              r="4.5"
              fill="#34D399"
            />
          ))}
        </g>
      </g>

      <line x1={x + 118} y1={y + 14} x2={x + 118} y2={y + 100} stroke="#475569" strokeWidth="2" strokeDasharray="4 4" />

      {/* Right: 7 */}
      <g transform={`translate(${x + 177}, ${y + 28})`}>
        <BigText x={0} y={0} size={22} color="#FDE047">
          7
        </BigText>
        <text x="0" y="24" textAnchor="middle" fontSize="14" fontWeight="800" fill="#FEF08A">
          {sevenWord}
        </text>
        <g transform="translate(0, 52)">
          {Array.from({ length: 7 }, (_, i) => (
            <circle
              key={i}
              cx={((i % 4) - 1.5) * 14}
              cy={Math.floor(i / 4) * 14 - 4}
              r="4.5"
              fill="#FDE047"
            />
          ))}
        </g>
      </g>
    </SkyBoard>
  );
}

/** Compact 0–10 numeral-to-word reference chart on the SkyBoard for recap. */
export function NumberWordChart({
  x,
  y,
  pairs,
  alpha = 1,
}: {
  x: number;
  y: number;
  pairs: readonly [number, string][];
  alpha?: number;
}) {
  return (
    <SkyBoard x={x} y={y} w={248} h={134} alpha={alpha}>
      {pairs.map(([n, label], idx) => {
        const col = idx < 6 ? 0 : 1;
        const row = idx < 6 ? idx : idx - 6;
        const px = x + 16 + col * 122;
        const py = y + 23 + row * 19;
        const highlight = n === 6 || n === 7;
        return (
          <g key={n} transform={`translate(${px}, ${py})`}>
            <text x="0" y="0" fontSize="11.5" fontWeight="800" fill={highlight ? "#FDE047" : "#93C5FD"}>
              {`${n} =`}
            </text>
            <text x="26" y="0" fontSize="11.5" fontWeight="700" fill={highlight ? "#FEF08A" : "#E0E7FF"}>
              {label}
            </text>
          </g>
        );
      })}
    </SkyBoard>
  );
}
