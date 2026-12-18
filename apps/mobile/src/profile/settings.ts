import type { PreferenceSwitch, PushPreference } from "../api/notifications";
import type { ThemeChoice } from "../theme";

/**
 * The profile page (Dec 14 mockups): what its rows say and which switches each one changes.
 * Kept apart from the screen so it can be tested.
 */

export const THEME_OPTIONS: readonly { choice: ThemeChoice; label: string }[] = [
  { choice: "system", label: "System" },
  { choice: "light", label: "Light" },
  { choice: "dark", label: "Dark" },
];

/**
 * The kinds of alert, as Settings › Notifications on the web keeps them. "Stock and expiry" is
 * two switches on the web; the phone turns both on or off together.
 */
export const ALERT_KINDS: readonly {
  id: string;
  label: string;
  hint: string;
  switches: readonly PreferenceSwitch[];
}[] = [
  {
    id: "stock",
    label: "Stock and expiry",
    hint: "Low stock, stock-outs and short-dated batches",
    switches: ["inventoryEnabled", "expiryEnabled"],
  },
  {
    id: "purchasing",
    label: "Purchasing and returns",
    hint: "Purchase orders, deliveries and supplier returns",
    switches: ["purchasingEnabled"],
  },
  {
    id: "transfers",
    label: "Transfers",
    hint: "Stock moving between branches",
    switches: ["transfersEnabled"],
  },
  {
    id: "stocktakes",
    label: "Stocktakes",
    hint: "Counts to review and post",
    switches: ["stocktakesEnabled"],
  },
  {
    id: "sales",
    label: "Sales and counters",
    hint: "Counters and sales at the till",
    switches: ["salesEnabled"],
  },
];

/** A kind is on unless one of its switches was turned off. */
export function kindOn(prefs: PushPreference | undefined, switches: readonly PreferenceSwitch[]) {
  return switches.every((key) => prefs?.[key] !== false);
}

/** The change that turns a kind on or off. */
export function kindChange(
  switches: readonly PreferenceSwitch[],
  on: boolean,
): Partial<PushPreference> {
  return Object.fromEntries(switches.map((key) => [key, on]));
}

/** "1 minute", "5 minutes": how long the app waits in the background before it locks. */
export function lockAfterText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/** The lock time choices as the profile page shows them: "1 min", "5 min", "15 min". */
export function lockChoiceLabel(minutes: number): string {
  return `${minutes} min`;
}
