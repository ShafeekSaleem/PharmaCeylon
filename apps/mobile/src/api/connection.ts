import { useSyncExternalStore } from "react";
import type { AppStateStatus } from "react-native";

/**
 * Whether the phone can reach PharmaCeylon right now (phone app review, Phase 0).
 *
 * Before this the app only found out it was offline once a call failed, so Approve looked ready
 * until the tap. Now every call reports what happened (`report`), a small read of the API's
 * public `/health` runs when the app comes back to the screen and every so often while it is
 * open (`start`), and Approve and Reject ask once more just before they send (`check`).
 *
 * It needs no new native module: it watches the API itself, which also covers a phone with
 * signal but no way through to the server. `/health` reads no database.
 */
export type Connection = "online" | "offline" | "unknown";

/** How often to look while the app is open and the last look worked. */
export const ONLINE_CHECK_MS = 30_000;
/** How often to look while it can't reach the server, so the banner clears soon after. */
export const OFFLINE_CHECK_MS = 10_000;
/** How long one look may take. A server that is waking up counts as unreachable meanwhile. */
export const CHECK_TIMEOUT_MS = 8_000;

type AppStateSource = {
  currentState?: string | null;
  addEventListener(type: "change", listener: (state: AppStateStatus) => void): { remove(): void };
};

type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export function createConnectionMonitor({
  probe,
  timers = {
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
}: {
  /** Resolves `true` when the API answered. Never rejects. */
  probe: () => Promise<boolean>;
  timers?: Timers;
}) {
  let state: Connection = "unknown";
  const listeners = new Set<() => void>();
  let inFlight: Promise<boolean> | null = null;
  let timer: unknown = null;
  let active = false;

  function set(next: Connection) {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function schedule() {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    if (!active) return;
    timer = timers.setTimeout(
      () => {
        timer = null;
        void check();
      },
      state === "offline" ? OFFLINE_CHECK_MS : ONLINE_CHECK_MS,
    );
  }

  function report(reachable: boolean) {
    set(reachable ? "online" : "offline");
    // A fresh answer pushes the next look back; going offline brings it forward.
    if (active) schedule();
  }

  /** Looks now (one look at a time) and resolves whether the API answered. */
  function check(): Promise<boolean> {
    if (!inFlight) {
      inFlight = probe()
        .catch(() => false)
        .then((reachable) => {
          inFlight = null;
          report(reachable);
          return reachable;
        });
    }
    return inFlight;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    report,
    check,
    /** Looks while the app is on screen, and stops in the background (no battery or data then). */
    start(appState: AppStateSource): () => void {
      const onChange = (next: AppStateStatus) => {
        const nowActive = next === "active";
        if (nowActive === active) return;
        active = nowActive;
        if (active) void check();
        else schedule();
      };
      onChange((appState.currentState as AppStateStatus | null | undefined) ?? "active");
      const subscription = appState.addEventListener("change", onChange);
      return () => {
        subscription.remove();
        active = false;
        schedule();
      };
    },
  };
}

export type ConnectionMonitor = ReturnType<typeof createConnectionMonitor>;

/** A look at `<API root>/health` with a short time limit and no sign-in. */
export function healthProbe(
  baseUrl: string,
  doFetch: typeof fetch = (input, init) => fetch(input, init),
  timeoutMs = CHECK_TIMEOUT_MS,
): () => Promise<boolean> {
  const url = `${baseUrl.replace(/\/+$/, "")}/health`;
  return async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The state for a screen; it re-renders when it changes. */
export function useConnection(monitor: ConnectionMonitor): Connection {
  return useSyncExternalStore(monitor.subscribe, monitor.getState, monitor.getState);
}
