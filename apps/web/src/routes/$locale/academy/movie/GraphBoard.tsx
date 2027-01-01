import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BigText } from "./props";

type Row = { count: number; spaced?: boolean; large?: boolean; marked?: number; slots?: number; columns?: number };
const colors = ["#ff8092", "#64ddff", "#80efb3"];

export function StarSticker({ scale = 1 }: { scale?: number }) {
  return (
    <g transform={`scale(${scale})`}>
      <path
        d="M0 -12 3 -4 12 -3 5 3 7 11 0 7 -7 11 -5 3 -12 -3 -3 -4Z"
        strokeLinejoin="round"
        fill="#ffd353"
        stroke="#fff3be"
        strokeWidth="2"
      />
      <path d="M-6 -2 -2 -2 0 -7" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

/** Numbered tabs identify the rows even without colour. Empty slots do not count. */
export function GraphBoard({ rows, children, tilt = 0 }: { rows: Row[]; children?: ReactNode; tilt?: number }) {
  const { t } = useTranslation("academy");
  return (
    <g transform={`rotate(${tilt} 200 145)`}>
      <rect x="15" y="58" width="370" height="185" rx="24" fill="#39297b" stroke="#161338" strokeWidth="5" />
      <rect x="15" y="51" width="370" height="184" rx="24" fill="#191542" stroke="#b4a4ff" strokeWidth="4" />
      {children}
      {rows.map(({ count, spaced, large, marked = 0, slots = count, columns = slots }, r) => {
        const y = rows.length === 3 ? 91 + r * 52 : 125 + r * 66;
        return (
          <g
            key={r}
            role="img"
            aria-label={t("movie.graphBoard.row", { row: r + 1, stars: count, empty: Math.max(0, slots - count) })}
            transform={`translate(0 ${y})`}
          >
            <rect x="29" y="-22" width="342" height="44" rx="15" fill="#302966" />
            <circle cx="53" r="18" fill={colors[r]} />
            <BigText x={53} y={0} size={21}>
              {r + 1}
            </BigText>
            {Array.from({ length: Math.max(slots, count) }, (_, i) => (
              <g
                key={i}
                transform={`translate(${91 + i * (spaced ? 254 / Math.max(1, slots - 1) : Math.min(42, 255 / Math.max(1, columns - 1)))} 0)`}
              >
                {i < marked ? (
                  <rect x="-14" y="-18" width="28" height="36" rx="8" stroke="#79ffda" strokeWidth="2" fill="#11666c" />
                ) : null}
                {i < count ? (
                  <StarSticker scale={large ? 1.55 : 1} />
                ) : (
                  <circle r="11" stroke="#c4b5fd" strokeDasharray="4 3" strokeWidth="2" fill="none" />
                )}
              </g>
            ))}
          </g>
        );
      })}
    </g>
  );
}
