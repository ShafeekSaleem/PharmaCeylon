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

/**
 * Phase 1: quiet hours, as a few choices rather than a clock, so it takes one tap. Pushes still
 * arrive in quiet hours, with no sound or buzz. Times are the pharmacy's.
 */
export const QUIET_HOURS: readonly {
  id: string;
  label: string;
  from: string | null;
  to: string | null;
}[] = [
  { id: "off", label: "Off", from: null, to: null },
  { id: "22-7", label: "10 PM to 7 AM", from: "22:00", to: "07:00" },
  { id: "21-8", label: "9 PM to 8 AM", from: "21:00", to: "08:00" },
  { id: "23-6", label: "11 PM to 6 AM", from: "23:00", to: "06:00" },
];

/** The choice saved, or `custom` when the web or an older phone saved other times. */
export function quietHoursChoice(prefs: PushPreference | undefined): string {
  const from = prefs?.pushQuietFrom ?? null;
  const to = prefs?.pushQuietTo ?? null;
  const match = QUIET_HOURS.find((option) => option.from === from && option.to === to);
  if (match) return match.id;
  return from === null || to === null ? "off" : "custom";
}

/** "22:00" → "10 PM", "07:30" → "7:30 AM". */
export function clockLabel(time: string): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const suffix = hours < 12 ? "AM" : "PM";
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return minutes ? `${hour}:${String(minutes).padStart(2, "0")} ${suffix}` : `${hour} ${suffix}`;
}

/** A branch's pushes are on unless the person chose other branches only. */
export function branchPushOn(prefs: PushPreference | undefined, branchId: string): boolean {
  const chosen = prefs?.pushBranchIds;
  return !Array.isArray(chosen) || chosen.includes(branchId);
}

/**
 * The change for turning one branch's pushes on or off. Every branch on again saves null, so a
 * branch the person joins later is pushed too.
 */
export function branchPushChange(
  prefs: PushPreference | undefined,
  allBranchIds: readonly string[],
  branchId: string,
  on: boolean,
): Pick<PushPreference, "pushBranchIds"> {
  const current = allBranchIds.filter((id) => branchPushOn(prefs, id));
  const next = on ? [...new Set([...current, branchId])] : current.filter((id) => id !== branchId);
  return {
    pushBranchIds: allBranchIds.every((id) => next.includes(id))
      ? null
      : allBranchIds.filter((id) => next.includes(id)),
  };
}
