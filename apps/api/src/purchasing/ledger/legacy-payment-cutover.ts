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
 * recording transaction, so a branch going live mid-request can't let one through.
 * A payment with no branch (a tenant-level invoice) has no counter to send it to.
 */
export async function assertLegacyPaymentAllowed(
  db: Pick<Prisma.TransactionClient, "branch">,
  tenantId: string,
  branchId: string | null | undefined,
  method: SupplierPaymentMethod | `${SupplierPaymentMethod}`,
): Promise<void> {
  if (!branchId) return;
  const branch = await db.branch.findFirst({
    where: { id: branchId, tenantId },
    select: POS_ROLLOUT_SELECT,
  });
  if (!branch || resolvePosRollout(branch).state !== "live") return;
  denied(method === "cash" || method === "other" ? "TERMINAL_REQUIRED" : "PAYMENT_EVIDENCE_REQUIRED");
}
