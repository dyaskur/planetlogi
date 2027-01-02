import { clamp01, easeInOut, lerp } from "./timeline";

const SHELL_PATH = "M-7 17 Q-31 -5 -15 -14 Q0 -26 15 -14 Q31 -5 7 17Z";
const SHELL_RIBS = "M0 14V-13M-4 12L-13 -7M4 12L13 -7";

/** One large countable shell on the market counter tray. */
export function TrayShell({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <g data-shell="" transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d={SHELL_PATH} fill="#ffad96" stroke="#fff2ca" strokeWidth="3" />
      <path d={SHELL_RIBS} stroke="#a43e5d" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

/** Small decorative shell icon for price tags (not counted as a tray shell). */
function MiniShell({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(0.35)`}>
      <path d={SHELL_PATH} fill="#ffad96" stroke="#8c2d4a" strokeWidth="4" />
      <path d={SHELL_RIBS} stroke="#8c2d4a" strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

/** Cream price tag showing how many shells an item costs. */
function PriceTag({ x, y, price, tieTo }: { x: number; y: number; price: number; tieTo: readonly [number, number] }) {
  return (
    <g data-price-tag="">
      <line x1={tieTo[0]} y1={tieTo[1]} x2={x + 4} y2={y} stroke="#ffe49e" strokeWidth="2" strokeLinecap="round" />
      <rect x={x} y={y - 13} width="50" height="26" rx="8" fill="#fff7dc" stroke="#8c4f1e" strokeWidth="2.5" />
      <circle cx={x + 6} cy={y} r="2.2" fill="#8c4f1e" />
      <text
        x={x + 20}
        y={y + 0.5}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="17"
        fontWeight="900"
        fill="#1e1b4b"
      >
        {price}
      </text>
      <MiniShell x={x + 38} y={y + 0.5} />
    </g>
  );
}

/** Small four-point sparkle for an empty stand after an item is bought or tidied. */
function Sparkle({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <path
      d="M0 -10 Q1.5 -1.5 10 0 Q1.5 1.5 0 10 Q-1.5 1.5 -10 0 Q-1.5 -1.5 0 -10 Z"
      fill="#fde68a"
      transform={`translate(${x} ${y}) scale(${scale})`}
    />
  );
}

/** Striped market awning, stall posts, upper shell counter tray, and lower display table. */
export function MarketStall({ nextStall }: { nextStall: boolean }) {
  const stripe = nextStall ? "#258f8a" : "#d94f5c";
  return (
    <g data-market-stall="">
      {/* Stall posts connecting awning to counter tray */}
      <rect x="20" y="46" width="10" height="160" rx="4" fill="#9a6439" stroke="#4f2d14" strokeWidth="2" />
      <rect x="370" y="46" width="10" height="160" rx="4" fill="#9a6439" stroke="#4f2d14" strokeWidth="2" />

      {/* Striped awning with scalloped lower edge */}
      <rect x="8" y="10" width="384" height="8" rx="4" fill="#7c4724" stroke="#3c1f0e" strokeWidth="2" />
      {Array.from({ length: 10 }, (_, i) => {
        const sx = 10 + i * 38;
        const color = i % 2 === 0 ? stripe : "#fff2d1";
        return (
          <g key={i}>
            <rect x={sx} y="18" width="38" height="26" fill={color} />
            <path d={`M${sx} 44 A19 9 0 0 0 ${sx + 38} 44 Z`} fill={color} stroke="#3c1f0e" strokeWidth="1.5" />
          </g>
        );
      })}
      <rect x="10" y="18" width="380" height="5" fill="#1e1235" opacity="0.16" />
      <path d="M10 18 V44 M390 18 V44" stroke="#3c1f0e" strokeWidth="2" />
      <polygon
        points="362,24 364,29 369,29.5 365,33 366.5,38 362,35.2 357.5,38 359,33 355,29.5 360,29"
        fill="#fbbf24"
        stroke="#7c4724"
        strokeWidth="1.2"
      />

      {/* Upper counter tray where shells are counted */}
      <rect x="16" y="56" width="368" height="150" rx="22" fill="#422841" stroke="#ffb563" strokeWidth="5" />
      <rect x="12" y="203" width="376" height="7" rx="3.5" fill="#b97843" stroke="#5a3317" strokeWidth="2" />

      {/* Lower wooden display table on the right of Ali */}
      <ellipse cx="265" cy="432" rx="114" ry="5" fill="#1d144a" opacity="0.45" />
      <rect x="158" y="416" width="10" height="16" rx="3" fill="#8c542c" stroke="#4a2810" strokeWidth="2" />
      <rect x="362" y="416" width="10" height="16" rx="3" fill="#8c542c" stroke="#4a2810" strokeWidth="2" />
      <rect x="144" y="406" width="242" height="12" rx="5" fill="#c2834b" stroke="#5a3317" strokeWidth="2.5" />
      <path d="M160 412 H242 M276 412 H370" stroke="#9a5e2f" strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

const BOXES = [
  // Carry the top box first so nothing floats in mid-air while the stack moves across.
  { from: [177, 387], to: [222, 406], start: 0, span: 0.44 },
  { from: [190, 406], to: [248, 406], start: 0.28, span: 0.44 },
  { from: [164, 406], to: [235, 387], start: 0.56, span: 0.44 },
] as const;

function CargoBox({ x, y, tilt }: { x: number; y: number; tilt: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`}>
      <rect x="-12" y="-19" width="24" height="19" rx="3" fill="#d9934c" stroke="#6b3b14" strokeWidth="2" />
      <rect x="-3" y="-19" width="6" height="19" fill="#f7d08a" opacity="0.85" />
      <line x1="-12" y1="-10" x2="12" y2="-10" stroke="#8f5120" strokeWidth="1.5" />
    </g>
  );
}

/** Three market boxes that visibly move across the bench during cue `help`. */
export function MarketBoxes({ phase, progress }: { phase: "waiting" | "moving" | "moved"; progress: number }) {
  return (
    <g data-market-boxes={phase}>
      {phase === "moving" ? (
        <g opacity="0.92">
          <path
            d="M170 358 Q204 338 234 354"
            fill="none"
            stroke="#fde68a"
            strokeWidth="2.8"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
          <polygon points="239,357 229,357 235,348" fill="#fde68a" />
        </g>
      ) : null}
      {BOXES.map((box, index) => {
        const raw = phase === "waiting" ? 0 : phase === "moved" ? 1 : clamp01((progress - box.start) / box.span);
        const k = easeInOut(raw);
        const x = lerp(box.from[0], box.to[0], k);
        const lift = phase === "moving" ? 22 * 4 * raw * (1 - raw) : 0;
        const y = lerp(box.from[1], box.to[1], k) - lift;
        const tilt = phase === "moving" ? Math.sin(raw * Math.PI) * 8 : 0;
        return <CargoBox key={index} x={x} y={y} tilt={tilt} />;
      })}
    </g>
  );
}

/** Pilot's peaked cap on a display stand with its shell price tag until bought. */
export function PilotHatDisplay({ price, bought }: { price: number; bought: boolean }) {
  return (
    <g data-pilot-hat={bought ? "bought" : "for-sale"}>
      {/* Small brass display stand */}
      <rect x="288" y="400" width="28" height="6" rx="3" fill="#e2a84b" stroke="#6c4213" strokeWidth="1.8" />
      <rect x="299" y="378" width="6" height="23" rx="2" fill="#e2a84b" stroke="#6c4213" strokeWidth="1.8" />

      {bought ? (
        <Sparkle x={302} y={364} scale={0.95} />
      ) : (
        <>
          {/* Classic peaked pilot's cap (no face or eyes) */}
          <path d="M278 372 Q277 346 302 344 Q327 346 326 372 Z" fill="#233d7b" stroke="#dbeafe" strokeWidth="2.2" />
          <rect x="278" y="366" width="48" height="7" rx="3" fill="#f5b83d" stroke="#7c4710" strokeWidth="1.5" />
          <path
            d="M274 373 Q302 387 330 373 L326 370 Q302 379 278 370 Z"
            fill="#141e3c"
            stroke="#93c5fd"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Gold pilot star crest on crown */}
          <path d="M291 356 H297 M307 356 H313" stroke="#fde047" strokeWidth="2.2" strokeLinecap="round" />
          <polygon
            points="302,350 303.6,354 307.8,354.3 304.5,357 305.5,361 302,358.8 298.5,361 299.5,357 296.2,354.3 300.4,354"
            fill="#fde047"
          />
          <PriceTag x={334} y={351} price={price} tieTo={[325, 361]} />
        </>
      )}
    </g>
  );
}

const MAP_ROLLS = [
  { messy: [176, 398, -15], tidy: [184, 400, 0] },
  { messy: [224, 397, 13], tidy: [232, 400, 0] },
  { messy: [198, 381, -8], tidy: [208, 388, 0] },
] as const;

/** Rina's map stall: rolled maps that tidy up in `rinaHelps`, plus one open star map with its price. */
export function MapStallDisplay({
  price,
  tidyProgress,
  showPrice,
  bought,
}: {
  price: number;
  tidyProgress: number;
  showPrice: boolean;
  bought: boolean;
}) {
  const k = easeInOut(clamp01(tidyProgress));
  return (
    <g data-map-stall={bought ? "bought" : "for-sale"}>
      {/* Rolled maps that straighten neatly when Rina tidies them */}
      {MAP_ROLLS.map((roll, index) => {
        const x = lerp(roll.messy[0], roll.tidy[0], k);
        const y = lerp(roll.messy[1], roll.tidy[1], k);
        const rot = lerp(roll.messy[2], roll.tidy[2], k);
        return (
          <g key={index} transform={`translate(${x} ${y}) rotate(${rot})`}>
            <rect x="-21" y="-6" width="42" height="12" rx="6" fill="#f7e8c4" stroke="#8a5a2b" strokeWidth="2" />
            <ellipse cx="18" cy="0" rx="3" ry="5.5" fill="#d9b77a" stroke="#8a5a2b" strokeWidth="1.5" />
            <rect x="-3" y="-6.5" width="6" height="13" rx="2" fill="#258f8a" />
          </g>
        );
      })}
      {tidyProgress >= 0.7 ? <Sparkle x={208} y={370} scale={0.75} /> : null}

      {/* Wooden easel for the featured star map */}
      <rect x="286" y="400" width="32" height="6" rx="3" fill="#9a6439" stroke="#4f2d14" strokeWidth="1.8" />
      <path d="M293 400 L297 372 M311 400 L307 372" stroke="#9a6439" strokeWidth="4" strokeLinecap="round" />

      {bought ? (
        <Sparkle x={302} y={366} scale={0.95} />
      ) : (
        <>
          {/* Unfolded star map scroll */}
          <rect x="278" y="351" width="48" height="44" rx="4" fill="#1c3b72" stroke="#f7e8c4" strokeWidth="2.5" />
          <rect x="274" y="346" width="56" height="6" rx="3" fill="#a1622e" stroke="#4f2d14" strokeWidth="1.6" />
          <rect x="274" y="394" width="56" height="6" rx="3" fill="#a1622e" stroke="#4f2d14" strokeWidth="1.6" />
          <path d="M286 386 Q301 371 317 359" fill="none" stroke="#fde68a" strokeWidth="2" strokeDasharray="3 3" />
          <circle cx="288" cy="384" r="4" fill="#f97316" />
          <circle cx="316" cy="360" r="3" fill="#38bdf8" />
          <circle cx="294" cy="362" r="1.6" fill="#fff7dc" />
          <circle cx="313" cy="380" r="1.6" fill="#fff7dc" />
          {showPrice ? <PriceTag x={334} y={351} price={price} tieTo={[326, 360]} /> : null}
        </>
      )}
    </g>
  );
}
