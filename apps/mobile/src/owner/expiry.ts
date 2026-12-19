import type { OwnerExpiryBranch, OwnerExpiryFigure } from "@pharmaceylon/shared";
import { formatMoney, plural } from "../ui/format";

/** Phone plan Phase 3 item 5: how "Expiry money at risk" reads. */

export function bucketLabel(withinDays: 30 | 60 | 90): string {
  return withinDays === 30 ? "Within 30 days" : withinDays === 60 ? "31 to 60 days" : "61 to 90 days";
}

/** "2 batches · 40 units · LKR 4,000.00 (cost LKR 2,500.00)" or "Nothing". */
export function figureLine(figure: OwnerExpiryFigure): string {
  if (figure.batches === 0) return "Nothing";
  const cost = figure.cost !== null ? ` (cost ${formatMoney(figure.cost)})` : "";
  return `${plural(figure.batches, "batch", "batches")} · ${plural(figure.units, "unit")} · ${formatMoney(figure.retail)}${cost}`;
}

/** The value expiring within 90 days at a branch, at selling price. */
export function branchAtRisk(branch: OwnerExpiryBranch): number {
  return branch.buckets.reduce((sum, bucket) => sum + bucket.retail, 0);
}
