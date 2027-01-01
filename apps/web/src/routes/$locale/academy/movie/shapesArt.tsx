import { type ReactNode } from "react";
import { SceneButton } from "./props";

export type Point = { x: number; y: number };
export type Segment = {
  index: number;
  from: Point;
  to: Point;
  mid: Point;
  /** Outward unit normal for placing badges or flags outside the edge. */
  out: Point;
  angleDeg: number;
};

/** Vertices of a regular polygon centered at (0, 0). `startAngleDeg` defaults to a flat top or point-up orientation. */
export function regularPolygon(sides: number, radius: number, startAngleDeg?: number): Point[] {
  const offset =
    startAngleDeg ??
    (sides === 3 ? -90 : sides === 4 ? -135 : sides === 5 ? -90 : -60);
  return Array.from({ length: sides }, (_, i) => {
    const rad = ((offset + (i * 360) / sides) * Math.PI) / 180;
    return { x: Math.cos(rad) * radius, y: Math.sin(rad) * radius };
  });
}

/** Ordered straight sides around a polygon, with outward normals for badges. */
export function polygonSegments(vertices: readonly Point[]): Segment[] {
  return vertices.map((from, index) => {
    const to = vertices[(index + 1) % vertices.length]!;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    // Vertices are clockwise in SVG coordinates (y down), so outward normal is (dy/len, -dx/len).
    const nx = dy / len;
    const ny = -dx / len;
    // Ensure outward normal points away from (0, 0).
    const dot = nx * mid.x + ny * mid.y;
    const sign = dot >= 0 ? 1 : -1;
    return {
      index,
      from,
      to,
      mid,
      out: { x: nx * sign, y: ny * sign },
      angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
    };
  });
}

export const polygonPoints = (vertices: readonly Point[]) =>
  vertices.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

/** Reusable 2D shape glyph (polygon or circle) for icons, patches, and lesson diagrams. */
export function ShapeGlyph({
  sides,
  radius = 30,
  rotation = 0,
  fill = "#38BDF8",
  stroke = "#FFFFFF",
  strokeWidth = 3,
  dashed = false,
  corners = false,
}: {
  sides: number;
  radius?: number;
  rotation?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  dashed?: boolean;
  corners?: boolean;
}) {
  if (sides === 0) {
    return (
      <circle
        r={radius}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashed ? "6 4" : undefined}
      />
    );
  }
  const pts = regularPolygon(sides, radius);
  return (
    <g transform={rotation ? `rotate(${rotation})` : undefined}>
      <polygon
        points={polygonPoints(pts)}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeDasharray={dashed ? "6 4" : undefined}
      />
      {corners
        ? pts.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="3.5" fill="#FDE68A" stroke="#0B1026" strokeWidth="1.5" />
          ))
        : null}
    </g>
  );
}

/** Small flag marker placed on the starting side so learners do not count it twice. */
export function StartFlag({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale})`} pointerEvents="none">
      <line x1="0" y1="9" x2="0" y2="-11" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
      <polygon points="0,-11 14,-6 0,-1" fill="#F97316" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  );
}

/**
 * Interactive polygon whose straight sides can be traced or marked one by one.
 * Reused across shape lessons (`g1-sh-l1`, and extensible for `g1-sh-l2`).
 */
export function TraceablePolygon({
  sides,
  radius = 62,
  fill = "#0B1026",
  markedOrder,
  startEdgeIndex,
  showNumbers = true,
  interactive = false,
  edgeLabel,
  onPressEdge,
  center,
}: {
  sides: number;
  radius?: number;
  fill?: string;
  /** Ordered list of edge indices tapped so far (index 0 in this array is counted side #1). */
  markedOrder: readonly number[];
  /** Edge index showing the start flag (defaults to markedOrder[0]). */
  startEdgeIndex?: number;
  /** Show 1..N numbers on counted edges, or checkmarks when `false`. */
  showNumbers?: boolean;
  interactive?: boolean;
  edgeLabel?: (edgeIndex: number, countPos: number) => string;
  onPressEdge?: (edgeIndex: number) => void;
  center?: ReactNode;
}) {
  const vertices = regularPolygon(sides, radius);
  const segments = polygonSegments(vertices);
  const flagEdge = startEdgeIndex ?? markedOrder[0];

  return (
    <g>
      <polygon points={polygonPoints(vertices)} fill={fill} stroke="#475569" strokeWidth="3" strokeLinejoin="round" />
      {segments.map((seg) => {
        const orderPos = markedOrder.indexOf(seg.index);
        const counted = orderPos >= 0;
        const isStart = flagEdge === seg.index;
        const badgeDist = 20;
        const bx = seg.mid.x + seg.out.x * badgeDist;
        const by = seg.mid.y + seg.out.y * badgeDist;

        const edgeArt = (
          <g>
            <line
              x1={seg.from.x}
              y1={seg.from.y}
              x2={seg.to.x}
              y2={seg.to.y}
              stroke={counted ? (isStart ? "#FB923C" : "#34D399") : "#94A3B8"}
              strokeWidth={counted ? 7 : 4}
              strokeLinecap="round"
              strokeDasharray={counted ? undefined : "7 6"}
            />
            {counted ? (
              <g data-testid="side-mark" transform={`translate(${bx.toFixed(1)} ${by.toFixed(1)})`}>
                <circle r="13" fill={isStart ? "#F97316" : "#10B981"} stroke="#FFFFFF" strokeWidth="2.2" />
                {showNumbers ? (
                  <text y="5" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
                    {orderPos + 1}
                  </text>
                ) : (
                  <path d="M-5 0.5 L-1.5 4 L5.5 -4" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                )}
              </g>
            ) : null}
            {isStart ? (
              <StartFlag x={seg.mid.x + seg.out.x * (counted ? 37 : 22)} y={seg.mid.y + seg.out.y * (counted ? 37 : 22)} />
            ) : null}
          </g>
        );

        if (!interactive || !onPressEdge || !edgeLabel) {
          return <g key={seg.index}>{edgeArt}</g>;
        }
        const segLen = Math.hypot(seg.to.x - seg.from.x, seg.to.y - seg.from.y);
        return (
          <SceneButton
            key={seg.index}
            data-testid={`edge-${seg.index}`}
            label={edgeLabel(seg.index, orderPos + 1)}
            onPress={() => onPressEdge(seg.index)}
          >
            {/* Filled transparent hit rect so horizontal/vertical edges keep a non-zero SVG bounding box and >= 48px touch target. */}
            <rect
              x={(-segLen / 2).toFixed(1)}
              y="-17"
              width={segLen.toFixed(1)}
              height="34"
              rx="12"
              fill="transparent"
              transform={`translate(${seg.mid.x.toFixed(1)} ${seg.mid.y.toFixed(1)}) rotate(${seg.angleDeg.toFixed(1)})`}
            />
            {edgeArt}
          </SceneButton>
        );
      })}
      {/* Corner dots on top of edges so straight segments clearly run corner to corner. */}
      {vertices.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="5.5" fill="#FDE68A" stroke="#0B1026" strokeWidth="2" pointerEvents="none" />
      ))}
      {center}
    </g>
  );
}

/** Rover side panel with a shaped hatch opening and optional howling wind streaks. */
export function RoverHull({
  x,
  y,
  wind = 0,
  wall = 0,
  calm = false,
  sealed = false,
  children,
}: {
  x: number;
  y: number;
  wind?: number;
  wall?: number;
  calm?: boolean;
  sealed?: boolean;
  children?: ReactNode;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {/* Shadow */}
      <ellipse cx="0" cy="116" rx="112" ry="14" fill="#0B1026" opacity="0.35" />
      {/* Wheels */}
      <g transform="translate(-72 104)">
        <circle r="24" fill="#1E293B" stroke="#94A3B8" strokeWidth="4" />
        <circle r="9" fill="#FBBF24" />
      </g>
      <g transform="translate(72 104)">
        <circle r="24" fill="#1E293B" stroke="#94A3B8" strokeWidth="4" />
        <circle r="9" fill="#FBBF24" />
      </g>
      {/* Main rover cabin */}
      <rect x="-106" y="-92" width="212" height="190" rx="28" fill="#E2E8F0" stroke="#475569" strokeWidth="4" />
      {/* Top stripe & antenna */}
      <path d="M-106 -52 H106" stroke="#38BDF8" strokeWidth="10" />
      <line x1="68" y1="-92" x2="68" y2="-122" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
      <circle cx="68" cy="-126" r="7" fill={sealed ? "#34D399" : "#F97316"} stroke="#FFFFFF" strokeWidth="2" />
      {/* Corner rivets */}
      {[
        [-88, -74],
        [88, -74],
        [-88, 78],
        [88, 78],
      ].map(([rx, ry], i) => (
        <circle key={i} cx={rx} cy={ry} r="4.5" fill="#94A3B8" />
      ))}
      {/* Hatch frame */}
      <rect x="-82" y="-36" width="164" height="122" rx="18" fill="#CBD5E1" stroke="#64748B" strokeWidth="3" />
      {/* Wind streaks blowing into the open hatch (behind side badges/flags) */}
      {wind > 0.02 ? (
        <g opacity={wind} pointerEvents="none">
          {[-26, 2, 28].map((wy, i) => {
            const shift = calm ? 0 : ((wall * 95 + i * 27) % 66) - 33;
            return (
              <path
                key={i}
                d={`M${90 - shift} ${25 + wy} Q${62 - shift} ${18 + wy} ${34 - shift} ${25 + wy}`}
                fill="none"
                stroke="#BAE6FD"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            );
          })}
        </g>
      ) : null}
      {/* Hatch content (hole / traceable polygon / fitted patch) */}
      <g transform="translate(0 25)">{children}</g>
    </g>
  );
}

/** Real-life 2D shape cards shown in the closing recap (triangle sign, book cover, round wheel). */
export function RealLifeShapes({
  signLabel,
  bookLabel,
  wheelLabel,
}: {
  signLabel: string;
  bookLabel: string;
  wheelLabel: string;
}) {
  return (
    <g>
      {/* Triangle traffic sign: 3 sides */}
      <g transform="translate(-102 0)">
        <ShapeGlyph sides={3} radius={26} fill="#FDE68A" stroke="#DC2626" strokeWidth={4} />
        <text y="7" textAnchor="middle" fontSize="18" fontWeight="800" fill="#0B1026">
          3
        </text>
        <text y="42" textAnchor="middle" fontSize="13" fontWeight="700" fill="#E2E8F0">
          {signLabel}
        </text>
      </g>
      {/* Book cover (square/rectangle): 4 sides */}
      <g transform="translate(0 0)">
        <rect x="-24" y="-20" width="48" height="40" rx="2" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="3.5" />
        <text y="6" textAnchor="middle" fontSize="18" fontWeight="800" fill="#0B1026">
          4
        </text>
        <text y="42" textAnchor="middle" fontSize="13" fontWeight="700" fill="#E2E8F0">
          {bookLabel}
        </text>
      </g>
      {/* Round wheel (circle): 0 straight sides */}
      <g transform="translate(102 0)">
        <ShapeGlyph sides={0} radius={24} fill="#A78BFA" stroke="#FFFFFF" strokeWidth={3.5} />
        <text y="6" textAnchor="middle" fontSize="18" fontWeight="800" fill="#0B1026">
          0
        </text>
        <text y="42" textAnchor="middle" fontSize="13" fontWeight="700" fill="#E2E8F0">
          {wheelLabel}
        </text>
      </g>
    </g>
  );
}
