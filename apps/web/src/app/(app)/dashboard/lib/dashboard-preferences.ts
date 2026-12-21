import type { WidgetInstance } from "../widgets/types";

/**
 * Customise settings that are not canvas positions (Dec 2026 redesign): which key figures a view
 * shows, which signals it hides, and the card order of the All branches view. They are saved in
 * the same per-user layout as the canvas, as entries whose key holds a colon, so canvas keys
 * (which never do) and settings never mix and no new table is needed.
 *
 *   view:<view>                 the view has been saved at least once
 *   figure:<view>:<id>          x = the figure's slot, 0 to 3
 *   signal-off:<view>:<key>     a hidden signal
 *   card:<view>:<key>           x = column (0 wide, 1 narrow), y = order in the column (before Dec 21)
 *   canvas:<view>               the view's widgets are saved as tiles (Dec 21)
 *   tile:<view>:<key>           a widget's position on the view's canvas, as on Current branch
 */
export type DashboardView = "branch" | "branches";

export type CardOrder = { wide: string[]; narrow: string[] };

export type ViewPreferences = {
  /** Null until the view is saved, so the defaults apply. */
  saved: boolean;
  figures: string[] | null;
  hiddenSignals: string[];
  cards: CardOrder | null;
  /** All branches' own canvas (Dec 21), like Current branch's; null until it is saved. */
  tiles: WidgetInstance[] | null;
};

export const EMPTY_PREFERENCES: ViewPreferences = {
  saved: false,
  figures: null,
  hiddenSignals: [],
  cards: null,
  tiles: null,
};

export function isPreferenceEntry(key: string): boolean {
  return key.includes(":");
}

/** This view's settings from the saved entries. */
export function readPreferences(
  entries: WidgetInstance[],
  view: DashboardView,
): ViewPreferences {
  const figures: Array<{ id: string; slot: number }> = [];
  const hiddenSignals: string[] = [];
  const wide: Array<{ key: string; y: number }> = [];
  const narrow: Array<{ key: string; y: number }> = [];
  const tiles: WidgetInstance[] = [];
  let saved = false;
  let canvas = false;
  for (const entry of entries) {
    const [kind, entryView, ...rest] = entry.key.split(":");
    if (entryView !== view) continue;
    const id = rest.join(":");
    if (kind === "view") saved = true;
    else if (kind === "canvas") canvas = true;
    else if (kind === "tile" && id) tiles.push({ key: id, x: entry.x, y: entry.y });
    else if (kind === "figure" && id) figures.push({ id, slot: entry.x });
    else if (kind === "signal-off" && id) hiddenSignals.push(id);
    else if (kind === "card" && id)
      (entry.x === 1 ? narrow : wide).push({ key: id, y: entry.y });
  }
  const byY = (a: { y: number }, b: { y: number }) => a.y - b.y;
  return {
    saved,
    figures: figures.length
      ? figures.sort((a, b) => a.slot - b.slot).map(({ id }) => id)
      : null,
    hiddenSignals,
    cards:
      saved && (wide.length || narrow.length)
        ? {
            wide: wide.sort(byY).map(({ key }) => key),
            narrow: narrow.sort(byY).map(({ key }) => key),
          }
        : saved
          ? { wide: [], narrow: [] }
          : null,
    tiles: canvas ? tiles : null,
  };
}

/** The entries that save this view's settings. */
export function writePreferences(
  prefs: ViewPreferences,
  view: DashboardView,
): WidgetInstance[] {
  return [
    { key: `view:${view}`, x: 0, y: 0 },
    ...(prefs.figures ?? []).map((id, slot) => ({
      key: `figure:${view}:${id}`,
      x: slot,
      y: 0,
    })),
    ...prefs.hiddenSignals.map((key) => ({
      key: `signal-off:${view}:${key}`,
      x: 0,
      y: 0,
    })),
    ...(prefs.cards
      ? [
          ...prefs.cards.wide.map((key, y) => ({ key: `card:${view}:${key}`, x: 0, y })),
          ...prefs.cards.narrow.map((key, y) => ({ key: `card:${view}:${key}`, x: 1, y })),
        ]
      : []),
    ...(prefs.tiles
      ? [
          { key: `canvas:${view}`, x: 0, y: 0 },
          ...prefs.tiles.map(({ key, x, y }) => ({ key: `tile:${view}:${key}`, x, y })),
        ]
      : []),
  ];
}

/** Saved entries that belong to another view, kept as they are when this view saves. */
export function otherViewEntries(
  entries: WidgetInstance[],
  view: DashboardView,
): WidgetInstance[] {
  return entries.filter(
    (entry) => isPreferenceEntry(entry.key) && entry.key.split(":")[1] !== view,
  );
}

export function samePreferences(a: ViewPreferences, b: ViewPreferences): boolean {
  return (
    JSON.stringify(writePreferences(a, "branch")) ===
    JSON.stringify(writePreferences(b, "branch"))
  );
}

/** The figures a view shows: the saved picks that still exist, topped up from the defaults. */
export function resolveFigures(
  picked: string[] | null,
  defaults: string[],
  available: string[],
): string[] {
  const allowed = new Set(available);
  const chosen = (picked ?? defaults).filter((id) => allowed.has(id));
  const unique = [...new Set(chosen)];
  for (const id of defaults) {
    if (unique.length >= 4) break;
    if (allowed.has(id) && !unique.includes(id)) unique.push(id);
  }
  return unique.slice(0, 4);
}
