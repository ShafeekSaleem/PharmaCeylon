import type { ReactNode } from "react";
import {
  IconActivity,
  IconBarChart,
  IconBox,
  IconTruck,
  IconUsers,
} from "@/components/icons";

export type CategoryKey =
  | "sales"
  | "profitability"
  | "inventory"
  | "purchasing"
  | "loyalty";

/** The reports this page actually renders against real data. Every other key below is a scoped-out placeholder — visible so the nav shape doesn't need a redesign when they're built, but not routed to real logic anywhere. */
export type RealReportKey =
  | "sales-summary"
  | "product-sales"
  | "category-sales"
  | "branch-sales"
  | "cashier-performance"
  | "payment-methods"
  | "returns-discounts"
  | "shift-cash"
  | "card-attempts"
  | "refund-authorizations"
  | "offline-activity"
  | "stock-discrepancies"
  | "gross-profit"
  | "margin-by-product"
  | "margin-by-category"
  | "branch-profitability"
  | "expiry-batch-risk"
  | "inventory-summary"
  | "stock-health"
  | "stock-movement"
  | "transfers-report"
  | "stocktakes-report"
  | "purchase-summary"
  | "supplier-spend"
  | "supplier-performance"
  | "loyalty"
  | "receivables-ageing";
export type ReportKey = RealReportKey | (string & {});

/** Deep-links to a report key that has since been renamed/merged resolve to its replacement
 *  instead of falling through to a blank/coming-soon state — bookmarks and any saved links keep
 *  working. Dead Stock and Stock Ageing both merged into the single Stock Health report. */
export const REPORT_KEY_ALIASES: Record<string, ReportKey> = {
  "stock-value": "inventory-summary",
  "dead-stock": "stock-health",
  "stock-ageing": "stock-health",
  "near-expiry": "expiry-batch-risk",
};

export function resolveReportKeyAlias(key: ReportKey): ReportKey {
  return REPORT_KEY_ALIASES[key] ?? key;
}

export type PeriodOption = { value: number; label: string };

const DAYS_PERIOD_OPTIONS: PeriodOption[] = [
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 90 days" },
];

const SALES_SUMMARY_PERIOD_OPTIONS = [
  DAYS_PERIOD_OPTIONS[0],
  { value: 14, label: "Last 14 days" },
  ...DAYS_PERIOD_OPTIONS.slice(1),
];

export type ReportDef = {
  key: ReportKey;
  label: string;
  comingSoon?: boolean;
  periodLabel?: string;
  periodOptions?: PeriodOption[];
  defaultPeriod?: number;
  /** Only shown once the tenant has at least this many branches — e.g. Branch Profitability is
   *  meaningless (and would just be an empty comparison) for a single-branch tenant. Omitted =
   *  always visible. */
  minBranches?: number;
};

export type CategoryDef = {
  key: CategoryKey;
  label: string;
  icon: ReactNode;
  comingSoon?: boolean;
  reports: ReportDef[];
};

export const CATEGORIES: CategoryDef[] = [
  {
    key: "sales",
    label: "Sales",
    icon: <IconActivity size={16} />,
    reports: [
      { key: "sales-summary", label: "Sales summary", periodLabel: "Range", periodOptions: SALES_SUMMARY_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "product-sales", label: "By product", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "category-sales", label: "By category", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "branch-sales", label: "By branch", periodLabel: "Period", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30, minBranches: 2 },
      { key: "cashier-performance", label: "By cashier", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "payment-methods", label: "Payment methods", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "returns-discounts", label: "Returns and refunds", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "shift-cash", label: "Shifts and cash", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 7 },
      { key: "card-attempts", label: "Card machine attempts", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "refund-authorizations", label: "Refund approvals", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "offline-activity", label: "Offline selling", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
    ],
  },
  {
    key: "profitability",
    label: "Profit",
    icon: <IconBarChart size={16} />,
    reports: [
      { key: "gross-profit", label: "Profit summary", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "margin-by-product", label: "Margin by product", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "margin-by-category", label: "Margin by category", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "branch-profitability", label: "Profit by branch", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30, minBranches: 2 },
    ],
  },
  {
    key: "inventory",
    label: "Stock",
    icon: <IconBox size={16} />,
    reports: [
      { key: "inventory-summary", label: "Stock value" },
      { key: "stock-health", label: "Stock health" },
      {
        key: "expiry-batch-risk",
        label: "Expiring stock",
        periodLabel: "Window",
        periodOptions: [
          { value: 30, label: "Within 30 days" },
          { value: 60, label: "Within 60 days" },
          { value: 90, label: "Within 90 days" },
        ],
        defaultPeriod: 90,
      },
      { key: "stock-movement", label: "Movement and turnover", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "transfers-report", label: "Transfers", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "stocktakes-report", label: "Stocktakes", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "stock-discrepancies", label: "Offline stock cases", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
    ],
  },
  {
    key: "purchasing",
    label: "Buying",
    icon: <IconTruck size={16} />,
    reports: [
      { key: "purchase-summary", label: "Purchases summary", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "supplier-spend", label: "Spend by supplier", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "supplier-performance", label: "Supplier performance", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
    ],
  },
  {
    // C1 #397 phase 6: the rewards programme, and what customers owe on credit, across all branches.
    // The key stays "loyalty" so saved links keep working.
    key: "loyalty",
    label: "Customers",
    icon: <IconUsers size={16} />,
    reports: [
      { key: "loyalty", label: "Rewards programme", periodLabel: "Range", periodOptions: DAYS_PERIOD_OPTIONS, defaultPeriod: 30 },
      { key: "receivables-ageing", label: "Owed on credit" },
    ],
  },
];

export function categoryDef(key: CategoryKey): CategoryDef {
  return CATEGORIES.find((c) => c.key === key) ?? CATEGORIES[0]!;
}

export function defaultReportFor(key: CategoryKey): ReportKey | undefined {
  return categoryDef(key).reports[0]?.key;
}

export function reportDef(category: CategoryKey, report: ReportKey): ReportDef | undefined {
  return categoryDef(category).reports.find((r) => r.key === report);
}
