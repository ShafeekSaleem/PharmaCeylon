import type { WorkFilter } from "@pharmaceylon/shared";

export type PriorityFilterKey =
  | "all"
  | "approvals"
  | "overdue"
  | "counter"
  | "overdue_deliveries"
  | "low_stock"
  | "near_expiry"
  | "controlled"
  | "out_of_stock";

export type PriorityChipDef = {
  key: PriorityFilterKey;
  label: string;
  workFilter?: WorkFilter;
};

export const WORK_PRIORITY_CHIPS: PriorityChipDef[] = [
  {
    key: "all",
    label: "All",
    workFilter: "all",
  },
  {
    key: "approvals",
    label: "Needs my decision",
    workFilter: "approvals",
  },
  {
    // Dec 21: an insight's "Open overdue tasks" opens the to-do list on these alone.
    key: "overdue",
    label: "Overdue",
    workFilter: "overdue",
  },
  {
    key: "counter",
    label: "At the counter",
    workFilter: "counter",
  },
  {
    key: "overdue_deliveries",
    label: "Overdue deliveries",
  },
];

export const STOCK_PRIORITY_CHIPS: PriorityChipDef[] = [
  {
    key: "low_stock",
    label: "Low stock",
  },
  {
    key: "near_expiry",
    label: "Near expiry",
  },
  {
    key: "controlled",
    label: "Controlled",
  },
  {
    key: "out_of_stock",
    label: "Out of stock",
  },
];


export function isStockFilter(key: PriorityFilterKey): boolean {
  return (
    key === "low_stock" ||
    key === "near_expiry" ||
    key === "controlled" ||
    key === "out_of_stock"
  );
}
const PRIORITY_FILTER_KEYS: readonly PriorityFilterKey[] = [
  ...WORK_PRIORITY_CHIPS.map(({ key }) => key),
  ...STOCK_PRIORITY_CHIPS.map(({ key }) => key),
];

/** A `?filter=` from a dashboard link, when it names one of the to-do list's filters. */
export function priorityFilterFromLink(value: string | null): PriorityFilterKey | undefined {
  return PRIORITY_FILTER_KEYS.find((key) => key === value);
}
