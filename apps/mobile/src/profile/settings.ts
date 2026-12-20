import type { PreferenceSwitch, PushPreference } from "../api/notifications";
import { shellWords as words } from "../i18n/shell.words";
import { type Phrase, t } from "../i18n/words";
import type { ThemeChoice } from "../theme";

/**
 * The profile page (Dec 14 mockups): what its rows say and which switches each one changes.
 * Kept apart from the screen so it can be tested. The words are read in the chosen language
 * each time a label is read (Phase 4 item 1).
 */

function themeOption(choice: ThemeChoice, phrase: Phrase): { choice: ThemeChoice; label: string } {
  return {
    choice,
    get label() {
      return t(phrase);
    },
  };
}

export const THEME_OPTIONS: readonly { choice: ThemeChoice; label: string }[] = [
  themeOption("system", words.themeSystem),
  themeOption("light", words.themeLight),
  themeOption("dark", words.themeDark),
];

function alertKind(
  id: string,
  label: Phrase,
  hint: Phrase,
  switches: readonly PreferenceSwitch[],
): { id: string; label: string; hint: string; switches: readonly PreferenceSwitch[] } {
  return {
    id,
    get label() {
      return t(label);
    },
    get hint() {
      return t(hint);
    },
    switches,
  };
}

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
  alertKind("stock", words.alertStock, words.alertStockHint, ["inventoryEnabled", "expiryEnabled"]),
  alertKind("purchasing", words.alertPurchasing, words.alertPurchasingHint, ["purchasingEnabled"]),
  alertKind("transfers", words.alertTransfers, words.alertTransfersHint, ["transfersEnabled"]),
  alertKind("stocktakes", words.alertStocktakes, words.alertStocktakesHint, ["stocktakesEnabled"]),
  alertKind("sales", words.alertSales, words.alertSalesHint, ["salesEnabled"]),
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
  return t(words.lockAfterTime, { count: minutes });
}

/** The lock time choices as the profile page shows them: "1 min", "5 min", "15 min". */
export function lockChoiceLabel(minutes: number): string {
  return t(words.lockChoice, { minutes });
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
  { id: "off", from: null, to: null },
  { id: "22-7", from: "22:00", to: "07:00" },
  { id: "21-8", from: "21:00", to: "08:00" },
  { id: "23-6", from: "23:00", to: "06:00" },
].map(({ id, from, to }) => ({
  id,
  from,
  to,
  // "Off", "10 PM to 7 AM", read in the chosen language.
  get label() {
    return from === null || to === null
      ? t(words.quietOff)
      : t(words.quietRange, { from: clockLabel(from), to: clockLabel(to) });
  },
}));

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
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  const clock = minutes ? `${hour}:${String(minutes).padStart(2, "0")}` : `${hour}`;
  return t(hours < 12 ? words.clockAm : words.clockPm, { time: clock });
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
