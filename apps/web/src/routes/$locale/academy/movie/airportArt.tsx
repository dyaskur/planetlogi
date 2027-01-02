import { useId, type ReactNode } from "react";

/** The runway in front of both airports. */
export function Runway() {
  return (
    <g>
      <path d="M-2600 388 H3000 V900 H-2600 Z" fill="#475569" />
      <path d="M-2600 388 H3000" stroke="#CBD5E1" strokeWidth="4" />
      <path d="M-700 430 H1100" stroke="#F8FAFC" strokeWidth="5" strokeDasharray="34 26" />
    </g>
  );
}

/** A tower with a glass room on top, standing on (0, 0). */
export function ControlTower() {
  return (
    <g>
      <path d="M-11 -118 H11 L15 0 H-15 Z" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-27 -150 H27 L19 -118 H-19 Z" fill="#7DD3FC" stroke="#475569" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="-29" y="-159" width="58" height="10" rx="4" fill="#F97316" />
      <path d="M0 -159 V-176" stroke="#475569" strokeWidth="3" />
    </g>
  );
}

/** A plane with its wheels on (0, 0) and its nose to the right, about 200 long. `children` sit at the big window. */
export function Plane({ children }: { children?: ReactNode }) {
  const uid = useId().replace(/:/g, "");
  return (
    <g data-testid="plane">
      <path d="M-22 -14 V-5 M52 -14 V-5" stroke="#334155" strokeWidth="5" />
      <circle cx="-22" cy="-5" r="6" fill="#1E293B" />
      <circle cx="52" cy="-5" r="6" fill="#1E293B" />
      <path d="M-92 -42 L-106 -84 H-84 L-54 -48 Z" fill="#F97316" stroke="#C2410C" strokeWidth="2" strokeLinejoin="round" />
      <path d="M-94 -42 C-60 -54 40 -56 66 -50 C86 -45 97 -35 97 -30 C97 -22 76 -13 50 -12 H-40 C-66 -14 -86 -28 -94 -42 Z" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-76 -28 H96 C92 -20 74 -13 50 -12 H-40 C-54 -13 -66 -19 -76 -28 Z" fill="#38BDF8" opacity="0.55" />
      <path d="M74 -46 C84 -43 90 -38 93 -34 H76 Z" fill="#0B1026" />
      {[-52, -36, -20, -4, 12].map((x) => (
        <rect key={x} x={x - 4.5} y="-43" width="9" height="11" rx="4" fill="#0EA5E9" stroke="#64748B" strokeWidth="1.5" />
      ))}
      <circle cx="43" cy="-36" r="12" fill="#BAE6FD" />
      <clipPath id={`${uid}window`}>
        <circle cx="43" cy="-36" r="12" />
      </clipPath>
      <g clipPath={`url(#${uid}window)`}>{children}</g>
      <circle cx="43" cy="-36" r="12" fill="none" stroke="#64748B" strokeWidth="2.5" />
      <rect x="-22" y="-17" width="28" height="13" rx="6.5" fill="#F97316" stroke="#C2410C" strokeWidth="2" />
      <path d="M14 -26 L-46 -6 H-26 L34 -22 Z" fill="#CBD5E1" stroke="#64748B" strokeWidth="2.5" strokeLinejoin="round" />
    </g>
  );
}

/** The small airport in Grandma's town, which carries its own clock. (0, 0) is the middle of the dial. */
export function TownAirport({ ground, r }: { ground: number; r: number }) {
  const wide = r * 1.2;
  return (
    <g>
      <ellipse cx="0" cy={ground + 12} rx={wide + 60} ry="10" fill="#1F5F40" opacity="0.4" />
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(${side * (wide + 24)} ${ground})`}>
          <rect x="-30" y="-62" width="60" height="72" fill="#FEF3C7" stroke="#B45309" strokeWidth="2.5" />
          <path d="M-36 -60 L-22 -84 H22 L36 -60 Z" fill="#DC2626" stroke="#991B1B" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="-13" y="-44" width="26" height="24" rx="3" fill="#7DD3FC" stroke="#B45309" strokeWidth="2.5" />
        </g>
      ))}
      <path d={`M${-wide} ${ground + 10} V${-r * 0.52} L0 ${-r * 1.3} L${wide} ${-r * 0.52} V${ground + 10} Z`} fill="#FDE9C8" stroke="#B45309" strokeWidth="2.5" strokeLinejoin="round" />
      <path d={`M${-wide - 10} ${-r * 0.48} L0 ${-r * 1.3} L${wide + 10} ${-r * 0.48}`} fill="none" stroke="#DC2626" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}
