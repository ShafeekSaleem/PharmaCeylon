import type { DashboardRole } from "./dashboard-role";
import type { CardOrder } from "./dashboard-preferences";
import type { WidgetInstance } from "../widgets/types";

/**
 * All branches (Dec 21): the same canvas as Current branch, so both views are customised the
 * same way (drag, add from the gallery, hide). Today's priorities stays pinned at the top left.
 * The default keeps the four cards the view showed before: Branch performance under the
 * priorities, the sales trend and Money today (Expiring soon for managers) on the right.
 */
export function defaultBranchesLayout(role: DashboardRole): WidgetInstance[] {
  return [
    { key: "branches.performance", x: 0, y: 40 },
    { key: "branch.sales-trend", x: 8, y: 0 },
    { key: role === "owner" ? "branch.financial" : "branches.expiring", x: 8, y: 14 },
  ];
}

/** The card keys the column layout used before Dec 21, and the widget each one became. */
function canvasKey(card: string, role: DashboardRole): string | null {
  switch (card) {
    case "performance":
      return "branches.performance";
    case "counters":
      return "branches.counters";
    case "sales-trend":
      return "branch.sales-trend";
    case "money":
      return role === "owner" ? "branch.financial" : "branches.expiring";
    case "deliveries":
      return "branch.deliveries";
    default:
      return null;
  }
}

/** Someone who arranged the old columns keeps their cards and order on the canvas. */
export function layoutFromCards(order: CardOrder, role: DashboardRole): WidgetInstance[] {
  const place = (cards: string[], x: number, first: number, step: number) =>
    cards.flatMap((card, index) => {
      const key = canvasKey(card, role);
      return key ? [{ key, x, y: first + index * step }] : [];
    });
  return [...place(order.wide, 0, 40, 24), ...place(order.narrow, 8, 0, 16)];
}
