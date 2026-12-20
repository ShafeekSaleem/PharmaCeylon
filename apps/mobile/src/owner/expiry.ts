import type { OwnerExpiryBranch, OwnerExpiryFigure } from "@pharmaceylon/shared";
import { t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { ownerWords } from "./owner.words";
import { ownerPlansWords } from "./ownerPlans.words";

/** Phone plan Phase 3 item 5: how "Expiry money at risk" reads. */

export function bucketLabel(withinDays: 30 | 60 | 90): string {
  return t(
    withinDays === 30
      ? ownerPlansWords.expiryWithin30
      : withinDays === 60
        ? ownerPlansWords.expiry31to60
        : ownerPlansWords.expiry61to90,
  );
}

/** "2 batches · 40 units · LKR 4,000.00 (cost LKR 2,500.00)" or "Nothing". */
export function figureLine(figure: OwnerExpiryFigure): string {
  if (figure.batches === 0) return t(ownerPlansWords.expiryNothing);
  const cost =
    figure.cost !== null ? ` ${t(ownerPlansWords.expiryCost, { amount: formatMoney(figure.cost) })}` : "";
  const batches = t(ownerPlansWords.expiryBatches, { count: figure.batches });
  const units = t(ownerWords.unitsCount, { count: figure.units });
  return `${batches} · ${units} · ${formatMoney(figure.retail)}${cost}`;
}

/** The value expiring within 90 days at a branch, at selling price. */
export function branchAtRisk(branch: OwnerExpiryBranch): number {
  return branch.buckets.reduce((sum, bucket) => sum + bucket.retail, 0);
}
