import type { SupplierListItem } from "./types";
import { displayTypeLabel, formatDate } from "./utils";

/**
 * Suppliers' list (#205 Phase 4): one row of status chips instead of stat tiles, and per row
 * what the pharmacy owes and the one thing to do next.
 */
export type SupplierChip = "all" | "active" | "on_hold" | "inactive" | "overdue";

export const SUPPLIER_CHIPS: ReadonlyArray<{ value: SupplierChip; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "inactive", label: "Inactive" },
  { value: "overdue", label: "Overdue bills" },
];

export function matchesChip(row: SupplierListItem, chip: SupplierChip): boolean {
  if (chip === "all") return true;
  if (chip === "overdue") return row.overdueAmount > 0;
  return row.status === chip;
}

export function chipCounts(rows: ReadonlyArray<SupplierListItem>): Record<SupplierChip, number> {
  const counts: Record<SupplierChip, number> = { all: 0, active: 0, on_hold: 0, inactive: 0, overdue: 0 };
  for (const row of rows) {
    for (const { value } of SUPPLIER_CHIPS) if (matchesChip(row, value)) counts[value] += 1;
  }
  return counts;
}

/** Old `?status=` / `?overdue=1` links onto a chip. */
export function chipFromParams(params: URLSearchParams): SupplierChip | null {
  if (params.get("overdue") === "1") return "overdue";
  const status = params.get("status");
  return SUPPLIER_CHIPS.some((c) => c.value === status) ? (status as SupplierChip) : null;
}

/** "SUP-003 · Wholesaler" under the name. */
export function supplierSubLine(row: Pick<SupplierListItem, "code" | "type">): string {
  return `${row.code} · ${displayTypeLabel(row.type)}`;
}

/** Under what we owe: the API's due label ("Overdue 11 days", "Due 25 Dec"), or "Nothing owed". */
export function owedNote(row: Pick<SupplierListItem, "outstanding" | "dueLabel" | "overdueAmount">): {
  text: string;
  late: boolean;
} {
  if (row.outstanding <= 0) return { text: "Nothing owed", late: false };
  return { text: row.dueLabel ?? "Open", late: row.overdueAmount > 0 };
}

/** The last order's date and how many orders this month. */
export function lastOrderLines(row: Pick<SupplierListItem, "lastOrderAt" | "ordersThisMonth">): {
  date: string;
  month: string | null;
} {
  if (!row.lastOrderAt) return { date: "No orders yet", month: null };
  const n = row.ordersThisMonth ?? 0;
  return { date: formatDate(row.lastOrderAt), month: n > 0 ? `${n} order${n === 1 ? "" : "s"} this month` : null };
}

export type SupplierNextStep =
  | { kind: "pay"; label: string }
  | { kind: "order"; label: string; href: string }
  | { kind: "view"; label: string };

/**
 * Pay a supplier whose bills are overdue (for someone who may pay), otherwise order from an
 * active supplier (for someone who may order), otherwise view it.
 */
export function supplierNextStep(
  row: Pick<SupplierListItem, "id" | "status" | "overdueAmount">,
  opts: { canPay: boolean; canOrder: boolean },
): SupplierNextStep {
  if (row.overdueAmount > 0 && opts.canPay) return { kind: "pay", label: "Record payment" };
  if (row.status === "active" && opts.canOrder) {
    return { kind: "order", label: "New order", href: `/purchasing?action=create-po&supplierId=${row.id}` };
  }
  return { kind: "view", label: "View" };
}

/** "3 suppliers have overdue bills · Astron Limited is on hold". */
export function supplierAlertLine(rows: ReadonlyArray<SupplierListItem>): string | null {
  const overdue = rows.filter((r) => r.overdueAmount > 0).length;
  const onHold = rows.filter((r) => r.status === "on_hold");
  const parts: string[] = [];
  if (overdue > 0) parts.push(`${overdue} supplier${overdue === 1 ? " has" : "s have"} overdue bills`);
  if (onHold.length === 1) parts.push(`${onHold[0].name} is on hold`);
  if (onHold.length > 1) parts.push(`${onHold.length} suppliers are on hold`);
  return parts.length > 0 ? parts.join(" · ") : null;
}
