import { useId, type ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { noise } from "./props";
import { polygonPoints, regularPolygon, type Point } from "./shapesArt";

const INK = "#0B1026";

/** Names the lesson teaches. */
export type ShapeName = "circle" | "triangle" | "square" | "rectangle";
/** Outlines a window can have. The last four look a little like a named shape, but are not one. */
export type WindowShape = ShapeName | "sail" | "plank" | "rhombus" | "trapezoid" | "parallelogram" | "curvy";

/** What a child should call each outline, or null for the look-alikes. */
export const NAME_OF: Record<WindowShape, ShapeName | null> = {
  circle: "circle",
  triangle: "triangle",
  sail: "triangle",
  square: "square",
  rectangle: "rectangle",
  plank: "rectangle",
  rhombus: null,
  trapezoid: null,
  parallelogram: null,
  curvy: null,
};

/** A shutter looks the same again after this many degrees. */
export const TURN_PERIOD: Record<Exclude<ShapeName, "circle">, number> = { triangle: 120, square: 90, rectangle: 180 };

export const SHUTTER_COLORS: Record<ShapeName, string> = { circle: "#A78BFA", triangle: "#FB923C", square: "#34D399", rectangle: "#38BDF8" };

const box = (w: number, h: number): Point[] => [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }];

/** Corners of an outline around (0, 0) before it is turned. A circle has none. */
export function shapeCorners(shape: WindowShape, r: number): Point[] {
  switch (shape) {
    case "circle":
      return [];
    case "triangle":
    case "curvy":
      return regularPolygon(3, r);
    case "sail":
      return [{ x: -0.42 * r, y: -0.95 * r }, { x: 0.66 * r, y: 0.72 * r }, { x: -0.42 * r, y: 0.72 * r }];
    case "square":
      return regularPolygon(4, r);
    case "rectangle":
      return box(0.92 * r, 0.5 * r);
    case "plank":
      return box(0.98 * r, 0.3 * r);
    case "rhombus":
      return [{ x: 0, y: -r }, { x: 0.58 * r, y: 0 }, { x: 0, y: r }, { x: -0.58 * r, y: 0 }];
    case "trapezoid":
      return [{ x: -0.42 * r, y: -0.62 * r }, { x: 0.42 * r, y: -0.62 * r }, { x: 0.95 * r, y: 0.62 * r }, { x: -0.95 * r, y: 0.62 * r }];
    case "parallelogram":
      return [{ x: -0.45 * r, y: -0.5 * r }, { x: r, y: -0.5 * r }, { x: 0.45 * r, y: 0.5 * r }, { x: -r, y: 0.5 * r }];
  }
}

/** SVG path of an outline. */
export function shapePath(shape: WindowShape, r: number): string {
  if (shape === "circle") {
    const c = r * 0.86;
    return `M0 ${-c} A${c} ${c} 0 0 1 0 ${c} A${c} ${c} 0 0 1 0 ${-c} Z`;
  }
  const corners = shapeCorners(shape, r);
  if (shape === "curvy") {
    const [a, b, c] = corners as [Point, Point, Point];
    const bulge = (p: Point, q: Point) => `Q${((p.x + q.x) * 0.95).toFixed(1)} ${((p.y + q.y) * 0.95).toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} ${bulge(a, b)} ${bulge(b, c)} ${bulge(c, a)} Z`;
  }
  return `M${polygonPoints(corners).replaceAll(" ", " L")} Z`;
}

/** Plain outline, for icons. `marks` draws the square corners. */
export function ShapeIcon({ shape, r, turn = 0, fill, marks = false }: { shape: WindowShape; r: number; turn?: number; fill: string; marks?: boolean }) {
  return (
    <g transform={`rotate(${turn})`}>
      <path d={shapePath(shape, r)} fill={fill} stroke="#FFFFFF" strokeWidth="2.5" strokeLinejoin="round" />
      {marks ? <CornerMarks shape={shape} r={r} size={Math.max(5, r * 0.2)} /> : null}
    </g>
  );
}

/** Small L in every corner of a square or rectangle, to show that the corner is square. */
function CornerMarks({ shape, r, size }: { shape: WindowShape; r: number; size: number }) {
  return shapeCorners(shape, r).map((p, i) => {
    const sx = -Math.sign(p.x);
    const sy = -Math.sign(p.y);
    return <path key={i} d={`M${p.x + sx * (size + 2)} ${p.y + sy * 2} v${sy * size} h${-sx * size}`} fill="none" stroke={INK} strokeWidth="2.2" />;
  });
}

/** Hole in the station wall with warm light inside. */
export function WindowHole({ shape, r, turn }: { shape: WindowShape; r: number; turn: number }) {
  const d = shapePath(shape, r);
  return (
    <g transform={`rotate(${turn})`}>
      <path d={d} fill="none" stroke="#475569" strokeWidth={r * 0.2 + 6} strokeLinejoin="round" />
      <path d={d} fill="#FDE68A" stroke="#F8FAFC" strokeWidth="3" strokeLinejoin="round" />
      <path d={d} transform="scale(.72)" fill="#FEF9C3" />
    </g>
  );
}

/** Metal shutter with slats. The slats turn with it, so a small turn is easy to see. Shapes without a name are grey. */
export function Shutter({ name, shape, r, turn, opacity = 1 }: { name: ShapeName | null; shape: WindowShape; r: number; turn: number; opacity?: number }) {
  const uid = useId().replace(/:/g, "");
  const d = shapePath(shape, r);
  const gap = Math.max(9, r * 0.24);
  const slats = Math.ceil((r * 1.1) / gap);
  return (
    <g data-testid="shutter" data-turn={turn} transform={`rotate(${turn})`} opacity={opacity}>
      <defs>
        <clipPath id={`${uid}cut`}>
          <path d={d} />
        </clipPath>
      </defs>
      <path d={d} fill={name ? SHUTTER_COLORS[name] : "#94A3B8"} stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <g clipPath={`url(#${uid}cut)`} stroke={INK} strokeOpacity="0.4" strokeWidth="2">
        {Array.from({ length: slats * 2 + 1 }, (_, i) => (
          <path key={i} d={`M${-r * 1.1} ${(i - slats) * gap} H${r * 1.1}`} />
        ))}
      </g>
      <circle r={Math.max(3, r * 0.08)} fill="#F8FAFC" stroke={INK} strokeWidth="2" />
    </g>
  );
}

/** Part of the station's outside wall, centred on (0, 0). */
export function StationWall({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  return (
    <g>
      <ellipse cy={h / 2 + 5} rx={w / 2 + 6} ry="10" fill={INK} opacity="0.35" />
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="22" fill="#94A3C8" stroke="#475569" strokeWidth="4" />
      <rect x={-w / 2 + 8} y={-h / 2 + 8} width={w - 16} height={h - 16} rx="15" fill="#A9B7D9" />
      {[-1, 1].flatMap((sx) => [-1, 1].map((sy) => <circle key={`${sx}${sy}`} cx={sx * (w / 2 - 14)} cy={sy * (h / 2 - 14)} r="3.5" fill="#64748B" />))}
      {children}
    </g>
  );
}

/** Blowing dust. `k` runs from 0 (clear) to 1 (storm). With `calm` the dust hangs still. */
export function DustStorm({ k, wall, view, calm }: { k: number; wall: number; view: MovieView; calm: boolean }) {
  if (k <= 0) return null;
  const span = view.w + 160;
  return (
    <g data-testid="dust" opacity={k} pointerEvents="none">
      {Array.from({ length: 16 }, (_, i) => {
        const y = 96 + noise(i, 31) * 300;
        const go = calm ? 0 : wall * (130 + noise(i, 32) * 120);
        const x = view.x - 80 + ((noise(i, 33) * span + go) % span);
        return <path key={i} d={`M${x} ${y} q18 -7 36 0 t36 0`} fill="none" stroke="#FDBA74" strokeOpacity="0.55" strokeWidth={2.5 + noise(i, 34) * 3} strokeLinecap="round" />;
      })}
    </g>
  );
}

/** Dark card at the top of the stage. */
export function ShapeBoard({ opacity, children }: { opacity: number; children: ReactNode }) {
  return (
    <g transform="translate(200 54)" opacity={opacity}>
      <rect x="-184" y="-46" width="368" height="92" rx="18" fill={INK} fillOpacity="0.94" stroke="#818CF8" strokeWidth="3" />
      {children}
    </g>
  );
}

/** Label with one word per line, so long names stay apart. */
export function ShapeLabel({ x, y, text, color = "#F1F5F9" }: { x: number; y: number; text: string; color?: string }) {
  return (
    <text textAnchor="middle" fontSize="13.5" fontWeight="800" fill={color}>
      {text.split(" ").map((part, i) => (
        <tspan key={i} x={x} y={y + i * 14}>
          {part}
        </tspan>
      ))}
    </text>
  );
}

/** Things at home with these shapes: a floor tile, a door and a plate. */
export function RealShapes({ tile, door, plate }: { tile: string; door: string; plate: string }) {
  return (
    <g>
      <g transform="translate(-118 -13)">
        <g transform="rotate(45)">
          <rect x="-18" y="-18" width="36" height="36" fill="#34D399" stroke="#FFFFFF" strokeWidth="2.5" />
          <path d="M-18 0 H18 M0 -18 V18" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="2" />
        </g>
      </g>
      <g transform="translate(0 -13)">
        <rect x="-14" y="-26" width="28" height="52" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="2.5" />
        <circle cx="8" cy="2" r="2.5" fill={INK} />
      </g>
      <g transform="translate(118 -13)">
        <circle r="25" fill="#A78BFA" stroke="#FFFFFF" strokeWidth="2.5" />
        <circle r="15" fill="none" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="2" />
      </g>
      <ShapeLabel x={-118} y={33} text={tile} />
      <ShapeLabel x={0} y={33} text={door} />
      <ShapeLabel x={118} y={33} text={plate} />
    </g>
  );
}
