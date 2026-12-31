import { ApiError, type SpeedDrillView } from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";

/**
 * The speed drill this browser tab has started. The server keeps the drill; the
 * tab only remembers which one it was, so that a child who comes back too late
 * still finds the result.
 */
interface SavedDrill {
  id: string;
  /** False when the child went to another practice tab on purpose. */
  open: boolean;
}

const storageKey = (account: string) => `pl_speed_drill_${account}`;

function load(account: string): SavedDrill | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(storageKey(account)) ?? "null");
    return typeof saved?.id === "string" ? { id: saved.id, open: saved.open === true } : null;
  } catch {
    return null;
  }
}

export function rememberDrill(account: string, id: string) {
  try {
    window.sessionStorage.setItem(storageKey(account), JSON.stringify({ id, open: true }));
  } catch {
    // Without storage the server still knows a drill that is running.
  }
}

export function forgetDrill(account: string) {
  try {
    window.sessionStorage.removeItem(storageKey(account));
  } catch {
    // Nothing was stored.
  }
}

export function closeDrillTab(account: string) {
  const saved = load(account);
  if (!saved) return;
  try {
    window.sessionStorage.setItem(storageKey(account), JSON.stringify({ ...saved, open: false }));
  } catch {
    // The drill then opens again by itself, which loses nothing.
  }
}

export function isDrillTabOpen(account: string): boolean {
  return load(account)?.open === true;
}

let pendingPause: Promise<unknown> | null = null;

/** Stops the clock of a drill whose page closes, while it has pauses left. */
export function pauseOnLeave(drill: SpeedDrillView | null, locale: string) {
  if (drill?.status !== "ACTIVE" || drill.pauseCount >= drill.maxPauses) return;
  // Without a pause the clock runs on, and the drill can still be continued.
  const pause = apiClient.pauseSpeedDrill(drill.drillId, locale).catch(() => undefined);
  pendingPause = pause;
  void pause.finally(() => {
    if (pendingPause === pause) pendingPause = null;
  });
}

async function orNull(request: Promise<SpeedDrillView>): Promise<SpeedDrillView | null> {
  try {
    return await request;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** The drill to go on with, or the result of the one that ended in the meantime. */
export async function restoreDrill(account: string, locale: string): Promise<SpeedDrillView | null> {
  // A page that comes back at once must not see the drill as still running.
  await pendingPause;
  const drill = await findDrill(account, locale);
  const running = drill?.status === "ACTIVE" || drill?.status === "PAUSED";
  // The last answer was sent, but the page closed before it could end the drill.
  return drill && running && nextDrillQuestion(drill) === null
    ? apiClient.finishSpeedDrill(drill.drillId, locale)
    : drill;
}

async function findDrill(account: string, locale: string): Promise<SpeedDrillView | null> {
  const saved = load(account);
  if (saved) {
    const drill = await orNull(apiClient.getSpeedDrill(saved.id, locale));
    if (drill) return drill;
    forgetDrill(account);
  }
  return orNull(apiClient.getActiveSpeedDrill(locale));
}

/** Position of the question to go on with, or null when all are answered. */
export function nextDrillQuestion(drill: SpeedDrillView): number | null {
  const next = Math.max(0, ...drill.answeredIndexes);
  if (next < drill.questions.length) return next;
  const skipped = drill.questions.findIndex((_, idx) => !drill.answeredIndexes.includes(idx + 1));
  return skipped < 0 ? null : skipped;
}
