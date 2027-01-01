export const DIAL_MINUTES = 12 * 60;
export const MINUTE_STEP = 5;

function mod(value: number, size: number) {
  return ((value % size) + size) % size;
}

export function shiftTime(time: number, delta: number) {
  return mod(time + delta, DIAL_MINUTES);
}

/** Minutes from one time to another. Negative when `to` is earlier, by the shorter way round the dial. */
export function minutesBetween(from: number, to: number) {
  const forward = mod(to - from, DIAL_MINUTES);
  return forward > DIAL_MINUTES / 2 ? forward - DIAL_MINUTES : forward;
}

export function formatClock(time: number) {
  const hour = Math.floor(mod(time, DIAL_MINUTES) / 60) || 12;
  return `${String(hour).padStart(2, "0")}:${String(mod(time, 60)).padStart(2, "0")}`;
}

/**
 * Turns the minute hand toward a pointer offset from the dial centre (y grows downward).
 * Takes the shorter way round, so crossing 12 also moves the hour.
 */
export function turnMinuteHand(time: number, dx: number, dy: number) {
  if (dx === 0 && dy === 0) return time;
  const degrees = mod((Math.atan2(dx, -dy) * 180) / Math.PI, 360);
  const minute = (Math.round(degrees / 6 / MINUTE_STEP) * MINUTE_STEP) % 60;
  const forward = mod(minute - time, 60);
  return shiftTime(time, forward > 30 ? forward - 60 : forward);
}

/** Point on a dial at a minute position from 0 to 60, measured from the centre. */
export function onDial(minute: number, radius: number) {
  const angle = (minute * Math.PI) / 30;
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

/** Slice of a dial between two minute positions. */
export function sectorPath(from: number, to: number, r: number) {
  const a = onDial(from, r);
  const b = onDial(to, r);
  return `M0 0 L${a.x} ${a.y} A${r} ${r} 0 ${to - from > 30 ? 1 : 0} 1 ${b.x} ${b.y} Z`;
}

/** The place nearest to a pointer offset from the dial centre, when a dial has this many places. 0 is at the top. */
export function nearestPlace(dx: number, dy: number, places: number) {
  const turns = Math.atan2(dx, -dy) / (2 * Math.PI);
  return mod(Math.round(turns * places), places);
}

export type Hand = "short" | "long";
type Point = { x: number; y: number };

/**
 * The hand under a finger: the one whose tip is nearest, or else the one whose line is under it.
 * Null when the finger is on an empty part of the dial, so a tap there moves nothing.
 */
export function handAt(finger: Point, tips: Record<Hand, Point>, reach: number): Hand | null {
  const nearest = (distance: (tip: Point) => number): { hand: Hand; gap: number } => {
    const [short, long] = [distance(tips.short), distance(tips.long)];
    return long <= short ? { hand: "long", gap: long } : { hand: "short", gap: short };
  };
  const tip = nearest((p) => Math.hypot(finger.x - p.x, finger.y - p.y));
  if (tip.gap <= reach) return tip.hand;
  const line = nearest((p) => {
    const k = Math.min(1, Math.max(0, (finger.x * p.x + finger.y * p.y) / (p.x ** 2 + p.y ** 2)));
    return Math.hypot(finger.x - p.x * k, finger.y - p.y * k);
  });
  return line.gap <= reach / 2 ? line.hand : null;
}
