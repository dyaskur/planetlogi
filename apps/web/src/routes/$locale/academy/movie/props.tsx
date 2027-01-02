import { useRef, type KeyboardEvent, type ReactNode, type SVGProps } from "react";
import { clamp01, easeOut } from "./timeline";

/** Repeatable "random" number from 0 to 1, so every replay looks the same. */
export function noise(i: number, salt = 0): number {
  const n = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

const STAR = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 === 0 ? 1 : 0.62;
  const a = (i * Math.PI) / 5;
  return `${(Math.sin(a) * r).toFixed(3)},${(-Math.cos(a) * r).toFixed(3)}`;
}).join(" ");

export function StarRock({ x, y, r = 14, spin = 0, tone = 0 }: { x: number; y: number; r?: number; spin?: number; tone?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${spin}) scale(${r})`}>
      <polygon points={STAR} fill={tone % 3 === 0 ? "#FBBF24" : tone % 3 === 1 ? "#FCD34D" : "#F59E0B"} stroke="#B45309" strokeWidth="0.2" strokeLinejoin="round" />
      <ellipse cx="-0.24" cy="-0.3" rx="0.2" ry="0.13" fill="#FFFBEB" transform="rotate(-35 -0.24 -0.3)" />
    </g>
  );
}

/** See-through pouch, 84 wide and 96 tall, standing on (0, 0). `closed` ties the neck. */
export function Pouch({ filled, closed, glow = 0, tag = closed > 0.9 }: { filled: number; closed: number; glow?: number; tag?: boolean }) {
  const neck = 33 - 20 * closed;
  const rim = 37 - 15 * closed;
  return (
    <g>
      <ellipse cx="0" cy="1" rx="40" ry="6" fill="#0B1026" opacity="0.35" />
      {glow > 0 ? <ellipse cx="0" cy="-46" rx="60" ry="62" fill="#FDE68A" opacity={0.28 * glow} /> : null}
      <path
        d={`M-39 -10 Q-46 -52 ${-neck} -78 L${-rim} -95 Q0 ${-88 - 10 * closed} ${rim} -95 L${neck} -78 Q46 -52 39 -10 Q37 0 26 0 H-26 Q-37 0 -39 -10 Z`}
        fill="#A78BFA"
        fillOpacity="0.42"
        stroke="#DDD6FE"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {Array.from({ length: Math.min(10, filled) }, (_, i) => {
        const row = i < 4 ? 0 : i < 7 ? 1 : 2;
        const col = row === 0 ? i : (i - 4) % 3;
        return <StarRock key={i} x={(col - (row === 0 ? 1.5 : 1)) * 18} y={-14 - row * 19} r={10} spin={noise(i, 3) * 70} tone={i} />;
      })}
      <path d="M-31 -20 Q-36 -46 -27 -64" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="4" strokeLinecap="round" />
      {closed > 0.3 ? <rect x={-neck - 4} y="-82" width={neck * 2 + 8} height="8" rx="4" fill="#F97316" /> : null}
      {tag ? (
        <g>
          <rect x="-21" y="-46" width="42" height="29" rx="9" fill="#0B1026" stroke="#FBBF24" strokeWidth="2.5" />
          <text x="0" y="-24.5" textAnchor="middle" fontSize="21" fontWeight="800" fill="#FBBF24">
            10
          </text>
        </g>
      ) : null}
    </g>
  );
}

export function Tag({ x, y, text, color, scale = 1 }: { x: number; y: number; text: string; color: string; scale?: number }) {
  if (scale <= 0.01) return null;
  const width = text.length * 9.4 + 26;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x={-width / 2} y="-15" width={width} height="30" rx="15" fill={color} />
      <text x="0" y="5.8" textAnchor="middle" fontSize="16.5" fontWeight="800" fill="#0B1026">
        {text}
      </text>
    </g>
  );
}

export function BigText({ x, y, size = 40, color = "#FFFFFF", opacity = 1, children }: { x: number; y: number; size?: number; color?: string; opacity?: number; children: ReactNode }) {
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={Math.max(0.1, size)}
      fontWeight="800"
      fill={color}
      opacity={opacity}
      stroke="#0B1026"
      strokeWidth={size * 0.16}
      strokeLinejoin="round"
      paintOrder="stroke"
    >
      {children}
    </text>
  );
}

const CONFETTI = ["#FBBF24", "#22D3EE", "#F97316", "#A78BFA", "#34D399", "#FB7185"];

/** One burst that starts at `e` = 0 and lasts about two seconds. */
export function Confetti({ e, x, y }: { e: number; x: number; y: number }) {
  if (e <= 0 || e > 2.4) return null;
  return (
    <g opacity={1 - clamp01((e - 1.6) / 0.8)}>
      {Array.from({ length: 36 }, (_, i) => {
        const angle = noise(i, 1) * Math.PI * 2;
        const speed = 70 + noise(i, 2) * 150;
        const out = easeOut(clamp01(e / 1.4)) * speed;
        return (
          <rect
            key={i}
            x="-4"
            y="-2.5"
            width="8"
            height="5"
            rx="1.5"
            fill={CONFETTI[i % CONFETTI.length]}
            transform={`translate(${x + Math.cos(angle) * out} ${y + Math.sin(angle) * out + 60 * e * e}) rotate(${e * 400 * (noise(i, 4) - 0.5) + i * 40})`}
          />
        );
      })}
    </g>
  );
}

/** Pointing hand that shows the learner where to touch. */
export function HintHand({ x, y, press = 0 }: { x: number; y: number; press?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <circle r={12 + press * 10} fill="#FFFFFF" opacity={0.35 * (1 - press * 0.5)} />
      <path
        d="M-6 0 A6 6 0 0 1 6 0 V17 L22 21 Q29 23 28 31 L25 47 Q23 54 16 54 H3 Q-3 54 -7 49 L-19 33 Q-21 27 -15 26 L-6 31 Z"
        fill="#FFFFFF"
        stroke="#0B1026"
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </g>
  );
}

/** A hand on the button to press next. The button has to be `relative`. */
export function PointAt({ place = "top-[20%] -right-1" }: { place?: string }) {
  return (
    <svg viewBox="-28 -26 62 84" className={`pointer-events-none absolute ${place} z-10 h-16 w-12 motion-safe:animate-bounce`} aria-hidden="true">
      <HintHand x={0} y={0} press={0.6} />
    </svg>
  );
}

/** Pointer travel in screen pixels below which a press counts as a tap, not a drag. */
export const TAP_SLOP = 14;

/** SVG shape that works with touch, mouse and keyboard. */
export function SceneButton({
  label,
  onPress,
  children,
  onPointerDown,
  onPointerUp,
  ...rest
}: { label: string; onPress: () => void; children: ReactNode } & Omit<SVGProps<SVGGElement>, "onClick" | "onKeyDown">) {
  const down = useRef<{ x: number; y: number } | null>(null);
  const handledAt = useRef(-Infinity);
  return (
    <g
      {...rest}
      role="button"
      tabIndex={0}
      aria-label={label}
      className="cursor-pointer [outline:none] focus-visible:[outline:3px_solid_#FBBF24]"
      onPointerDown={(event) => {
        down.current = { x: event.clientX, y: event.clientY };
        onPointerDown?.(event);
      }}
      onPointerUp={(event) => {
        const from = down.current;
        down.current = null;
        onPointerUp?.(event);
        if (!from) return;
        // React here, because phones may send no click for the first tap after a drag.
        handledAt.current = event.timeStamp;
        if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < TAP_SLOP) onPress();
      }}
      onClick={(event) => {
        // Some browsers keep the keyboard focus ring on SVG shapes after a tap.
        if (event.detail > 0) event.currentTarget.blur();
        // Screen readers send only a click. After a tap it is a duplicate.
        if (event.timeStamp - handledAt.current > 600) onPress();
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onPress();
      }}
    >
      {children}
    </g>
  );
}
