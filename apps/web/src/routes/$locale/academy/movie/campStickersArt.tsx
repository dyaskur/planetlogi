import { BigText } from "./props";

export const TRAY_Y = 398;

/** Crisp golden star sticker; dashed ghost outline when peeled off Ali's sheet. */
function StickerGlyph({
  x,
  y,
  r = 10,
  peeled = false,
  tint = "#FBBF24",
}: {
  x: number;
  y: number;
  r?: number;
  peeled?: boolean;
  tint?: string;
}) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const rad = i % 2 === 0 ? r : r * 0.48;
    const a = (i * Math.PI) / 5;
    return `${(x + Math.sin(a) * rad).toFixed(1)},${(y - Math.cos(a) * rad).toFixed(1)}`;
  }).join(" ");
  return (
    <polygon
      points={pts}
      fill={peeled ? "none" : tint}
      stroke={peeled ? "#94A3B8" : "#92400E"}
      strokeWidth={peeled ? "1.6" : "1.8"}
      strokeDasharray={peeled ? "3 2" : undefined}
      strokeLinejoin="round"
      opacity={peeled ? 0.55 : 1}
    />
  );
}

/** Base camp table supporting the sticker sheet and cadet box. */
export function CampBench({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="24" rx="136" ry="14" fill="#0B1026" opacity="0.42" />
      <rect x="-136" y="-4" width="272" height="16" rx="8" fill="#312E81" stroke="#818CF8" strokeWidth="2.5" />
      <rect x="-112" y="12" width="14" height="16" rx="4" fill="#1E1B4B" />
      <rect x="98" y="12" width="14" height="16" rx="4" fill="#1E1B4B" />
    </g>
  );
}

/**
 * Groups-and-boxes sticker board: Ali's Sheet (left) + Cadets' Box (right) + count-back trail.
 * Display-only so every interactive control is a >= 48x48px HTML button in `controls`.
 */
export function StickerCampTray({
  x,
  y,
  start,
  peeled,
  closed = false,
  showTrail = false,
  trayTitle,
  aliSheetLabel,
  cadetsBoxLabel,
}: {
  x: number;
  y: number;
  start: number;
  peeled: number;
  closed?: boolean;
  showTrail?: boolean;
  trayTitle: string;
  aliSheetLabel: string;
  cadetsBoxLabel: string;
}) {
  const leftCount = Math.max(0, start - peeled);

  return (
    <g transform={`translate(${x} ${y})`} data-testid="sticker-camp-tray">
      {/* Main tray frame */}
      <rect x="-132" y="-142" width="264" height="140" rx="16" fill="#1E1B4B" stroke="#C4B5FD" strokeWidth="3.5" />
      {/* Top title badge */}
      <rect x="-88" y="-158" width="176" height="24" rx="12" fill="#4C1D95" stroke="#DDD6FE" strokeWidth="2" />
      <text x="0" y="-141.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FEF3C7">
        {trayTitle}
      </text>

      {closed ? (
        <g data-testid="tray-cover">
          <rect x="-124" y="-128" width="248" height="118" rx="12" fill="#312E81" stroke="#A78BFA" strokeWidth="2.5" />
          <circle cx="0" cy="-70" r="30" fill="#4C1D95" stroke="#FDE68A" strokeWidth="2.5" />
          <BigText x={0} y={-70} size={30} color="#FDE68A">
            ?
          </BigText>
        </g>
      ) : (
        <g>
          {/* Left box: Ali's Sheet (what STAYS) */}
          <rect x="-124" y="-128" width="134" height="90" rx="10" fill="#252059" stroke="#FDE68A" strokeWidth="2.2" />
          <text x="-57" y="-110" textAnchor="middle" fontSize="12" fontWeight="800" fill="#FDE68A">
            {aliSheetLabel} ({leftCount})
          </text>
          <g transform="translate(-57 -82)">
            {Array.from({ length: start }, (_, i) => {
              const isPeeled = i >= leftCount;
              const col = i % 5;
              const row = Math.floor(i / 5);
              return (
                <g key={i} data-testid={isPeeled ? `sheet-peeled-${i}` : `sheet-sticker-${i}`}>
                  <StickerGlyph x={(col - 2) * 24} y={row * 28} r={9.5} peeled={isPeeled} />
                </g>
              );
            })}
          </g>

          {/* Right box: Cadets' Box (what was GIVEN AWAY, 5x2 grid fits up to 10) */}
          <rect x="18" y="-128" width="106" height="90" rx="10" fill="#164E63" stroke="#38BDF8" strokeWidth="2.2" strokeDasharray="4 2" />
          <text x="71" y="-110" textAnchor="middle" fontSize="12" fontWeight="800" fill="#7DD3FC">
            {cadetsBoxLabel} ({peeled})
          </text>
          <g transform="translate(71 -82)">
            {Array.from({ length: peeled }, (_, i) => {
              const col = i % 5;
              const row = Math.floor(i / 5);
              return (
                <g key={i} data-testid={`cadet-sticker-${i}`}>
                  <StickerGlyph x={(col - 2) * 19} y={row * 28} r={7.8} tint="#38BDF8" />
                </g>
              );
            })}
          </g>

          {/* Bottom count-back trail: always shows accurate landing value down to 0 */}
          {showTrail && (
            <g transform="translate(0 -18)" data-testid="count-back-trail">
              <rect x="-120" y="-12" width="240" height="24" rx="10" fill="#0F172A" stroke="#6366F1" strokeWidth="1.5" />
              {peeled === 0 ? (
                <text x="0" y="4.5" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#C4B5FD">
                  {start} → ?
                </text>
              ) : (
                <text x="0" y="4.5" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FDE68A">
                  {peeled <= 6
                    ? Array.from({ length: peeled + 1 }, (_, i) => start - i).join(" → ")
                    : `${start} → ${start - 1} → … → ${leftCount + 1} → ${leftCount}`}
                </text>
              )}
            </g>
          )}
        </g>
      )}
    </g>
  );
}

/** Equation card floating above the tray. Never reveals the answer early. */
export function StickerSentenceCard({
  x,
  y,
  start,
  give,
  left,
  showAnswer,
  subtitle,
}: {
  x: number;
  y: number;
  start: number;
  give: number;
  left: number;
  showAnswer: boolean;
  subtitle: string;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-126" y="-42" width="252" height="80" rx="16" fill="#0F172A" fillOpacity="0.92" stroke="#A78BFA" strokeWidth="3" />
      <text x="0" y="-6" textAnchor="middle" fontSize="30" fontWeight="900" fill="#FFFFFF">
        {start} − {give} = <tspan fill={showAnswer ? "#38BDF8" : "#FDE68A"}>{showAnswer ? left : "?"}</tspan>
      </text>
      <text x="0" y="23" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#C4B5FD">
        {subtitle}
      </text>
    </g>
  );
}

/** Rule & real-life card for the ending cues. */
export function StickerSummaryCard({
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
      <rect x="-130" y="-46" width="260" height="92" rx="16" fill="#0F172A" fillOpacity="0.94" stroke="#FDE68A" strokeWidth="3" />
      <text x="0" y="-18" textAnchor="middle" fontSize="16" fontWeight="900" fill="#FDE68A">
        {title}
      </text>
      <text x="0" y="7" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
        {line1}
      </text>
      <text x="0" y="30" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#7DD3FC">
        {line2}
      </text>
    </g>
  );
}
