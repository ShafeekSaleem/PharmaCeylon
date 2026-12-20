import type { DailyWorkItem } from "@pharmaceylon/shared";
import type { HomeTarget } from "./opening";

/**
 * Phone plan Phase 4 item 4: what the app writes to the home screen. The widget shows a count
 * only, "3 decisions waiting" with the branch scope and when it was read, never an amount or a
 * name (D5), and it reads nothing itself. The shortcuts follow the tabs the person can open.
 */

/** The native side (`modules/home-screen`, Android only). */
export type HomeScreenNative = {
  setWidget(signedIn: boolean, decisions: number, scope: string, updatedAt: number): void;
  setShortcuts(ids: string[]): void;
};

/** Decisions waiting on this person: the Work list's "Needs your decision" rows they can act on. */
export function decisionsWaiting(items: readonly Pick<DailyWorkItem, "approval" | "blocked">[]): number {
  return items.filter((item) => item.approval && !item.blocked).length;
}

/** Approvals always; Stock search only for someone who has the Stock tab. */
export function shortcutsFor(tabs: readonly string[]): HomeTarget[] {
  return tabs.includes("stock") ? ["work", "stock-search"] : ["work"];
}

export type WidgetView =
  | { signedIn: false }
  | { signedIn: true; decisions: number; scope: string; updatedAt: number };

/**
 * Writes to the native side only when something changed, and never throws: the home screen is a
 * convenience, so a missing module (Expo Go, tests, iPhone for now) or a native error is ignored.
 */
export function createHomeScreen(native: HomeScreenNative | null) {
  let lastWidget = "";
  let lastShortcuts: string | null = null;
  const safely = (write: () => void) => {
    try {
      write();
    } catch {
      // The home screen is optional; the app carries on without it.
    }
  };
  const widget = (view: WidgetView): void => {
    if (!native) return;
    const key = JSON.stringify(view);
    if (key === lastWidget) return;
    lastWidget = key;
    safely(() =>
      view.signedIn
        ? native.setWidget(true, view.decisions, view.scope, view.updatedAt)
        : native.setWidget(false, 0, "", 0),
    );
  };
  const shortcuts = (ids: readonly HomeTarget[]): void => {
    if (!native) return;
    const key = ids.join(",");
    if (key === lastShortcuts) return;
    lastShortcuts = key;
    safely(() => native.setShortcuts([...ids]));
  };
  return {
    available: native !== null,
    widget,
    shortcuts,
    /** Sign-out: the widget asks to sign in and the shortcuts go. */
    signedOut(): void {
      widget({ signedIn: false });
      shortcuts([]);
    },
  };
}

export type HomeScreen = ReturnType<typeof createHomeScreen>;
