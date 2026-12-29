import type { MouseEvent } from "react";
import type { DiffTarget, SceneObject } from "@planetlogi/api-client";

const VIEW_W = 400;
const VIEW_H = 260;

function renderObjectShape(obj: SceneObject) {
  const accent = obj.accent ?? "#E2E8F0";
  switch (obj.kind) {
    case "ringed_planet":
      return (
        <>
          <circle cx={0} cy={0} r={16} fill={obj.color} />
          <ellipse cx={0} cy={0} rx={26} ry={6} fill="none" stroke={accent} strokeWidth={2.5} />
        </>
      );
    case "planet":
      return (
        <>
          <circle cx={0} cy={0} r={13} fill={obj.color} />
          <circle cx={-4} cy={-4} r={3.5} fill={accent} opacity={0.65} />
        </>
      );
    case "star":
      return (
        <polygon
          points="0,-14 4,-4 14,-4 6,3 9,13 0,7 -9,13 -6,3 -14,-4 -4,-4"
          fill={obj.color}
          stroke={accent}
          strokeWidth={1}
        />
      );
    case "comet":
      return (
        <>
          <polygon points="-22,0 -2,-7 -2,7" fill={accent} opacity={0.7} />
          <circle cx={2} cy={0} r={7} fill={obj.color} />
        </>
      );
    case "moon":
      return (
        <path
          d="M-4,-12 A12,12 0 1,1 -4,12 A9,9 0 1,0 -4,-12 Z"
          fill={obj.color}
          stroke={accent}
          strokeWidth={0.8}
        />
      );
    case "rocket":
      return (
        <>
          <path d="M-8,-6 Q0,-20 8,-6 L8,10 L-8,10 Z" fill={obj.color} />
          <circle cx={0} cy={0} r={4} fill={accent} />
          <polygon points="-8,4 -14,13 -8,10" fill="#EF4444" />
          <polygon points="8,4 14,13 8,10" fill="#EF4444" />
        </>
      );
    case "satellite":
      return (
        <>
          <rect x={-17} y={-4} width={10} height={8} rx={1} fill={accent} />
          <rect x={7} y={-4} width={10} height={8} rx={1} fill={accent} />
          <rect x={-5} y={-6} width={10} height={12} rx={2} fill={obj.color} />
          <line x1={0} y1={-6} x2={0} y2={-12} stroke={obj.color} strokeWidth={2} />
        </>
      );
    case "nebula":
      return (
        <>
          <ellipse cx={-4} cy={0} rx={14} ry={9} fill={obj.color} opacity={0.65} />
          <ellipse cx={5} cy={2} rx={10} ry={7} fill={accent} opacity={0.55} />
        </>
      );
    case "ufo":
      return (
        <>
          <path d="M-7,-2 A7,7 0 0,1 7,-2 Z" fill={accent} />
          <ellipse cx={0} cy={2} rx={15} ry={6} fill={obj.color} />
          <circle cx={-6} cy={3} r={1.8} fill="#FFFFFF" />
          <circle cx={0} cy={4} r={1.8} fill="#FFFFFF" />
          <circle cx={6} cy={3} r={1.8} fill="#FFFFFF" />
        </>
      );
    case "asteroid":
      return (
        <polygon
          points="-11,-5 -3,-12 9,-8 12,3 4,11 -8,9 -13,1"
          fill={obj.color}
          stroke={accent}
          strokeWidth={1.5}
        />
      );
    case "meteor":
      return (
        <>
          <line x1={-15} y1={-8} x2={0} y2={0} stroke={accent} strokeWidth={4} strokeLinecap="round" opacity={0.75} />
          <circle cx={4} cy={2} r={7} fill={obj.color} />
        </>
      );
    case "beacon":
      return (
        <>
          <line x1={0} y1={12} x2={0} y2={-6} stroke={obj.color} strokeWidth={3} />
          <circle cx={0} cy={-8} r={5} fill={accent} />
          <circle cx={0} cy={-8} r={10} fill="none" stroke={obj.color} strokeWidth={1.5} strokeDasharray="3 3" />
        </>
      );
    case "telescope":
      return (
        <>
          <line x1={-6} y1={12} x2={0} y2={2} stroke={accent} strokeWidth={2.5} />
          <line x1={6} y1={12} x2={0} y2={2} stroke={accent} strokeWidth={2.5} />
          <rect x={-12} y={-5} width={22} height={8} rx={2} fill={obj.color} />
          <circle cx={10} cy={-1} r={3.5} fill={accent} />
        </>
      );
    case "dome":
      return (
        <>
          <path d="M-16,10 A16,16 0 0,1 16,10 Z" fill={obj.color} />
          <rect x={-4} y={0} width={8} height={10} rx={2} fill={accent} opacity={0.65} />
        </>
      );
    case "antenna":
      return (
        <>
          <line x1={0} y1={12} x2={0} y2={-10} stroke={obj.color} strokeWidth={3} strokeLinecap="round" />
          <path d="M-8,-6 Q0,-15 8,-6" fill="none" stroke={accent} strokeWidth={2} />
          <circle cx={0} cy={-10} r={3} fill={obj.color} />
        </>
      );
    case "crater":
      return (
        <>
          <ellipse cx={0} cy={0} rx={16} ry={7} fill={obj.color} />
          <ellipse cx={0} cy={1} rx={10} ry={4} fill={accent} />
        </>
      );
    case "solar_panel":
      return (
        <>
          <line x1={0} y1={12} x2={0} y2={2} stroke="#94A3B8" strokeWidth={2.5} />
          <rect x={-14} y={-8} width={28} height={12} rx={2} fill={obj.color} stroke={accent} strokeWidth={1.5} />
          <line x1={-5} y1={-8} x2={-5} y2={4} stroke={accent} strokeWidth={1} />
          <line x1={5} y1={-8} x2={5} y2={4} stroke={accent} strokeWidth={1} />
        </>
      );
    case "rover":
      return (
        <>
          <rect x={-14} y={-6} width={28} height={12} rx={4} fill={obj.color} />
          <circle cx={-8} cy={8} r={4.5} fill={accent} />
          <circle cx={8} cy={8} r={4.5} fill={accent} />
          <line x1={6} y1={-6} x2={6} y2={-13} stroke={accent} strokeWidth={2} />
        </>
      );
    case "flag":
      return (
        <>
          <line x1={-6} y1={13} x2={-6} y2={-11} stroke="#E2E8F0" strokeWidth={2.5} strokeLinecap="round" />
          <polygon points="-5,-11 11,-5 -5,1" fill={obj.color} stroke={accent} strokeWidth={0.8} />
        </>
      );
    default:
      return <circle cx={0} cy={0} r={10} fill={obj.color} />;
  }
}

export function CosmicScene({
  objects,
  foundPoints,
  hotspotObjects,
  onTapNormalized,
  targetLabel,
  sceneTestId,
}: {
  objects: SceneObject[];
  foundPoints?: DiffTarget[];
  hotspotObjects?: SceneObject[];
  onTapNormalized?: (x: number, y: number) => void;
  targetLabel?: (id: number) => string;
  sceneTestId?: string;
}) {
  function handleClick(e: MouseEvent<SVGSVGElement>) {
    if (!onTapNormalized) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    onTapNormalized(Math.max(0, Math.min(1, nx)), Math.max(0, Math.min(1, ny)));
  }

  const found = foundPoints ?? [];
  const hotspots = onTapNormalized ? (hotspotObjects ?? objects) : [];

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      onClick={handleClick}
      data-testid={sceneTestId}
      className={`w-full rounded-2xl border border-indigo-400/30 bg-[#0B1026] select-none ${
        onTapNormalized ? "cursor-crosshair" : ""
      }`}
    >
      {/* Subtle background starfield */}
      <circle cx="28" cy="22" r="1.4" fill="#CBD5E1" opacity="0.6" />
      <circle cx="110" cy="30" r="1.2" fill="#E2E8F0" opacity="0.5" />
      <circle cx="195" cy="18" r="1.5" fill="#CBD5E1" opacity="0.6" />
      <circle cx="290" cy="26" r="1.2" fill="#E2E8F0" opacity="0.5" />
      <circle cx="372" cy="38" r="1.5" fill="#CBD5E1" opacity="0.6" />
      <circle cx="60" cy="115" r="1.1" fill="#E2E8F0" opacity="0.45" />
      <circle cx="250" cy="118" r="1.3" fill="#CBD5E1" opacity="0.5" />

      {/* Moon terrain backdrop */}
      <path d="M0 198 Q100 172 200 194 T400 186 L400 260 L0 260 Z" fill="#1E2A55" />

      {/* Procedural scene objects */}
      {objects.map((obj) => {
        const cx = obj.x * VIEW_W;
        const cy = obj.y * VIEW_H;
        return (
          <g
            key={obj.id}
            data-object-id={obj.id}
            data-object-kind={obj.kind}
            transform={`translate(${cx} ${cy}) rotate(${obj.rotation}) scale(${obj.scale})`}
          >
            {renderObjectShape(obj)}
          </g>
        );
      })}

      {/* Found-target rings */}
      {found.map((pt) => (
        <circle
          key={pt.id}
          cx={pt.x * VIEW_W}
          cy={pt.y * VIEW_H}
          r={Math.max(20, pt.radius * VIEW_H)}
          fill="none"
          stroke="#10B981"
          strokeWidth={3.5}
        />
      ))}

      {/* Focus-only outline for keyboard hotspots */}
      <style>{`
        .sight-hotspot:focus-visible {
          stroke: #22d3ee;
        }
      `}</style>
      {hotspots.map((obj, idx) => {
        const cx = obj.x * VIEW_W;
        const cy = obj.y * VIEW_H;
        return (
          <rect
            key={obj.id}
            className="sight-hotspot"
            x={cx - 24}
            y={cy - 22}
            width={48}
            height={44}
            rx={10}
            fill="transparent"
            strokeDasharray="5 5"
            strokeWidth={2}
            role="button"
            tabIndex={0}
            aria-label={targetLabel ? targetLabel(idx + 1) : String(idx + 1)}
            onClick={(e) => {
              e.stopPropagation();
              onTapNormalized?.(obj.x, obj.y);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onTapNormalized?.(obj.x, obj.y);
              }
            }}
          />
        );
      })}
    </svg>
  );
}
