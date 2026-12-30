import { useAuthStore } from "./authStore";

const KEY = "planetlogi:signed-out-at";
let signedOutAt = 0;

// Local storage, so that signing out in one tab also covers the others.
useAuthStore.subscribe((state, previous) => {
  if (state.user?.id === previous.user?.id) return;
  signedOutAt = state.user ? 0 : Date.now();
  try {
    if (signedOutAt) window.localStorage.setItem(KEY, String(signedOutAt));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Without storage this covers only the current page load.
  }
});

function lastSignOut(): number {
  try {
    return Number(window.localStorage.getItem(KEY)) || signedOutAt;
  } catch {
    return signedOutAt;
  }
}

/**
 * True when the open page may be left over from the person who signed out on this device: it was
 * loaded before that, or came back through a reload or the Back button. A bookmark opened
 * afterwards is a new visit. Signing in clears this.
 */
export function openedBeforeSignOut(): boolean {
  const at = lastSignOut();
  if (!at) return false;
  const [load] = performance.getEntriesByType?.("navigation") ?? [];
  const newVisit = (load as PerformanceNavigationTiming | undefined)?.type === "navigate";
  return !newVisit || at >= performance.timeOrigin;
}
