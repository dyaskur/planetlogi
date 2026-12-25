export type MikoPose = {
  /** Degrees each arm is raised from hanging straight down. */
  left?: number;
  right?: number;
  mood?: "happy" | "wow" | "puzzled";
  /** Where the eyes look, from -1 to 1 on each axis. */
  look?: { x: number; y: number };
};

/** Miko the Star Fox, drawn with the feet at (0, 0) and about 140 units tall. */
export function Miko({ pose, wall, talking }: { pose: MikoPose; wall: number; talking: boolean }) {
  const { left = 12, right = 12, mood = "happy", look = { x: 0, y: 0 } } = pose;
  const blink = wall % 3.7 < 0.13 ? 0.12 : 1;
  const mouth = talking ? 2 + Math.abs(Math.sin(wall * 11) * Math.sin(wall * 6.3 + 1)) * 8 : mood === "wow" ? 8 : 0;
  const breathe = Math.sin(wall * 2.4);
  const eyeR = mood === "wow" ? 6.4 : 5.4;

  const arm = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 19} -52) rotate(${-side * angle})`}>
      <line x1="0" y1="0" x2="0" y2="20" stroke="#DDE6F7" strokeWidth="13" strokeLinecap="round" />
      <line x1="0" y1="17" x2="0" y2="19" stroke="#22D3EE" strokeWidth="13" />
      <circle cx="0" cy="26" r="8" fill="#F97316" />
    </g>
  );

  return (
    <g>
      <ellipse cx="0" cy="2" rx="34" ry="6" fill="#0B1026" opacity="0.35" />
      <g transform={`rotate(${Math.sin(wall * 3.2) * 9} -14 -22)`}>
        <path d="M-12 -20 C-44 -14 -66 -40 -54 -70 C-50 -56 -40 -52 -30 -50 C-18 -46 -10 -36 -12 -20 Z" fill="#EA6A12" />
        <path d="M-54 -70 C-62 -52 -58 -38 -46 -30 C-46 -42 -44 -48 -36 -52 C-46 -54 -51 -60 -54 -70 Z" fill="#FFF3E2" />
      </g>
      <rect x="-19" y="-18" width="16" height="19" rx="7" fill="#C3D0EA" />
      <rect x="3" y="-18" width="16" height="19" rx="7" fill="#C3D0EA" />
      <rect x="-21" y="-6" width="19" height="9" rx="4.5" fill="#6366F1" />
      <rect x="2" y="-6" width="19" height="9" rx="4.5" fill="#6366F1" />
      {arm(-1, left)}
      <rect x="-24" y="-62" width="48" height="50" rx="19" fill="#F4F7FF" />
      <path d="M24 -44 V-31 A19 19 0 0 1 5 -12 H-5 A19 19 0 0 1 -18 -17 C6 -18 18 -28 24 -44 Z" fill="#DDE6F7" />
      <rect x="-24" y="-31" width="48" height="6" fill="#6366F1" />
      <path d="M0 -53 l2.9 5.9 6.5 .9 -4.7 4.6 1.1 6.5 -5.8 -3 -5.8 3 1.1 -6.5 -4.7 -4.6 6.5 -.9 Z" fill="#FBBF24" />
      {arm(1, right)}

      <g transform={`translate(0 ${-92 + breathe * 0.8}) rotate(${mood === "puzzled" ? 9 : Math.sin(wall * 1.7) * 2})`}>
        <path d="M-31 -8 L-27 -39 L-5 -23 Z" fill="#F97316" />
        <path d="M31 -8 L27 -39 L5 -23 Z" fill="#F97316" />
        <path d="M-26 -17 L-24 -31 L-13 -22 Z" fill="#7C2D12" />
        <path d="M26 -17 L24 -31 L13 -22 Z" fill="#7C2D12" />
        <path d="M0 -26 C24 -26 36 -10 34 4 C32 18 16 28 0 28 C-16 28 -32 18 -34 4 C-36 -10 -24 -26 0 -26 Z" fill="#F97316" />
        <path d="M-34 4 C-30 -2 -18 0 -10 6 C-5 10 5 10 10 6 C18 0 30 -2 34 4 C32 18 16 28 0 28 C-16 28 -32 18 -34 4 Z" fill="#FFF3E2" />
        <g transform={`translate(${look.x * 2.5} ${look.y * 2.5})`}>
          <ellipse cx="-14" cy="-3" rx={eyeR} ry={eyeR * 1.15 * blink} fill="#1B1330" />
          <ellipse cx="14" cy="-3" rx={eyeR} ry={eyeR * 1.15 * blink} fill="#1B1330" />
          {blink === 1 ? (
            <g fill="#FFFFFF">
              <circle cx="-12" cy="-5.4" r="2" />
              <circle cx="16" cy="-5.4" r="2" />
            </g>
          ) : null}
        </g>
        {mood === "puzzled" ? (
          <g stroke="#7C2D12" strokeWidth="3" strokeLinecap="round">
            <line x1="-20" y1="-15" x2="-9" y2="-13" />
            <line x1="8" y1="-17" x2="19" y2="-20" />
          </g>
        ) : null}
        <circle cx="-23" cy="9" r="4.5" fill="#FDA4AF" opacity="0.7" />
        <circle cx="23" cy="9" r="4.5" fill="#FDA4AF" opacity="0.7" />
        <ellipse cx="0" cy="8" rx="4.4" ry="3.2" fill="#1B1330" />
        {mouth > 1 ? (
          <g>
            <ellipse cx="0" cy="18" rx="6.5" ry={mouth * 0.7} fill="#7F1D1D" />
            {mouth > 5 ? <ellipse cx="0" cy={18 + mouth * 0.35} rx="4" ry={mouth * 0.25} fill="#FB7185" /> : null}
          </g>
        ) : (
          <path
            d={mood === "puzzled" ? "M-6 18 Q0 14 6 18" : "M-8 14 Q-4 20 0 15 Q4 20 8 14"}
            fill="none"
            stroke="#1B1330"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}
      </g>
      <circle cx="0" cy="-95" r="47" fill="#A5F3FC" fillOpacity="0.1" stroke="#E0F2FE" strokeOpacity="0.75" strokeWidth="2.5" />
      <path d="M-34 -112 A40 40 0 0 1 -14 -133" fill="none" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="4" strokeLinecap="round" />
      <rect x="-22" y="-56" width="44" height="8" rx="4" fill="#6366F1" />
    </g>
  );
}
