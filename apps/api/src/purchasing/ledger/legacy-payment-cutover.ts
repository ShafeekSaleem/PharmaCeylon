import type { Prisma, SupplierPaymentMethod } from "@prisma/client";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../../tenant/pos-rollout";
import { denied } from "../../terminals/terminal-wire";

/**
 * The legacy supplier-payment routes at a branch live on PharmaCeylon POS (#294).
 *
 * `POST /purchasing/payments` and the supplier page's `POST /suppliers/invoices/:id/payments`
 * record a payment with no evidence and no counter. At a live branch, outside an owner's
 * fallback, neither may record one:
 *
 * - **cash and other** are paid from the counter drawer: prepared and approved under
 *   Purchasing → Cash payouts, then executed as the signed cash-payout command. Refused with
 *   `TERMINAL_REQUIRED`.
 * - **bank transfer, cheque and card** need the payment's document, through
 *   `POST /purchasing/payments/evidenced`. Refused with `PAYMENT_EVIDENCE_REQUIRED`.
 *
 * Before go-live and during a fallback the legacy routes work as before. Read inside the
 * recording transaction. A payment with no branch (an invoice from before invoices carried one)
 * is refused while any of the tenant's branches is live, so old data can't route around the rule.
 * "Unknown" is a web-only state (the rollout couldn't be read); the API always reads it.
 */
export async function assertLegacyPaymentAllowed(
  db: Pick<Prisma.TransactionClient, "branch">,
  tenantId: string,
  branchId: string | null | undefined,
  method: SupplierPaymentMethod | `${SupplierPaymentMethod}`,
): Promise<void> {
  const branches = await db.branch.findMany({
    where: branchId ? { id: branchId, tenantId } : { tenantId },
    select: POS_ROLLOUT_SELECT,
  });
  if (!branches.some((branch) => resolvePosRollout(branch).state === "live")) return;
  denied(method === "cash" || method === "other" ? "TERMINAL_REQUIRED" : "PAYMENT_EVIDENCE_REQUIRED");
}
