import { BigText, SceneButton } from "./props";

export const TIN_Y = 398;

/** One round golden moon biscuit with tiny craters. */
export function MoonBiscuit({
  x,
  y,
  r = 12,
  faded = false,
  highlight = false,
}: {
  x: number;
  y: number;
  r?: number;
  faded?: boolean;
  highlight?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`} opacity={faded ? 0.22 : 1}>
      {highlight && <circle r={r + 4} fill="#38BDF8" opacity="0.4" />}
      <circle r={r} fill="#FBBF24" stroke={faded ? "#94A3B8" : "#B45309"} strokeWidth="2.2" strokeDasharray={faded ? "3 2" : undefined} />
      <circle cx={-r * 0.28} cy={-r * 0.25} r={r * 0.24} fill="#FDE68A" opacity="0.8" />
      <circle cx={r * 0.28} cy={r * 0.12} r={r * 0.2} fill="#D97706" opacity="0.55" />
      <circle cx={-r * 0.15} cy={r * 0.34} r={r * 0.15} fill="#D97706" opacity="0.45" />
    </g>
  );
}

/** A tall pack of 10 moon biscuits, clearly labelled "10". */
export function TenPack({
  x,
  y,
  faded = false,
  highlight = false,
}: {
  x: number;
  y: number;
  faded?: boolean;
  highlight?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`} opacity={faded ? 0.22 : 1}>
      {highlight && <rect x="-15" y="-82" width="30" height="86" rx="9" fill="#FDE68A" opacity="0.38" />}
      <rect
        x="-12"
        y="-78"
        width="24"
        height="78"
        rx="6"
        fill="#F59E0B"
        stroke={faded ? "#94A3B8" : "#FEF3C7"}
        strokeWidth="2.4"
        strokeDasharray={faded ? "4 3" : undefined}
      />
      {/* Horizontal biscuit stack ridges so shape alone signals a bundle of 10 */}
      {Array.from({ length: 4 }, (_, i) => (
        <line key={i} x1="-9" y1={-66 + i * 16} x2="9" y2={-66 + i * 16} stroke="#B45309" strokeWidth="1.5" opacity="0.55" />
      ))}
      <rect x="-10" y="-49" width="20" height="22" rx="5" fill="#1E1B4B" stroke="#FDE68A" strokeWidth="1.6" />
      <text x="0" y="-33.5" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#FDE68A">
        10
      </text>
    </g>
  );
}

/** Cosmic workbench holding the moon biscuit tin. */
export function TinBench({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="24" rx="146" ry="14" fill="#0B1026" opacity="0.42" />
      <rect x="-136" y="-4" width="272" height="16" rx="8" fill="#312E81" stroke="#818CF8" strokeWidth="2.5" />
      <rect x="-112" y="12" width="14" height="16" rx="4" fill="#1E1B4B" />
      <rect x="98" y="12" width="14" height="16" rx="4" fill="#1E1B4B" />
    </g>
  );
}

/**
 * Place-value biscuit tin split into Tens (left) and Ones (right).
 * Interactive when `interactive` is true: tapping a remaining pack or biscuit removes one.
 */
export function BiscuitTin({
  x,
  y,
  totalTens,
  totalOnes,
  takenTens,
  takenOnes,
  tensLabel,
  onesLabel,
  tinTitle,
  closed = false,
  highlightCol = null,
  interactive = false,
  takeTenLabel,
  takeOneLabel,
  onTakeTen,
  onTakeOne,
}: {
  x: number;
  y: number;
  totalTens: number;
  totalOnes: number;
  takenTens: number;
  takenOnes: number;
  tensLabel: string;
  onesLabel: string;
  tinTitle: string;
  closed?: boolean;
  highlightCol?: "tens" | "ones" | null;
  interactive?: boolean;
  takeTenLabel?: string;
  takeOneLabel?: string;
  onTakeTen?: () => void;
  onTakeOne?: () => void;
}) {
  const leftTens = Math.max(0, totalTens - takenTens);
  const leftOnes = Math.max(0, totalOnes - takenOnes);
  const packStep = totalTens > 5 ? 23 : 27;
  const packStart = -((totalTens - 1) * packStep) / 2;

  return (
    <g transform={`translate(${x} ${y})`} data-testid="biscuit-tin">
      {/* Tin body */}
      <rect x="-132" y="-138" width="264" height="136" rx="16" fill="#1E1B4B" stroke="#C4B5FD" strokeWidth="3.5" />
      {/* Top title strip */}
      <rect x="-86" y="-154" width="172" height="24" rx="12" fill="#4C1D95" stroke="#DDD6FE" strokeWidth="2" />
      <text x="0" y="-137.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FEF3C7">
        {tinTitle}
      </text>

      {closed ? (
        <g data-testid="tin-lid">
          <rect x="-126" y="-124" width="252" height="114" rx="12" fill="#312E81" stroke="#A78BFA" strokeWidth="2.5" />
          <circle cx="0" cy="-68" r="30" fill="#4C1D95" stroke="#FDE68A" strokeWidth="2.5" />
          <BigText x={0} y={-68} size={30} color="#FDE68A">
            ?
          </BigText>
        </g>
      ) : (
        <g>
          {/* Left compartment: Tens */}
          <rect
            x="-124"
            y="-124"
            width="136"
            height="114"
            rx="10"
            fill={highlightCol === "tens" ? "#4338CA" : "#252059"}
            stroke={highlightCol === "tens" ? "#FDE68A" : "#6366F1"}
            strokeWidth={highlightCol === "tens" ? "3" : "2"}
          />
          <text x="-56" y="-104" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FDE68A">
            {tensLabel} ({leftTens})
          </text>

          {/* Ten-packs */}
          <g transform="translate(-56 -18)">
            {Array.from({ length: totalTens }, (_, i) => {
              const isTaken = i >= leftTens;
              const px = packStart + i * packStep;
              const pack = <TenPack x={px} y={0} faded={isTaken} highlight={highlightCol === "tens" && !isTaken} />;
              if (interactive && !isTaken && onTakeTen && takeTenLabel) {
                return (
                  <SceneButton key={i} label={takeTenLabel} onPress={onTakeTen} data-testid={`ten-pack-${i}`}>
                    {pack}
                  </SceneButton>
                );
              }
              return (
                <g key={i} data-testid={isTaken ? `ten-pack-taken-${i}` : `ten-pack-${i}`}>
                  {pack}
                </g>
              );
            })}
          </g>

          {/* Right compartment: Ones */}
          <rect
            x="20"
            y="-124"
            width="104"
            height="114"
            rx="10"
            fill={highlightCol === "ones" ? "#0E7490" : "#252059"}
            stroke={highlightCol === "ones" ? "#38BDF8" : "#6366F1"}
            strokeWidth={highlightCol === "ones" ? "3" : "2"}
          />
          <text x="72" y="-104" textAnchor="middle" fontSize="13" fontWeight="800" fill="#7DD3FC">
            {onesLabel} ({leftOnes})
          </text>

          {/* Loose moon biscuits in a neat 3x3 grid */}
          <g transform="translate(72 -76)">
            {Array.from({ length: totalOnes }, (_, i) => {
              const isTaken = i >= leftOnes;
              const col = i % 3;
              const row = Math.floor(i / 3);
              const bx = (col - 1) * 28;
              const by = row * 26;
              const biscuit = <MoonBiscuit x={bx} y={by} r={10.5} faded={isTaken} highlight={highlightCol === "ones" && !isTaken} />;
              if (interactive && !isTaken && onTakeOne && takeOneLabel) {
                return (
                  <SceneButton key={i} label={takeOneLabel} onPress={onTakeOne} data-testid={`one-biscuit-${i}`}>
                    {biscuit}
                  </SceneButton>
                );
              }
              return (
                <g key={i} data-testid={isTaken ? `one-biscuit-taken-${i}` : `one-biscuit-${i}`}>
                  {biscuit}
                </g>
              );
            })}
          </g>
        </g>
      )}
    </g>
  );
}

/** Floating equation card above the tin. Never reveals the answer until `showAnswer` is true. */
export function SkyEquationCard({
  x,
  y,
  start,
  eat,
  answer,
  showAnswer,
  showSplit,
  tensShort,
  onesShort,
}: {
  x: number;
  y: number;
  start: number;
  eat: number;
  answer: number;
  showAnswer: boolean;
  showSplit: boolean;
  tensShort: string;
  onesShort: string;
}) {
  const sT = Math.floor(start / 10);
  const sO = start % 10;
  const eT = Math.floor(eat / 10);
  const eO = eat % 10;
  const aT = Math.floor(answer / 10);
  const aO = answer % 10;

  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-126" y="-44" width="252" height={showSplit ? 104 : 74} rx="16" fill="#0F172A" fillOpacity="0.92" stroke="#A78BFA" strokeWidth="3" />
      <text x="0" y="-8" textAnchor="middle" fontSize="30" fontWeight="900" fill="#FFFFFF">
        {start} − {eat} = {showAnswer ? answer : "?"}
      </text>
      {showSplit ? (
        <g>
          <rect x="-112" y="10" width="106" height="38" rx="9" fill="#312E81" stroke="#FDE68A" strokeWidth="1.8" />
          <text x="-59" y="25" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FDE68A">
            {tensShort}
          </text>
          <text x="-59" y="42" textAnchor="middle" fontSize="15.5" fontWeight="900" fill="#FFFFFF">
            {sT} − {eT} = {showAnswer ? aT : "?"}
          </text>

          <rect x="6" y="10" width="106" height="38" rx="9" fill="#164E63" stroke="#38BDF8" strokeWidth="1.8" />
          <text x="59" y="25" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#7DD3FC">
            {onesShort}
          </text>
          <text x="59" y="42" textAnchor="middle" fontSize="15.5" fontWeight="900" fill="#FFFFFF">
            {sO} − {eO} = {showAnswer ? aO : "?"}
          </text>
        </g>
      ) : (
        <text x="0" y="18" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#C4B5FD">
          {tensShort}: {sT} • {onesShort}: {sO}
        </text>
      )}
    </g>
  );
}

/** Rule & real-life summary card for the ending cues. */
export function SummaryCard({
  x,
  y,
  title,
  line1,
  line2,
}: {
  x: number;
  y: number;
  title: string;
  line1: string;
  line2: string;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-132" y="-48" width="264" height="96" rx="16" fill="#0F172A" fillOpacity="0.94" stroke="#FDE68A" strokeWidth="3" />
      <text x="0" y="-20" textAnchor="middle" fontSize="16" fontWeight="900" fill="#FDE68A">
        {title}
      </text>
      <text x="0" y="6" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
        {line1}
      </text>
      <text x="0" y="30" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#7DD3FC">
        {line2}
      </text>
    </g>
  );
}
