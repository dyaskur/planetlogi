export const STATION_Y = 398;

/** Platform bench supporting the Number Station ticket board. */
export function StationPlatform({ x, y }: { x: number; y: number }) {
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
 * Bar model + 4 Train Ticket slots for a Fact Family (a, b, whole).
 * Tickets 1..4 reveal progressively so nothing spoils an upcoming challenge.
 */
export function StationBarBoard({
  x,
  y,
  a,
  b,
  whole,
  showAddTickets,
  showSub1,
  showSub2,
  draftTicket,
  stationTitle,
  wholeLabel,
  partALabel,
  partBLabel,
  ticketPending,
}: {
  x: number;
  y: number;
  a: number;
  b: number | null;
  whole: number;
  showAddTickets: boolean;
  showSub1: boolean;
  showSub2: boolean;
  draftTicket?: string | null;
  stationTitle: string;
  wholeLabel: string;
  partALabel: string;
  partBLabel: string;
  ticketPending: string;
}) {
  const barX = -114;
  const barW = 228;
  const barY = -100;
  const barH = 30;
  const aW = Math.round(barW * Math.min(0.6, Math.max(0.32, a / whole)));
  const bW = barW - aW;

  const tickets: { label: string; filled: boolean; isSub: boolean; id: string }[] = [
    { id: "ticket-add-1", label: showAddTickets ? `${a} + ${b} = ${whole}` : ticketPending, filled: showAddTickets, isSub: false },
    { id: "ticket-add-2", label: showAddTickets ? `${b} + ${a} = ${whole}` : ticketPending, filled: showAddTickets, isSub: false },
    { id: "ticket-sub-1", label: showSub1 ? `${whole} − ${a} = ${b}` : ticketPending, filled: showSub1, isSub: true },
    {
      id: "ticket-sub-2",
      label: showSub2 ? `${whole} − ${b} = ${a}` : draftTicket ?? ticketPending,
      filled: showSub2 || Boolean(draftTicket),
      isSub: true,
    },
  ];

  return (
    <g transform={`translate(${x} ${y})`} data-testid="station-bar-board">
      {/* Main board */}
      <rect x="-132" y="-146" width="264" height="144" rx="16" fill="#1E1B4B" stroke="#C4B5FD" strokeWidth="3.5" />
      {/* Header badge */}
      <rect x="-92" y="-162" width="184" height="24" rx="12" fill="#4C1D95" stroke="#DDD6FE" strokeWidth="2" />
      <text x="0" y="-145.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FEF3C7">
        {stationTitle}
      </text>

      {/* Whole bar bracket */}
      <path d={`M${barX} -106 V-114 H${barX + barW} V-106`} fill="none" stroke="#FDE68A" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="-76" y="-133" width="152" height="20" rx="9" fill="#312E81" stroke="#FDE68A" strokeWidth="1.6" />
      <text x="0" y="-119" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#FEF3C7">
        {wholeLabel}
      </text>

      {/* Split bar: Part A + Part B */}
      <rect x={barX} y={barY} width={aW} height={barH} rx="7" fill="#B45309" stroke="#FDE68A" strokeWidth="2" />
      <text x={barX + aW / 2} y={barY + 20} textAnchor="middle" fontSize="14.5" fontWeight="900" fill="#FFFFFF">
        {partALabel}: {a}
      </text>

      <rect x={barX + aW} y={barY} width={bW} height={barH} rx="7" fill={b === null ? "#334155" : "#0E7490"} stroke={b === null ? "#CBD5E1" : "#38BDF8"} strokeWidth="2" strokeDasharray={b === null ? "4 2" : undefined} />
      <text x={barX + aW + bW / 2} y={barY + 20} textAnchor="middle" fontSize="14.5" fontWeight="900" fill={b === null ? "#FDE68A" : "#FFFFFF"}>
        {b === null ? partBLabel : `${partBLabel}: ${b}`}
      </text>

      {/* 4 Train Tickets in a 2x2 grid */}
      <g transform="translate(0 -60)">
        {tickets.map((ticket, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const tx = col === 0 ? -118 : 4;
          const ty = row * 28;
          return (
            <g key={ticket.id} transform={`translate(${tx} ${ty})`} data-testid={ticket.id}>
              <rect
                x="0"
                y="0"
                width="114"
                height="23"
                rx="7"
                fill={ticket.filled ? (ticket.isSub ? "#0F766E" : "#4338CA") : "#0F172A"}
                stroke={ticket.filled ? (ticket.isSub ? "#5EEAD4" : "#C4B5FD") : "#64748B"}
                strokeWidth="1.8"
                strokeDasharray={ticket.filled ? undefined : "4 2"}
              />
              <text x="57" y="15.5" textAnchor="middle" fontSize="12.5" fontWeight="900" fill={ticket.filled ? "#FFFFFF" : "#94A3B8"}>
                {ticket.label}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
}

/** Floating Express Twin-Facts card for Challenge 3 (directly bridges to practice questions). */
export function ExpressPairCard({
  x,
  y,
  a,
  b,
  whole,
  showAnswer,
  title,
  prompt,
}: {
  x: number;
  y: number;
  a: number;
  b: number;
  whole: number;
  showAnswer: boolean;
  title: string;
  prompt: string;
}) {
  const blank = showAnswer ? String(b) : "?";
  return (
    <g transform={`translate(${x} ${y})`} data-testid="express-pair-card">
      <rect x="-128" y="-48" width="256" height="98" rx="16" fill="#0F172A" fillOpacity="0.94" stroke="#A78BFA" strokeWidth="3" />
      <text x="0" y="-26" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#FDE68A">
        {title}
      </text>
      <text x="0" y="3" textAnchor="middle" fontSize="22" fontWeight="900" fill="#FFFFFF">
        {whole} − {a} = <tspan fill={showAnswer ? "#38BDF8" : "#FDE68A"}>{blank}</tspan>
        {"  •  "}
        {a} + <tspan fill={showAnswer ? "#38BDF8" : "#FDE68A"}>{blank}</tspan> = {whole}
      </text>
      <text x="0" y="32" textAnchor="middle" fontSize="12" fontWeight="700" fill="#C4B5FD">
        {prompt}
      </text>
    </g>
  );
}

/** Floating family badge card during the first station story. */
export function FamilyBannerCard({
  x,
  y,
  a,
  b,
  whole,
  subtitle,
}: {
  x: number;
  y: number;
  a: number;
  b: number;
  whole: number;
  subtitle: string;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-126" y="-42" width="252" height="80" rx="16" fill="#0F172A" fillOpacity="0.92" stroke="#A78BFA" strokeWidth="3" />
      <text x="0" y="-6" textAnchor="middle" fontSize="28" fontWeight="900" fill="#FFFFFF">
        <tspan fill="#FDE68A">{a}</tspan>
        {"  •  "}
        <tspan fill="#38BDF8">{b}</tspan>
        {"  •  "}
        <tspan fill="#A7F3D0">{whole}</tspan>
      </text>
      <text x="0" y="23" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#C4B5FD">
        {subtitle}
      </text>
    </g>
  );
}

/** Rule & real-life summary card for the ending cues. */
export function StationSummaryCard({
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
      <text x="0" y="-18" textAnchor="middle" fontSize="15" fontWeight="900" fill="#FDE68A">
        {title}
      </text>
      <text x="0" y="7" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#FFFFFF">
        {line1}
      </text>
      <text x="0" y="30" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#7DD3FC">
        {line2}
      </text>
    </g>
  );
}
