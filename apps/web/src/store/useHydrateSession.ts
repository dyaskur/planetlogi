import { useEffect } from "react";
import { useAuthStore } from "./authStore";

/**
 * Checks the session on load, and again on every reconnection until one check succeeds. If an
 * earlier check is still failing at that point, the store ignores its result.
 */
export function useHydrateSession() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const hydrated = useAuthStore((s) => s.hydrated);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  useEffect(() => {
    if (hydrated) return;
    const retry = () => void hydrate();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [hydrated, hydrate]);
}
