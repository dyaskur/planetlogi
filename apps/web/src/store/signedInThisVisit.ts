import { useAuthStore } from "./authStore";

let signedIn = false;
useAuthStore.subscribe((state) => {
  if (state.user) signedIn = true;
});

/** True once anyone has been signed in since this page loaded, including after they sign out. */
export function wasSignedInThisVisit(): boolean {
  return signedIn;
}
