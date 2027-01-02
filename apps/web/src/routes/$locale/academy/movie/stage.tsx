import { useId, type PointerEvent, type ReactNode } from "react";
import { Ali, type AliPose } from "./Ali";
import type { MovieSceneProps, MovieView } from "./MoviePlayer";
import { BigText, noise, SceneButton } from "./props";
import { backOut, clamp01, easeInOut, easeOut, lerp, ramp, type MovieCue } from "./timeline";

/** Height of the horizon where characters stand. */
export const GROUND = 272;
const ALI_X = 72;

/** Zoom, then the point the camera centres on. [1, 200, 220] shows the whole stage. */
export type CameraShot = [zoom: number, x: number, y: number];

export type Palette = {
  sky: [string, string, string];
  hill: string;
  ground: [string, string];
  crater: string;
  shine: string;
  planet: [string, string];
};

export const PALETTES = {
  violet: { sky: ["#12103A", "#31277A", "#B0528F"], hill: "#4B3DA6", ground: ["#6D5BD0", "#33298A"], crater: "#2A2178", shine: "#8B7BE8", planet: ["#FDBA74", "#DB2777"] },
  tropica: { sky: ["#08203E", "#0F5C6E", "#F2A65A"], hill: "#0F766E", ground: ["#22A06B", "#0B5D4B"], crater: "#0A4F41", shine: "#6EE7A8", planet: ["#FDE68A", "#F97316"] },
  aquaris: { sky: ["#0A1440", "#1B3F94", "#5CB8E4"], hill: "#1E63A8", ground: ["#2E8BC9", "#134A86"], crater: "#103F75", shine: "#8FD6FF", planet: ["#C4B5FD", "#7C3AED"] },
  day: { sky: ["#2C86C9", "#6DBBEA", "#CBEBE4"], hill: "#4C9A63", ground: ["#5FAE57", "#2F7A48"], crater: "#2F7A48", shine: "#8AD07A", planet: ["#FEF3C7", "#FBBF24"] },
  night: { sky: ["#0A0F2E", "#1A2A5E", "#3A5A8C"], hill: "#17343A", ground: ["#2B5B45", "#112C27"], crater: "#112C27", shine: "#3E7A5C", planet: ["#FEF3C7", "#FDE68A"] },
  lumina: { sky: ["#070B2B", "#152A6B", "#3E5BB8"], hill: "#1B2F78", ground: ["#2A4AA0", "#0E1B4D"], crater: "#0B1640", shine: "#22D3EE", planet: ["#FDE68A", "#0891B2"] },
} satisfies Record<string, Palette>;

type Clock = Pick<MovieSceneProps, "at" | "calm">;

/** Time helpers for one frame of a scene. */
export function sceneClock({ at, calm }: Clock, cues: MovieCue[], view: MovieView) {
  const spread = Math.min(1.75, view.w / 400);
  return {
    /** Spreads the layout sideways on wide screens. */
    X: (x: number) => 200 + (x - 200) * spread,
    /** Id of the cue that is playing. */
    now: [...cues].reverse().find((cue) => at(cue.id) >= 0)?.id ?? cues[0]!.id,
    since: (id: string, delay: number, length: number) => ramp(at(id), delay, length),
    /** Height of `times` happy jumps that start with a cue. */
    hop: (id: string, times: number) => {
      const e = at(id);
      return calm || e < 0 || e > times * 0.5 ? 0 : Math.abs(Math.sin((e / 0.5) * Math.PI)) * 26;
    },
  };
}

/** Glides from shot to shot. Cues without a shot keep the previous one. */
export function cameraAt({ at, calm }: Clock, cues: MovieCue[], shots: Record<string, CameraShot>): CameraShot {
  let camera = shots[cues[0]!.id] ?? [1, 200, 220];
  for (const cue of cues.slice(1)) {
    const shot = shots[cue.id];
    if (!shot || at(cue.id) < 0) continue;
    const k = calm ? 1 : easeInOut(ramp(at(cue.id), 0, 1.1));
    camera = [lerp(camera[0], shot[0], k), lerp(camera[1], shot[1], k), lerp(camera[2], shot[2], k)];
  }
  return camera;
}

export function flight(k: number, from: { x: number; y: number }, to: { x: number; y: number }, lift: number) {
  const e = easeInOut(k);
  return { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) - lift * 4 * k * (1 - k) };
}

/** Pointer position in the coordinates of the element that received the event. */
export function localPoint(event: PointerEvent<SVGGraphicsElement>) {
  const matrix = event.currentTarget.getScreenCTM?.();
  if (!matrix) return null;
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}

/** Sky, planet and ground, with everything else inside the camera. On Earth, `sky` takes the place of the stars and planet, and the ground has no craters. */
export function SpaceStage({
  view,
  wall,
  camera,
  palette,
  X,
  quake = 0,
  planet = { x: 338, y: 54, scale: 1 },
  sky,
  children,
}: {
  view: MovieView;
  wall: number;
  camera: CameraShot;
  palette: Palette;
  X: (x: number) => number;
  quake?: number;
  planet?: { x: number; y: number; scale: number };
  sky?: ReactNode;
  children: ReactNode;
}) {
  const uid = useId().replace(/:/g, "");
  const [zoom, camX, camY] = camera;
  const midY = view.y + view.h / 2;
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.sky[0]} />
          <stop offset="0.55" stopColor={palette.sky[1]} />
          <stop offset="1" stopColor={palette.sky[2]} />
        </linearGradient>
        <linearGradient id={`${uid}ground`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.ground[0]} />
          <stop offset="1" stopColor={palette.ground[1]} />
        </linearGradient>
        <radialGradient id={`${uid}planet`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor={palette.planet[0]} />
          <stop offset="1" stopColor={palette.planet[1]} />
        </radialGradient>
      </defs>

      <rect x={view.x} y={view.y} width={view.w} height={view.h} fill={`url(#${uid}sky)`} />
      {sky ?? Array.from({ length: 46 }, (_, i) => (
        <circle
          key={i}
          cx={view.x + noise(i, 7) * view.w}
          cy={view.y + noise(i, 8) * (GROUND - 30 - view.y)}
          r={0.8 + noise(i, 9) * 1.6}
          fill="#FFFFFF"
          opacity={0.35 + 0.55 * Math.abs(Math.sin(wall * (0.6 + noise(i, 10)) + i))}
        />
      ))}
      {sky ? null : <g transform={`translate(${X(planet.x) - (camX - 200) * 0.25 + Math.sin(wall * 0.25) * 5} ${planet.y - (camY - 220) * 0.2}) scale(${planet.scale})`}>
        <circle r="34" fill={`url(#${uid}planet)`} />
        <path d="M-52 13 C-32 27 32 5 52 -13 C44 -21 34 -18 31 -14 C40 -8 -20 14 -31 14 C-36 6 -50 7 -52 13 Z" fill="#FDE68A" opacity="0.9" />
      </g>}

      <g transform={`translate(${200 + quake * Math.sin(wall * 47)} ${midY + quake * Math.cos(wall * 39)}) scale(${zoom}) translate(${-X(camX)} ${-(midY + camY - 220)})`}>
        <path d="M-2600 268 H-900 C-560 190 -330 262 -120 236 C40 214 90 246 210 232 C340 216 420 254 560 226 C800 190 1000 260 1300 236 H3000 V900 H-2600 Z" fill={palette.hill} opacity="0.75" />
        <path d="M-2600 262 H-900 C-500 236 -200 262 60 254 C240 248 420 262 700 250 C900 244 1100 262 1300 254 H3000 V900 H-2600 Z" fill={`url(#${uid}ground)`} />
        {sky ? null : [[40, 300, 26], [365, 296, 20], [150, 432, 34], [330, 424, 24], [-90, 350, 38], [500, 350, 36]].map(([x, y, r]) => (
          <g key={x}>
            <ellipse cx={X(x!)} cy={y} rx={r} ry={r! * 0.32} fill={palette.crater} opacity="0.55" />
            <ellipse cx={X(x!)} cy={y! + 2} rx={r! * 0.8} ry={r! * 0.2} fill={palette.shine} opacity="0.35" />
          </g>
        ))}
        {children}
      </g>
    </g>
  );
}

/** Ali on the left of the stage. Walks in with the first cue and waves in the first and last. */
export function AliActor({
  at,
  wall,
  calm,
  talking,
  cues,
  poses,
  now,
  X,
  jump = 0,
  outdoor,
  children,
}: Pick<MovieSceneProps, "at" | "wall" | "calm" | "talking"> & {
  cues: MovieCue[];
  poses: Record<string, AliPose>;
  now: string;
  X: (x: number) => number;
  jump?: number;
  outdoor?: boolean;
  children?: ReactNode;
}) {
  const enter = calm ? 1 : easeOut(ramp(at(cues[0]!.id), 0, 1.1));
  const waving = now === cues[0]!.id || now === cues[cues.length - 1]!.id;
  const pose = poses[now] ?? {};
  const step = enter < 1 ? Math.abs(Math.sin(enter * Math.PI * 3)) * 20 : 0;
  return (
    <g transform={`translate(${X(ALI_X) - (1 - enter) * 190} ${GROUND + 10 - jump - step})`}>
      <Ali pose={waving ? { ...pose, right: 145 + (calm ? 0 : Math.sin(wall * 9) * 22) } : pose} wall={wall} talking={talking} calm={calm} outdoor={outdoor} />
      {children}
    </g>
  );
}

/** Question marks that pop up over a puzzled Ali. `e` is the time since they start. */
export function PuzzledMarks({ e, wall }: { e: number; wall: number }) {
  return [-30, 6, 40].map((x, i) => (
    <BigText key={x} x={x} y={-158 - Math.sin(wall * 3 + i) * 5 - (i === 1 ? 9 : 0)} size={30 * backOut(ramp(e, 0.2 + i * 0.18, 0.4))} color="#FBBF24">
      ?
    </BigText>
  ));
}

export function IdeaBulb({ e, wall }: { e: number; wall: number }) {
  return (
    <g transform={`translate(40 -160) scale(${backOut(ramp(e, 0.15, 0.45))})`}>
      <circle r="27" fill="#FDE68A" opacity={0.3 + 0.15 * Math.sin(wall * 6)} />
      <path d="M-9 9 C-19 -1 -13 -18 0 -18 C13 -18 19 -1 9 9 V14 H-9 Z" fill="#FDE047" stroke="#B45309" strokeWidth="2" />
      <rect x="-7" y="14" width="14" height="7" rx="3" fill="#94A3B8" />
    </g>
  );
}

/** Rocket standing on (0, 0), 266 tall. `children` appear inside its window. */
export function Rocket({ flame, wall, screen, children }: { flame: number; wall: number; screen: string; children?: ReactNode }) {
  const uid = useId().replace(/:/g, "");
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}hull`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#BFCBE8" />
        </linearGradient>
      </defs>
      {flame > 0 ? (
        <g transform={`scale(1 ${flame * (0.85 + Math.abs(Math.sin(wall * 40)) * 0.3)})`}>
          <path d="M-26 0 Q-30 44 0 92 Q30 44 26 0 Z" fill="#F97316" />
          <path d="M-14 0 Q-16 30 0 58 Q16 30 14 0 Z" fill="#FDE68A" />
        </g>
      ) : null}
      <path d="M-58 -70 L-90 -14 L-54 -20 Z M58 -70 L90 -14 L54 -20 Z" fill="#F97316" stroke="#C2410C" strokeWidth="2" strokeLinejoin="round" />
      <rect x="-30" y="-16" width="60" height="17" rx="5" fill="#475569" />
      <path d="M-62 -24 V-176 C-62 -224 -28 -252 0 -266 C28 -252 62 -224 62 -176 V-24 Q62 -10 48 -10 H-48 Q-62 -10 -62 -24 Z" fill={`url(#${uid}hull)`} />
      <path d="M-45 -224 C-32 -244 -14 -258 0 -266 C14 -258 32 -244 45 -224 Z" fill="#F97316" />
      <rect x="-33" y="-216" width="66" height="35" rx="10" fill="#0B1026" stroke="#22D3EE" strokeWidth="3" />
      <text x="0" y="-190" textAnchor="middle" fontSize={screen.length > 3 ? 21 : 26} fontWeight="800" fill="#FBBF24">
        {screen}
      </text>
      <rect x="-53" y="-174" width="106" height="124" rx="14" fill="#131B3A" stroke="#818CF8" strokeWidth="3" />
      {children}
    </g>
  );
}

/** Smoke at lift-off. `e` is the time since the engines start. */
export function LiftoffSmoke({ e, x, y, size = 1 }: { e: number; x: number; y: number; size?: number }) {
  if (e <= 0 || e > 3.4) return null;
  return (
    <g fill="#F5F3FF">
      {Array.from({ length: 14 }, (_, i) => {
        const own = Math.max(0, e - i * 0.05);
        return (
          <circle
            key={i}
            cx={x + (noise(i, 3) - 0.5) * 190 * size * easeOut(clamp01(own))}
            cy={y + noise(i, 4) * 16 - own * 8}
            r={(9 + own * 17 * noise(i, 6)) * size}
            opacity={0.75 * (1 - clamp01(own / 2.6))}
          />
        );
      })}
    </g>
  );
}

/** 3, 2, 1 with one number every 1.1 seconds. With `calm`, each number appears and goes at full size. */
export function Countdown({ e, x, y, calm = false }: { e: number; x: number; y: number; calm?: boolean }) {
  return [3, 2, 1].map((n, i) => {
    const own = e - 0.1 - i * 1.1;
    return own > 0 && own < 1.1 ? (
      <BigText key={n} x={x} y={y} size={calm ? 96 : 96 * backOut(clamp01(own / 0.3))} color="#FBBF24" opacity={calm ? 1 : 1 - clamp01((own - 0.8) / 0.3)}>
        {n}
      </BigText>
    ) : null;
  });
}

export type QuizState = { run?: number; wrong: number[]; at: number };

const BUBBLES = ["#A78BFA", "#22D3EE", "#FB923C"];

/** Floating answers. Wrong ones shake and fade, so the learner can try again. */
export function AnswerBubbles({
  options,
  xs,
  y,
  r = 45,
  e,
  wall,
  calm,
  wrong,
  wrongAt,
  onAnswer,
}: {
  options: number[];
  xs: number[];
  y: number;
  r?: number;
  e: number;
  wall: number;
  calm: boolean;
  wrong: number[];
  wrongAt: number;
  onAnswer: (value: number) => void;
}) {
  return options.map((value, i) => {
    const off = wrong.includes(value);
    const latest = wrong[wrong.length - 1] === value ? wall - wrongAt : 9;
    const shake = latest < 0.5 ? Math.sin(latest * 40) * 8 * (1 - latest * 2) : 0;
    const scale = (backOut(ramp(e, 0.2 + i * 0.15, 0.45)) * (off ? 0.8 : 1) * r) / 45;
    return (
      <g key={value} transform={`translate(${xs[i]! + shake} ${y + (off || calm ? 0 : Math.sin(wall * 2 + i * 2) * 5)}) scale(${scale})`} opacity={off ? 0.4 : 1}>
        <SceneButton label={String(value)} onPress={() => onAnswer(value)}>
          <circle r="45" fill={BUBBLES[i % BUBBLES.length]} stroke="#FFFFFF" strokeWidth="4" />
          <ellipse cx="-15" cy="-21" rx="13" ry="7" fill="#FFFFFF" opacity="0.55" transform="rotate(-30 -15 -21)" />
          <text y="15" textAnchor="middle" fontSize="42" fontWeight="800" fill="#0B1026">
            {value}
          </text>
        </SceneButton>
      </g>
    );
  });
}
