import type { DashboardRole } from "../lib/dashboard-role";
import { WIDGET_REGISTRY } from "./registry";
import { WIDGET_WIDTH_COLS, type WidgetInstance } from "./types";

const TRACK_W = 4;
const TRACKS = 3;

/** Places widgets left-to-right into whichever of 3 tracks is currently
 * shortest — the same heuristic the old content-driven masonry grid used —
 * so the day-one default layout reproduces today's visual arrangement
 * closely enough that shipping this feature doesn't change what anyone
 * sees. Only the resulting position is kept; width/height are always
 * re-derived from the registry at render time (see WidgetInstance). */
function buildDefaultLayout(
  items: { key: string; w: number; h: number }[],
): WidgetInstance[] {
  const colHeights = [0, 0, 0];
  const result: WidgetInstance[] = [];
  for (const item of items) {
    const span = Math.max(1, Math.min(TRACKS, Math.round(item.w / TRACK_W)));
    let bestCol = 0;
    let bestMax = Infinity;
    for (let c = 0; c <= TRACKS - span; c++) {
      const maxH = Math.max(...colHeights.slice(c, c + span));
      if (maxH < bestMax) {
        bestMax = maxH;
        bestCol = c;
      }
    }
    const y = bestMax;
    for (let c = bestCol; c < bestCol + span; c++) colHeights[c] = y + item.h;
    result.push({ key: item.key, x: bestCol * TRACK_W, y });
  }
  return result;
}

// Keep the default page focused. Additional supported widgets remain available through Customize.
const DEFAULT_KEYS: Record<DashboardRole, string[]> = {
  owner: [],
  manager: [],
  pharmacist: [
    "pharmacist.dispensing-throughput",
    "pharmacist.controlled-drug-activity",
    "pharmacist.frequently-dispensed",
  ],
  cashier: [
    "cashier.shift-performance",
    "cashier.payment-methods",
    "cashier.recent-transactions",
  ],
  inventory_clerk: [
    "inventory_clerk.stock-movement-trend",
    "inventory_clerk.inventory-health",
    "inventory_clerk.stock-watch",
  ],
};

function defaultLayoutForRole(role: DashboardRole): WidgetInstance[] {
  const widgets = DEFAULT_KEYS[role].flatMap((key) => {
    const widget = WIDGET_REGISTRY.find((w) => w.key === key);
    return widget
      ? [{ key, w: WIDGET_WIDTH_COLS[widget.width], h: widget.rows }]
      : [];
  });
  return buildDefaultLayout(widgets);
}

/** Current branch (redesign, Dec 2026): the widget area is three equal tracks. Today's priorities
 * is pinned at the top of the left two (see DashboardCanvas); the other wide cards stack under it
 * and the narrow ones fill the right track. Rows are first-paint guesses; vertical compaction packs
 * every card up against the one above once it has been measured. */
function branchOverviewLayout(role: "owner" | "manager"): WidgetInstance[] {
  return [
    { key: "branch.financial", x: 0, y: 40 },
    { key: "counter.status", x: 0, y: 60 },
    { key: "branch.sales-trend", x: 8, y: 0 },
    { key: `${role}.inventory-health`, x: 8, y: 14 },
    ...(role === "owner" ? [{ key: "owner.supplier-payments-due", x: 8, y: 30 }] : []),
    { key: "branch.deliveries", x: 8, y: 44 },
  ];
}

export const DEFAULT_LAYOUTS: Record<DashboardRole, WidgetInstance[]> = {
  owner: branchOverviewLayout("owner"),
  manager: branchOverviewLayout("manager"),
  pharmacist: defaultLayoutForRole("pharmacist"),
  cashier: defaultLayoutForRole("cashier"),
  inventory_clerk: defaultLayoutForRole("inventory_clerk"),
};
