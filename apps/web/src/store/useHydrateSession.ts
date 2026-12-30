import { useEffect } from "react";
import { useAuthStore } from "./authStore";

/**
 * Checks the session on load, and again on every reconnection until one check succeeds. A
 * reconnection checks twice if needed: the first try can share a session refresh that started
 * before the connection returned and is about to fail.
 */
export function useHydrateSession() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const hydrated = useAuthStore((s) => s.hydrated);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  useEffect(() => {
    if (hydrated) return;
    const retry = async () => {
      await hydrate();
      if (!useAuthStore.getState().hydrated) await hydrate();
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [hydrated, hydrate]);
}
