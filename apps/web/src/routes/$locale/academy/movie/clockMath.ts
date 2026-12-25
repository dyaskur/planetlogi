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
