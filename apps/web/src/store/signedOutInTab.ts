import { useAuthStore } from "./authStore";

const KEY = "planetlogi:signed-out";
let signedOut = false;
try {
  signedOut = window.sessionStorage.getItem(KEY) !== null;
} catch {
  // Without storage this lasts until the page reloads.
}

useAuthStore.subscribe((state, previous) => {
  if (Boolean(state.user) === Boolean(previous.user)) return;
  signedOut = !state.user;
  try {
    if (signedOut) window.sessionStorage.setItem(KEY, "1");
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // See above.
  }
});

/** True after someone signs out in this tab, until someone signs in. It survives a reload. */
export function wasSignedOutInTab(): boolean {
  return signedOut;
}
