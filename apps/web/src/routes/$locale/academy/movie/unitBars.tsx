import type { ReactNode } from "react";
import { clamp01 } from "./timeline";

const INK = "#0B1026";
const LEFT = 80;
const WIDTH = 308;
const TOP = 312;
const ROW = 50;
const HEIGHT = 42;

export type UnitRow = {
  id: string;
  name: string;
  units: number;
  color: string;
  icon: ReactNode;
  /** Whole amount in the row, once it is known. */
  total?: string | null;
  /** Units drawn so far. Leaves out the rest while the bar is being built. */
  shown?: number;
};

/** Middle of one unit, and its width. Both rows use the same width, because units are equal. */
export function unitAt(X: (x: number) => number, rows: readonly { units: number }[], row: number, unit: number) {
  const step = WIDTH / Math.max(...rows.map((r) => r.units));
  const width = X(LEFT + step) - X(LEFT) - 5;
  return { x: X(LEFT + step * unit) + width / 2, y: TOP + row * ROW + HEIGHT / 2, width };
}

/** Dark board at the bottom of the stage. */
export function Board({ X, opacity, children }: { X: (x: number) => number; opacity: number; children: ReactNode }) {
  if (opacity <= 0.01) return null;
  return (
    <g opacity={clamp01(opacity)}>
      <rect x={X(4)} y="302" width={X(396) - X(4)} height="132" rx="18" fill={INK} stroke="#67E8F9" strokeWidth="2.5" />
      {children}
    </g>
  );
}

/** Ratio as a bar model: one row for each quantity, cut into equal units. `cell` draws what a unit holds. */
export function UnitBars({ X, rows, whole, line, cell }: {
  X: (x: number) => number;
  rows: readonly UnitRow[];
  /** Everything together, shown in the free space after the shortest row. */
  whole?: { count: string; name: string } | null;
  /** Calculation under the bars. */
  line?: ReactNode;
  cell?: (row: number, unit: number, width: number) => ReactNode;
}) {
  const shortest = rows.reduce((best, row, i) => (row.units < rows[best]!.units ? i : best), 0);
  const free = unitAt(X, rows, shortest, rows[shortest]!.units);
  const gap = (free.x - free.width / 2 + X(LEFT + WIDTH)) / 2;
  return (
    <g>
      {rows.map((row, r) => (
        <g key={row.id}>
          <g transform={`translate(${X(6)} ${TOP + r * ROW})`} opacity={row.shown === 0 ? 0 : 1}>
            <g transform={`translate(14 ${row.total ? 12 : HEIGHT / 2})`}>{row.icon}</g>
            <text x="25" y={row.total ? 17 : HEIGHT / 2 + 5} fontSize="14" fontWeight="800" fill="#FFFFFF">
              {row.name}
            </text>
            {row.total ? (
              <text x="33" y="38" textAnchor="middle" fontSize="20" fontWeight="800" fill={row.color}>
                {row.total}
              </text>
            ) : null}
          </g>
          {Array.from({ length: row.shown ?? row.units }, (_, i) => {
            const { x, y, width } = unitAt(X, rows, r, i);
            return (
              <g key={i} data-unit={`${row.id}-${i}`} transform={`translate(${x} ${y})`}>
                <rect x={-width / 2} y={-HEIGHT / 2} width={width} height={HEIGHT} rx="8" fill={row.color} fillOpacity="0.2" stroke={row.color} strokeWidth="2.5" />
                {cell?.(r, i, width)}
              </g>
            );
          })}
        </g>
      ))}
      {whole ? (
        <g textAnchor="middle" fontWeight="800">
          <text x={gap} y={free.y + 2} fontSize="24" fill="#FFFFFF">
            {whole.count}
          </text>
          <text x={gap} y={free.y + 17} fontSize="13.5" fill="#CFFAFE">
            {whole.name}
          </text>
        </g>
      ) : null}
      {line ? (
        <text x={X(200)} y="426" textAnchor="middle" fontSize="17" fontWeight="800" fill="#FFFFFF">
          {line}
        </text>
      ) : null}
    </g>
  );
}

/** Amount written in a unit. */
export function UnitText({ children, dim = false }: { children: ReactNode; dim?: boolean }) {
  return (
    <text y="8" textAnchor="middle" fontSize="23" fontWeight="800" fill={dim ? "#94A3B8" : "#FFFFFF"}>
      {children}
    </text>
  );
}
