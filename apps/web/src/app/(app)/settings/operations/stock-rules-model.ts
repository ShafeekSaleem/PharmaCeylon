import type { TenantSettings } from "../lib/tenant-settings";

/** The stock rules a person can change today, with the words the Save bar uses for them. */
export const STOCK_RULE_FIELDS = [
  { key: "expiryWarningDays", label: "expiry warning" },
  { key: "lowStockThresholdUnits", label: "low stock" },
  { key: "goodsReceiptOverTolerancePercent", label: "extra units" },
  { key: "purchasePriceVarianceTolerancePercent", label: "higher price" },
] as const satisfies readonly { key: keyof TenantSettings; label: string }[];

export type StockRuleKey = (typeof STOCK_RULE_FIELDS)[number]["key"];

export function stockRuleChanges(saved: TenantSettings, draft: TenantSettings): string[] {
  return STOCK_RULE_FIELDS.filter((f) => saved[f.key] !== draft[f.key]).map((f) => f.label);
}
