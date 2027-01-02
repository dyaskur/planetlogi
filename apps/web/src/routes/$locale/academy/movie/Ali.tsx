export type AliPose = {
  /** Degrees each arm is raised from hanging straight down. */
  left?: number;
  right?: number;
  mood?: "happy" | "wow" | "puzzled";
  /** Where Ali pays attention, from -1 to 1 on each axis. Shifts the light in the visor, or the head in outdoor clothes. */
  look?: { x: number; y: number };
};

const SKIN = "#D9A179";

const WAVE = [
  { x: -18, half: 4 },
  { x: -9, half: 9 },
  { x: 0, half: 14 },
  { x: 9, half: 9 },
  { x: 18, half: 4 },
];

/** The light in the visor stands in for a face, because Ali never shows one. */
function VisorLight({ mood, wall, talking, calm }: { mood: "happy" | "wow" | "puzzled"; wall: number; talking: boolean; calm: boolean }) {
  const voice = talking && !calm ? Math.abs(Math.sin(wall * 11) * Math.sin(wall * 6.3 + 1)) : 0;
  const line = { fill: "none", strokeWidth: 5, strokeLinecap: "round" as const };
  if (mood === "puzzled") {
    return (
      <g transform={`scale(${1 + voice * 0.18})`}>
        <path d="M-7 -8 C-7 -17 8 -17 8 -8 C8 -1 0 -1 0 6" stroke="#FBBF24" {...line} />
        <circle cx="0" cy="14" r="3" fill="#FBBF24" />
      </g>
    );
  }
  if (mood === "wow") {
    return (
      <path
        d="M0 -14 V-7 M0 7 V14 M-16 0 H-9 M9 0 H16 M-11 -10 L-7 -6 M11 -10 L7 -6 M-11 10 L-7 6 M11 10 L7 6"
        stroke="#F472B6"
        transform={`scale(${1 + voice * 0.18})`}
        {...line}
      />
    );
  }
  if (talking) {
    const bars = WAVE.map(({ x, half }, i) => {
      const h = calm ? half : Math.max(1, half * (0.35 + 0.65 * Math.abs(Math.sin(wall * 9 + i * 1.7))));
      return `M${x} ${-h} V${h}`;
    });
    return <path d={bars.join(" ")} stroke="var(--pl-ali-visor, #22D3EE)" {...line} />;
  }
  // The star dims for a moment now and then, like a blink.
  return (
    <path
      d="M0 -13.5 l4 8.2 9 1.3 -6.5 6.3 1.5 9 -8 -4.2 -8 4.2 1.5 -9 -6.5 -6.3 9 -1.3 Z"
      fill="var(--pl-ali-visor, #22D3EE)"
      opacity={!calm && wall % 3.7 < 0.13 ? 0.45 : 1}
    />
  );
}

/** Ali's head in a sun hat, or in a warm cap at night. It has no face, so signs beside the hat show what the visor light shows in space. */
function HatHead({ mood, wall, talking, calm, night }: { mood: "happy" | "wow" | "puzzled"; wall: number; talking: boolean; calm: boolean; night: boolean }) {
  const voice = talking && !calm ? Math.abs(Math.sin(wall * 11) * Math.sin(wall * 6.3 + 1)) : 0;
  return (
    <g>
      <circle cx="-31" cy="4" r="6" fill="#C98E66" />
      <circle cx="31" cy="4" r="6" fill="#C98E66" />
      <circle r="31" fill={SKIN} />
      <path d="M-32 2 C-33 -12 -30 -22 0 -24 C30 -22 33 -12 32 2 C27 -2 27 -9 24 -12 H-24 C-27 -9 -27 -2 -32 2 Z" fill="#2B1B14" />
      {night ? (
        <>
          <circle cx="0" cy="-43" r="7" fill="#F4F7FF" />
          <path d="M-31 -12 C-33 -50 33 -50 31 -12 Z" fill="var(--pl-ali-trim, #6366F1)" />
          <rect x="-34" y="-19" width="68" height="14" rx="7" fill="#F4F7FF" />
        </>
      ) : (
        <>
          <path d="M-26 -14 C-26 -46 26 -46 26 -14 Z" fill="#E0B96A" />
          <path d="M-25.5 -24 Q0 -17 25.5 -24 L26 -12 H-26 Z" fill="var(--pl-ali-trim, #6366F1)" />
          <ellipse cx="0" cy="-12" rx="46" ry="8" fill="#E0B96A" />
          <path d="M-46 -12 A46 8 0 0 0 46 -12 A46 5 0 0 1 -46 -12 Z" fill="#A87B33" opacity="0.6" />
        </>
      )}
      <g data-testid="ali-sign">
        {mood === "happy" ? (
          talking ? (
            <path d="M-43 2 q-5 7 0 14 M-52 -3 q-9 12 0 24" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" opacity={calm ? 1 : 0.35 + 0.65 * voice} />
          ) : null
        ) : mood === "wow" ? (
          <path d="M28 -42 l4 -12 M39 -35 l9 -9 M47 -26 l12 -5 M-28 -42 l-4 -12 M-39 -35 l-9 -9 M-47 -26 l-12 -5" fill="none" stroke="#FDE047" strokeWidth="4.5" strokeLinecap="round" opacity={0.75 + 0.25 * voice} />
        ) : (
          <g transform="translate(57 -4) rotate(10)">
            <VisorLight mood={mood} wall={wall} talking={talking} calm={calm} />
          </g>
        )}
      </g>
    </g>
  );
}

/**
 * Ali the Star Explorer, a child in a closed space helmet. Feet at (0, 0), about 146 units tall.
 * With `outdoor`, Ali wears a sun hat, a shirt and a backpack, for stories on Earth. At "night" a warm cap takes the place of the sun hat.
 */
export function Ali({ pose, wall, talking, calm, outdoor = false }: { pose: AliPose; wall: number; talking: boolean; calm: boolean; outdoor?: boolean | "night" }) {
  const { left = 14, right = 14, mood = "happy", look = { x: 0, y: 0 } } = pose;
  const breathe = calm ? 0 : Math.sin(wall * 2.4);
  const sway = calm ? 0 : Math.sin(wall * 1.7) * 2;

  // Raised arms open wider than asked, so the helmet does not hide the hands.
  const spread = (angle: number) => (angle > 90 ? 90 + (angle - 90) * 0.65 : angle);
  const arm = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 19} -60) rotate(${-side * spread(angle)})`}>
      {outdoor ? (
        <>
          <line x1="0" y1="8" x2="0" y2="24" stroke={SKIN} strokeWidth="10" strokeLinecap="round" />
          <line x1="0" y1="0" x2="0" y2="10" stroke="#DDE6F7" strokeWidth="14" strokeLinecap="round" />
          <circle cx="0" cy="28" r="7" fill={SKIN} />
        </>
      ) : (
        <>
          <line x1="0" y1="0" x2="0" y2="22" stroke="#DDE6F7" strokeWidth="13" strokeLinecap="round" />
          <line x1="0" y1="18" x2="0" y2="20" stroke="var(--pl-ali-visor, #22D3EE)" strokeWidth="13" />
          <circle cx="0" cy="28" r="7.5" fill="var(--pl-ali-boots, #F97316)" />
        </>
      )}
    </g>
  );
  const cloth = outdoor ? "#3B5B92" : "#C3D0EA";
  const tilt = mood === "puzzled" ? 9 : sway;

  return (
    <g>
      <ellipse cx="0" cy="2" rx="32" ry="6" fill="#0B1026" opacity="0.35" />
      <rect x="-28" y="-66" width="56" height={outdoor ? 40 : 34} rx="9" fill={outdoor ? "#B45309" : "#94A3C8"} />
      <rect x="-18" y="-27" width="15" height="26" rx="6" fill={cloth} />
      <rect x="3" y="-27" width="15" height="26" rx="6" fill={cloth} />
      <rect x="-21" y="-8" width="19" height="11" rx="5" fill="var(--pl-ali-boots, #F97316)" />
      <rect x="2" y="-8" width="19" height="11" rx="5" fill="var(--pl-ali-boots, #F97316)" />
      {arm(-1, left)}
      <rect x="-22" y="-70" width="44" height="50" rx="16" fill="#F4F7FF" />
      {outdoor ? (
        <>
          <path d="M-22 -33 H22 C22 -24 16 -20 8 -20 H-8 C-16 -20 -22 -24 -22 -33 Z" fill={cloth} />
          <path d="M-15 -69 V-33 M15 -69 V-33" stroke="#B45309" strokeWidth="5" />
        </>
      ) : (
        <rect x="-22" y="-36" width="44" height="6" fill="var(--pl-ali-trim, #6366F1)" />
      )}
      <path d="M0 -61 l2.9 5.9 6.5 .9 -4.7 4.6 1.1 6.5 -5.8 -3 -5.8 3 1.1 -6.5 -4.7 -4.6 6.5 -.9 Z" fill="#FBBF24" />
      {arm(1, right)}

      {outdoor ? (
        <g transform={`translate(${look.x * 3} ${-102 + breathe * 0.8 + look.y * 2}) rotate(${tilt + look.x * 3})`}>
          <HatHead mood={mood} wall={wall} talking={talking} calm={calm} night={outdoor === "night"} />
        </g>
      ) : (
        <g transform={`translate(0 ${-108 + breathe * 0.8}) rotate(${tilt})`}>
          <circle r="38" fill="#F4F7FF" />
          <path d="M-38 0 A38 38 0 0 0 38 0 C33 20 17 30 0 30 C-17 30 -33 20 -38 0 Z" fill="#DDE6F7" />
          <rect x="-43" y="-9" width="9" height="18" rx="4.5" fill="var(--pl-ali-trim, #6366F1)" />
          <rect x="34" y="-9" width="9" height="18" rx="4.5" fill="var(--pl-ali-trim, #6366F1)" />
          <rect x="-20" y="33" width="40" height="8" rx="4" fill="var(--pl-ali-trim, #6366F1)" />
          <rect x="-29" y="-20" width="58" height="42" rx="20" fill="#111A3E" />
          <g data-testid="ali-visor" transform={`translate(${look.x * 5} ${1 + look.y * 3})`}>
            <VisorLight mood={mood} wall={wall} talking={talking} calm={calm} />
          </g>
          <path d="M-22 -5 A14 11 0 0 1 -12 -14" fill="none" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}
