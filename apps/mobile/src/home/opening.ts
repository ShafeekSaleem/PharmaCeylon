/**
 * Phone plan Phase 4 item 4: the home screen shortcuts ("Approvals", "Stock search") and the
 * count-only widget open the app with `pharmaceylon://open/<target>`. Like a tapped push, the
 * target waits here until the tabs are showing and the app is unlocked, then opens.
 */

export type HomeTarget = "work" | "stock-search";

const TARGETS: readonly HomeTarget[] = ["work", "stock-search"];

/**
 * The target named by an incoming link, or null. Expo Router hands the link over as a full URL
 * (`pharmaceylon://open/work`) or as a path (`/open/work`), so both are read.
 */
export function homeTargetOf(path: string): HomeTarget | null {
  const match = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/*open\/([a-z-]+)\/?(?:[?#].*)?$/i.exec(path.trim());
  const target = match?.[1]?.toLowerCase();
  if (!target) return null;
  return (TARGETS as readonly string[]).includes(target) ? (target as HomeTarget) : null;
}

export function createHomeOpening() {
  let pending: HomeTarget | null = null;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    open(target: HomeTarget): void {
      pending = target;
      changed();
    },
    peek: () => pending,
    take(): HomeTarget | null {
      const target = pending;
      pending = null;
      if (target) changed();
      return target;
    },
    /** Signing out drops a shortcut that was never opened. */
    clear(): void {
      if (!pending) return;
      pending = null;
      changed();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type HomeOpening = ReturnType<typeof createHomeOpening>;
