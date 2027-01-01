import { BigText } from "./props";

export const MAP_Y = 398;

/** Small crisp star glyph used inside the bar model. */
function MiniStar({ x, y, r = 6.5, color = "#FDE047" }: { x: number; y: number; r?: number; color?: string }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const rad = i % 2 === 0 ? r : r * 0.48;
    const a = (i * Math.PI) / 5;
    return `${(x + Math.sin(a) * rad).toFixed(1)},${(y - Math.cos(a) * rad).toFixed(1)}`;
  }).join(" ");
  return <polygon points={pts} fill={color} stroke="#92400E" strokeWidth="1" strokeLinejoin="round" />;
}

/** Cosmic star-map stand supporting the bar model. */
export function MapStand({ x, y }: { x: number; y: number }) {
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
 * Bar model frame for Missing Addend within 20.
 * Top bracket shows the whole (`total`); split bar shows `seen` (left) + foggy hidden part (right).
 * As `cleared` increases during hands-on counting on, fog lifts and stars light up up to `cleared`.
 */
export function StarSkyBar({
  x,
  y,
  total,
  seen,
  cleared,
  revealed,
  showCountStrip,
  showSeenPart = true,
  showFogPart = true,
  mapTitle,
  wholeLabel,
  seenLabel,
  hiddenLabel,
  fogLabel,
  overflowCount = 0,
}: {
  x: number;
  y: number;
  total: number;
  seen: number;
  cleared: number;
  revealed: boolean;
  showCountStrip: boolean;
  showSeenPart?: boolean;
  showFogPart?: boolean;
  mapTitle: string;
  wholeLabel: string;
  seenLabel: string;
  hiddenLabel: string;
  fogLabel: string;
  overflowCount?: number;
}) {
  const barX = -114;
  const barW = 228;
  const barY = -74;
  const barH = 44;

  const seenRatio = Math.min(0.7, Math.max(0.45, seen / total));
  const seenW = Math.round(barW * seenRatio);
  const hiddenW = barW - seenW;
  const hiddenTarget = total - seen;
  const shownHidden = revealed ? hiddenTarget : Math.min(cleared, hiddenTarget);
  const fogRemaining = Math.max(0, hiddenTarget - shownHidden);

  return (
    <g transform={`translate(${x} ${y})`} data-testid="star-sky-bar">
      {/* Frame */}
      <rect x="-132" y="-142" width="264" height="140" rx="16" fill="#1E1B4B" stroke="#C4B5FD" strokeWidth="3.5" />
      {/* Header badge */}
      <rect x="-88" y="-158" width="176" height="24" rx="12" fill="#4C1D95" stroke="#DDD6FE" strokeWidth="2" />
      <text x="0" y="-141.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FEF3C7">
        {mapTitle}
      </text>

      {/* Top whole bracket */}
      <path d={`M${barX} -94 V-104 H${barX + barW} V-94`} fill="none" stroke="#FDE68A" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="-78" y="-124" width="156" height="22" rx="10" fill="#312E81" stroke="#FDE68A" strokeWidth="1.8" />
      <text x="0" y="-108.5" textAnchor="middle" fontSize="13" fontWeight="900" fill="#FEF3C7">
        {wholeLabel}
      </text>

      {/* Left segment: Seen part */}
      {showSeenPart && (
        <g>
          <rect x={barX} y={barY} width={seenW} height={barH} rx="8" fill="#4338CA" stroke="#FDE68A" strokeWidth="2.5" />
          <text x={barX + seenW / 2} y={barY + 18} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FDE68A">
            {seenLabel}
          </text>
          <text x={barX + seenW / 2} y={barY + 37} textAnchor="middle" fontSize="18" fontWeight="900" fill="#FFFFFF">
            {seen}
          </text>
        </g>
      )}

      {/* Right segment: Hidden / Foggy part */}
      {showFogPart && (
        <g>
          <rect
            x={barX + seenW}
            y={barY}
            width={hiddenW}
            height={barH}
            rx="8"
            fill={overflowCount > 0 ? "#881337" : fogRemaining === 0 ? "#0E7490" : "#334155"}
            stroke={overflowCount > 0 ? "#FB7185" : fogRemaining === 0 ? "#38BDF8" : "#CBD5E1"}
            strokeWidth="2.5"
            strokeDasharray={fogRemaining > 0 ? "5 3" : undefined}
          />

          {fogRemaining > 0 && shownHidden === 0 ? (
            <g data-testid="sky-fog">
              {/* Fluffy fog puffs so shape + texture show fog even without color */}
              <ellipse cx={barX + seenW + hiddenW * 0.34} cy={barY + 22} rx="22" ry="13" fill="#CBD5E1" opacity="0.34" />
              <ellipse cx={barX + seenW + hiddenW * 0.66} cy={barY + 24} rx="24" ry="14" fill="#E2E8F0" opacity="0.36" />
              <text x={barX + seenW + hiddenW / 2} y={barY + 16} textAnchor="middle" fontSize="11" fontWeight="800" fill="#E2E8F0">
                {fogLabel}
              </text>
              <BigText x={barX + seenW + hiddenW / 2} y={barY + 33} size={18} color="#FDE68A">
                ?
              </BigText>
            </g>
          ) : (
            <g data-testid={fogRemaining > 0 ? "sky-fog" : "sky-cleared"}>
              <text x={barX + seenW + hiddenW / 2} y={barY + 16} textAnchor="middle" fontSize="11" fontWeight="800" fill={overflowCount > 0 ? "#FDA4AF" : "#7DD3FC"}>
                {hiddenLabel}
              </text>
              <text x={barX + seenW + hiddenW / 2} y={barY + 36} textAnchor="middle" fontSize="17" fontWeight="900" fill="#FFFFFF">
                {revealed ? hiddenTarget : `+${cleared}`}
              </text>
              {fogRemaining > 0 && (
                <ellipse cx={barX + seenW + hiddenW * 0.78} cy={barY + 26} rx="14" ry="10" fill="#E2E8F0" opacity="0.38" />
              )}
            </g>
          )}
        </g>
      )}

      {/* Counting-on star strip along bottom of frame */}
      {showCountStrip && (
        <g transform="translate(0 -18)" data-testid="count-on-strip">
          <rect x="-118" y="-12" width="236" height="24" rx="10" fill="#0F172A" stroke="#6366F1" strokeWidth="1.5" />
          {(() => {
            const countShown = Math.min(cleared, hiddenTarget + 2);
            if (countShown === 0) {
              return (
                <text x="0" y="4.5" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#C4B5FD">
                  {seen} → ?
                </text>
              );
            }
            const step = Math.min(28, 200 / Math.max(countShown + 1, 2));
            const startX = -((countShown) * step) / 2;
            return (
              <g>
                <text x={startX - 10} y="4.5" textAnchor="middle" fontSize="12" fontWeight="800" fill="#FDE68A">
                  {seen}
                </text>
                {Array.from({ length: countShown }, (_, i) => {
                  const val = seen + i + 1;
                  const sx = startX + (i + 1) * step;
                  const over = val > total;
                  return (
                    <g key={val} data-testid={`cleared-star-${val}`}>
                      <MiniStar x={sx} y={-5} r={5} color={over ? "#FB7185" : "#38BDF8"} />
                      <text x={sx} y="9" textAnchor="middle" fontSize="10.5" fontWeight="900" fill={over ? "#FDA4AF" : "#FFFFFF"}>
                        {val}
                      </text>
                    </g>
                  );
                })}
                {overflowCount > 0 && (
                  <text x="106" y="4.5" textAnchor="end" fontSize="11" fontWeight="900" fill="#FDA4AF">
                    !
                  </text>
                )}
              </g>
            );
          })()}
        </g>
      )}
    </g>
  );
}

/** Floating addition sentence card above the bar model. Never reveals the missing addend early. */
export function SkySentenceCard({
  x,
  y,
  seen,
  total,
  hidden,
  showAnswer,
  subtitle,
}: {
  x: number;
  y: number;
  seen: number;
  total: number;
  hidden: number;
  showAnswer: boolean;
  subtitle: string;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-126" y="-42" width="252" height="80" rx="16" fill="#0F172A" fillOpacity="0.92" stroke="#A78BFA" strokeWidth="3" />
      <text x="0" y="-6" textAnchor="middle" fontSize="30" fontWeight="900" fill="#FFFFFF">
        {seen} +{" "}
        <tspan fill={showAnswer ? "#38BDF8" : "#FDE68A"}>{showAnswer ? hidden : "?"}</tspan> = {total}
      </text>
      <text x="0" y="23" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#C4B5FD">
        {subtitle}
      </text>
    </g>
  );
}

/** Rule & real-life card for the ending cues. */
export function FogSummaryCard({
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
      <text x="0" y="-18" textAnchor="middle" fontSize="14" fontWeight="900" fill="#FDE68A">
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
