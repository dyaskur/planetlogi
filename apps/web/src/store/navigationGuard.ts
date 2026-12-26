export type NavigationGuard = () => boolean;

const localeSwitchGuards = new Set<NavigationGuard>();

/**
 * Registers a synchronous confirmation guard invoked before TopNavShell switches
 * the application locale. Returning false cancels the switch before setAppLocale
 * or navigate runs. Returns an unregister callback suitable for useEffect cleanup.
 */
export function registerLocaleSwitchGuard(guard: NavigationGuard): () => void {
  localeSwitchGuards.add(guard);
  return () => {
    localeSwitchGuards.delete(guard);
  };
}

export function confirmLocaleSwitch(): boolean {
  for (const guard of localeSwitchGuards) {
    if (!guard()) return false;
  }
  return true;
}
