import { useAuthStore } from "./authStore";

const SIGN_OUT_KEY = "planetlogi:signed-out-at";
const VISIT_KEY = "planetlogi:visit-at";

/** When someone last signed out on this device, in any tab. */
let signedOutAt = 0;
/** When this tab's visit began. 0 means unknown, which counts as before any sign-out. */
let visitAt = 0;

function setVisit(at: number) {
  visitAt = at;
  try {
    window.sessionStorage.setItem(VISIT_KEY, String(at));
  } catch {
    // The visit then ends with this page load.
  }
}

/** Reads the last sign-out, which may have happened in another tab. */
function lastSignOut(): number {
  try {
    signedOutAt = Math.max(signedOutAt, Number(window.localStorage.getItem(SIGN_OUT_KEY)) || 0);
  } catch {
    // Without storage, only sign-outs in this page are known.
  }
  return signedOutAt;
}

/** Call this only in the tab where someone signs out or is replaced. The other tabs follow it. */
export function recordSignOut() {
  // Always after this visit, and always a new value, so that the other tabs are told.
  signedOutAt = Math.max(Date.now(), visitAt, lastSignOut() + 1);
  try {
    window.localStorage.setItem(SIGN_OUT_KEY, String(signedOutAt));
  } catch {
    // Other tabs then find out from their next request.
  }
}

/** Starts a new visit. Call it when someone signs in. */
export function startVisit() {
  // Later than a sign-out in the same millisecond, when one person replaces another.
  setVisit(Math.max(Date.now(), lastSignOut() + 1));
}

/**
 * True when the open page may be left over from the person who last signed out on this device.
 * Opening a link or bookmark starts a visit, a reload continues it, and the Back button returns
 * to an unknown earlier one.
 */
export function openedBeforeSignOut(): boolean {
  const at = lastSignOut();
  return at > 0 && at >= visitAt;
}

const [load] = performance.getEntriesByType?.("navigation") ?? [];
const loadType = (load as PerformanceNavigationTiming | undefined)?.type;
if (loadType === "navigate") {
  setVisit(performance.timeOrigin);
} else if (loadType === "reload") {
  try {
    visitAt = Number(window.sessionStorage.getItem(VISIT_KEY)) || 0;
  } catch {
    // Unknown.
  }
} else {
  setVisit(0);
}

// The session store is also loaded outside a browser.
if (typeof document !== "undefined") {
  // Safari sends storage events only to pages that have already used storage.
  lastSignOut();

  // Someone signed out in another tab. Checking again also discards an answer still on its way.
  window.addEventListener("storage", async (event) => {
    if (event.key !== SIGN_OUT_KEY || !event.newValue) return;
    const { user, hydrated, hydrate } = useAuthStore.getState();
    if (!user && hydrated) return;
    await hydrate();
    const now = useAuthStore.getState().user;
    if (now && now.id !== user?.id) {
      // Someone else has already signed in. Take them to their home, not to this page.
      document.documentElement.style.visibility = "hidden";
      window.location.replace("/");
    }
  });

  // The Back button can restore a page exactly as it was, with the previous person's data on it.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted || !openedBeforeSignOut()) return;
    document.documentElement.style.visibility = "hidden";
    setVisit(0);
    window.location.reload();
  });
}
