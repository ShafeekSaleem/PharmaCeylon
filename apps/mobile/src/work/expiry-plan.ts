import type { ExpiryPlanBatch } from "@pharmaceylon/shared";
import { t } from "../i18n/words";
import { workWords as words } from "./work.words";

/**
 * Phone Work phase 3b: the words and links on the expiry plan screen ("Review" on "Plan N batches
 * expiring by…").
 */

/** "30 of 40 may not sell in time", or "All 12 may not sell in time". */
export function expiringText(batch: Pick<ExpiryPlanBatch, "available" | "excess">): string {
  return batch.excess >= batch.available
    ? t(words.expiringAll, { count: batch.available })
    : t(words.expiringSome, { excess: batch.excess, count: batch.available });
}

/**
 * "Send to Kandy": Send stock from this branch to the busier one, with the batch's product and
 * the units that may not sell here. The screen offers it only when a busier branch exists.
 */
export function sendExpiringRoute(
  batch: Pick<ExpiryPlanBatch, "productId" | "productName" | "excess" | "busierBranch">,
  branchId: string,
): { pathname: "/new-work"; params: Record<string, string> } {
  return {
    pathname: "/new-work",
    params: {
      kind: "send",
      branch: branchId,
      to: batch.busierBranch?.id ?? "",
      toName: batch.busierBranch?.name ?? "",
      product: batch.productId,
      name: batch.productName,
      qty: String(Math.max(1, batch.excess)),
    },
  };
}
