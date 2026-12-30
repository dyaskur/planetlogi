import { useEffect } from "react";
import { useAuthStore } from "./authStore";

/** Checks the session on load, and again on reconnecting when the first check failed offline. */
export function useHydrateSession() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const failed = useAuthStore((s) => s.hydrationError);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  useEffect(() => {
    if (!failed) return;
    const retry = () => void hydrate();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed, hydrate]);
}
