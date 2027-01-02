import type { ReactNode } from "react";
import { clamp01 } from "./timeline";

const INK = "#0B1026";

/** Where everyone in the queue stands. */
export const QUEUE_Y = 322;

export type Mark = "behind" | "me" | "front";
export const MARK_COLORS: Record<Mark, string> = { behind: "#2DD4BF", me: "#FBBF24", front: "#FB923C" };
const STAR = "M0 -8 l2.4 4.9 5.4 .8 -3.9 3.8 .9 5.4 -4.8 -2.6 -4.8 2.6 .9 -5.4 -3.9 -3.8 5.4 -.8 Z";

const SUITS = ["#F472B6", "#60A5FA", "#A3E635", "#C084FC", "#FB923C", "#22D3EE"];

/** One traveller in a closed helmet. Feet at (0, 0), about 66 tall. */
export function Traveller({ tone, antenna = false }: { tone: number; antenna?: boolean }) {
  const suit = SUITS[tone % SUITS.length]!;
  return (
    <g>
      <rect x="-9" y="-13" width="7" height="13" rx="3" fill="#CBD5E1" />
      <rect x="2" y="-13" width="7" height="13" rx="3" fill="#CBD5E1" />
      <rect x="-12" y="-36" width="24" height="26" rx="8" fill={suit} stroke={INK} strokeWidth="1.5" />
      <path d="M-12 -24 H12" stroke={INK} strokeOpacity="0.35" strokeWidth="3" />
      {antenna ? (
        <g>
          <path d="M0 -64 V-73" stroke="#E2E8F0" strokeWidth="2.5" />
          <circle cy="-75" r="3.5" fill="#FDE047" />
        </g>
      ) : null}
      <circle cy="-48" r="16" fill="#F4F7FF" stroke={INK} strokeWidth="1.5" />
      <rect x="-11" y="-56" width="22" height="16" rx="8" fill="#111A3E" />
      <circle cx="3" cy="-48" r="3" fill={suit} />
    </g>
  );
}

/** Waiting shelter with a sign. `open` runs from 0 (people hidden) to 1 (people in view). */
export function Shelter({ from, to, open, sign, count, tones }: { from: number; to: number; open: number; sign: { number: string; label: string } | null; count: number; tones: number }) {
  const w = to - from;
  const gap = w / count;
  const top = -94;
  return (
    <g transform={`translate(${from} ${QUEUE_Y})`}>
      <ellipse cx={w / 2} cy="4" rx={w / 2 + 2} ry="6" fill={INK} opacity="0.35" />
      <rect y={top + 7} width={w} height={-top - 7} rx="8" fill="#1E1B4B" />
      {open > 0
        ? Array.from({ length: count }, (_, i) => (
            <g key={i} data-testid="traveller" transform={`translate(${gap * (i + 0.5)} -3) scale(${Math.min(1, gap / 26)})`}>
              <Traveller tone={i + tones} />
            </g>
          ))
        : null}
      <g opacity={1 - open}>
        <rect y={top + 7} width={w} height={-top - 7} rx="8" fill="#475569" stroke="#94A3B8" strokeWidth="2.5" />
        {[0.25, 0.5, 0.75].map((k) => (
          <path key={k} d={`M${w * k} ${top + 14} V-4`} stroke="#334155" strokeWidth="2.5" />
        ))}
        {sign ? (
          <g data-testid="sign" transform={`translate(${w / 2} -42)`}>
            <rect x={-Math.min(w - 12, 96) / 2} y="-29" width={Math.min(w - 12, 96)} height="58" rx="10" fill={INK} stroke="#FDE047" strokeWidth="2.5" />
            <text y="-1" textAnchor="middle" fontSize="29" fontWeight="800" fill="#FDE047">
              {sign.number}
            </text>
            <text y="19" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#FFFFFF">
              {sign.label}
            </text>
          </g>
        ) : null}
      </g>
      <path d={`M-5 ${top + 8} Q${w / 2} ${top - 18} ${w + 5} ${top + 8} Z`} fill="#818CF8" stroke="#C7D2FE" strokeWidth="2.5" strokeLinejoin="round" />
    </g>
  );
}

/** Shuttle bus with its door on the left. Wheels at (0, 0), 132 wide. */
export function ShuttleBus({ seats }: { seats: string | null }) {
  return (
    <g>
      <ellipse cx="64" cy="3" rx="70" ry="7" fill={INK} opacity="0.35" />
      <rect y="-92" width="132" height="84" rx="16" fill="#FACC15" stroke="#854D0E" strokeWidth="3" />
      <path d="M0 -36 H132" stroke="#F97316" strokeWidth="9" />
      <rect x="9" y="-76" width="28" height="66" rx="6" fill="#1E293B" stroke="#854D0E" strokeWidth="2.5" />
      <path d="M23 -74 V-12" stroke="#64748B" strokeWidth="2.5" />
      {[46, 88].map((x) => (
        <rect key={x} x={x} y="-76" width="34" height="29" rx="6" fill="#BAE6FD" stroke="#854D0E" strokeWidth="2.5" />
      ))}
      {seats ? (
        <text x="63" y="-54" textAnchor="middle" fontSize="20" fontWeight="800" fill={INK}>
          {seats}
        </text>
      ) : null}
      {[54, 108].map((x) => (
        <g key={x} transform={`translate(${x} -6)`}>
          <circle r="12" fill="#1E293B" stroke="#CBD5E1" strokeWidth="3" />
          <circle r="4" fill="#CBD5E1" />
        </g>
      ))}
    </g>
  );
}

/** Dark drawing board at the top of the stage. */
export function DrawBoard({ opacity, children }: { opacity: number; children: ReactNode }) {
  return (
    <g transform="translate(200 104)" opacity={opacity}>
      <rect x="-188" y="-74" width="376" height="148" rx="18" fill={INK} fillOpacity="0.95" stroke="#818CF8" strokeWidth="3" />
      {children}
    </g>
  );
}

/** One person on the board. The person the story is about has a star. */
export function Dot({ mark, r = 12 }: { mark: Mark; r?: number }) {
  return (
    <g data-testid={`dot-${mark}`}>
      <circle r={r} fill={MARK_COLORS[mark]} stroke="#FFFFFF" strokeWidth="2" />
      {mark === "me" ? <path d={STAR} transform={`translate(0 0.6) scale(${r / 13})`} fill={INK} /> : null}
    </g>
  );
}

const ROW = { width: 292, middle: -18, gap: 31 };

const dotGap = (total: number) => Math.min(ROW.gap, ROW.width / total);

/** Places of `total` dots on the board, from the end of the queue (left) to the bus (right). */
export const dotX = (i: number, total: number) => ROW.middle + (i - (total - 1) / 2) * dotGap(total);

/** A fuller drawing gets smaller dots, so neighbours never touch. */
export const dotRadius = (total: number) => Math.min(12, dotGap(total) / 2 - 1.5);

/**
 * The drawing of a queue: everyone behind, the one in between and everyone in front, in the same order as on the
 * ground. `counted` is how many dots already have their number.
 */
export function QueueDrawing({ behind, me, front, labels, counted = 0, goal }: { behind: number; me: boolean; front: number; labels: Record<Mark, string>; counted?: number; goal: ReactNode }) {
  const marks: Mark[] = [...Array<Mark>(behind).fill("behind"), ...(me ? (["me"] as const) : []), ...Array<Mark>(front).fill("front")];
  const total = marks.length;
  const middle = (mark: Mark) => {
    const at = marks.flatMap((own, i) => (own === mark ? [dotX(i, total)] : []));
    return at.reduce((sum, x) => sum + x, 0) / at.length;
  };
  return (
    <g data-testid="drawing" data-marks={marks.map((mark) => mark[0]).join("")}>
      <path d="M-174 20 H148" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
      <g transform="translate(160 18)">{goal}</g>
      {marks.map((mark, i) => (
        <g key={i} transform={`translate(${dotX(i, total)} 0)`}>
          <Dot mark={mark} r={dotRadius(total)} />
          {i < counted ? (
            <text data-testid="dot-number" y="-22" textAnchor="middle" fontSize="18" fontWeight="800" fill="#FFFFFF">
              {i + 1}
            </text>
          ) : null}
        </g>
      ))}
      {(["behind", "me", "front"] as const).map((mark) =>
        marks.includes(mark) ? (
          <text key={mark} x={middle(mark)} y={mark === "me" ? 58 : 41} textAnchor="middle" fontSize="14" fontWeight="800" fill={MARK_COLORS[mark]}>
            {labels[mark]}
          </text>
        ) : null
      )}
    </g>
  );
}

/** Small bus and rocket for the right side of the board, standing on the line. */
export const BusIcon = () => (
  <g>
    <rect x="-15" y="-22" width="32" height="19" rx="5" fill="#FACC15" stroke="#FFFFFF" strokeWidth="1.5" />
    <path d="M-10 -17 H-3 V-10 H-10 Z M1 -17 H8 V-10 H1 Z" fill="#1E293B" />
    <circle cx="-7" cy="-2" r="4" fill="#94A3B8" />
    <circle cx="9" cy="-2" r="4" fill="#94A3B8" />
  </g>
);
export const RocketIcon = () => (
  <g>
    <path d="M-9 -8 L-15 0 H15 L9 -8 Z" fill="#F97316" />
    <path d="M-9 -2 V-24 Q-8 -36 0 -42 Q8 -36 9 -24 V-2 Z" fill="#F4F7FF" stroke="#94A3B8" strokeWidth="1.5" />
    <circle cy="-22" r="4.5" fill="#22D3EE" />
  </g>
);

/** "4 + 1 + 2 = 7" with a word under each number. */
export function QueueSum({ parts, total, k }: { parts: readonly { mark: Mark; value: number; label: string }[]; total: number; k: (step: number) => number }) {
  return (
    <g data-testid="queue-sum">
      {parts.map(({ mark, value, label }, i) => (
        <g key={mark} opacity={clamp01(k(i))}>
          {i > 0 ? (
            <text x={i * 88 - 176} y="8" textAnchor="middle" fontSize="30" fontWeight="800" fill="#FFFFFF">
              +
            </text>
          ) : null}
          <text x={i * 88 - 132} y="10" textAnchor="middle" fontSize="42" fontWeight="800" fill={MARK_COLORS[mark]}>
            {value}
          </text>
          <text x={i * 88 - 132} y="38" textAnchor="middle" fontSize="14" fontWeight="800" fill={MARK_COLORS[mark]}>
            {label}
          </text>
        </g>
      ))}
      <g opacity={clamp01(k(3))}>
        <text x="92" y="8" textAnchor="middle" fontSize="30" fontWeight="800" fill="#FFFFFF">
          =
        </text>
        <text x="140" y="10" textAnchor="middle" fontSize="46" fontWeight="800" fill="#FFFFFF">
          {total}
        </text>
      </g>
    </g>
  );
}

/** Three places where children queue: a canteen counter, a slide and a ticket window. */
export function RealQueues({ labels }: { labels: readonly [string, string, string] }) {
  const icons = [
    <g key="canteen">
      <path d="M-24 4 H24 L16 20 H-16 Z" fill="#F472B6" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M-20 4 Q0 -22 20 4 Z" fill="#FDE68A" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M-7 -20 q-4 -6 0 -11 M6 -20 q-4 -6 0 -11" fill="none" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />
    </g>,
    <g key="slide" fill="none" strokeLinecap="round">
      <path d="M-18 20 V-26 M-8 20 V-26 M-18 -14 H-8 M-18 -2 H-8 M-18 10 H-8" stroke="#CBD5E1" strokeWidth="3" />
      <path d="M-8 -26 Q6 -22 10 0 Q14 18 28 19" stroke="#38BDF8" strokeWidth="8" />
    </g>,
    <g key="ticket">
      <rect x="-26" y="-26" width="52" height="46" rx="6" fill="#4338CA" stroke="#FFFFFF" strokeWidth="2" />
      <rect x="-17" y="-17" width="34" height="18" rx="4" fill="#BAE6FD" />
      <path d="M-11 8 H11 V16 H-11 Z" fill="#FDE047" />
    </g>,
  ];
  return icons.map((icon, i) => (
    <g key={i} transform={`translate(${(i - 1) * 118} -14)`}>
      {icon}
      <text y="44" textAnchor="middle" fontSize="15" fontWeight="800" fill="#F1F5F9">
        {labels[i]}
      </text>
    </g>
  ));
}
