import type {
  OnlineCommandReceipt,
  SignedPhysicalOperation,
} from "@pharmaceylon/shared";
import type { ReturnOutcome } from "../../shared/ipc-contract";
import type { ShiftService } from "./shift-service";

export const PAYOUT_EXECUTE =
  "POST /api/v1/purchasing/cash-payouts/:id/execute" as const satisfies SignedPhysicalOperation;
export const REFUND_EXECUTE =
  "POST /api/v1/sales/refund-requests/:id/execute" as const satisfies SignedPhysicalOperation;

export const CUSTOMER_PAYMENT =
  "POST /api/v1/customers/:id/payments" as const satisfies SignedPhysicalOperation;
export const CUSTOMER_PAYMENT_REVERSE =
  "POST /api/v1/customers/:id/payments/:paymentId/void" as const satisfies SignedPhysicalOperation;

export const SALE_VOID =
  "POST /api/v1/sales/:id/void" as const satisfies SignedPhysicalOperation;

type RefundedTo = ReadonlyArray<
  Readonly<{ method: string; amountMinor: number }>
>;

/** Direct counter execute: never book drawer cash when another counter already paid. */
export function recordAfterDirectPayoutExecute(
  shifts: ShiftService,
  cashPayoutId: string,
  amountMinor: number,
  executorId: string,
  alreadyApplied: boolean,
): void {
  if (alreadyApplied) return;
  shifts.recordSupplierPayout(cashPayoutId, amountMinor, executorId);
}

export function recordAfterDirectRefundExecute(
  shifts: ShiftService,
  refundRequestId: string,
  refundedTo: RefundedTo,
  executorId: string,
  alreadyApplied: boolean,
): void {
  if (alreadyApplied) return;
  shifts.recordRefund(refundRequestId, refundedTo, executorId);
}

/** A sale voided at this counter: the cash it took leaves the drawer once. */
export function recordAfterDirectSaleVoid(
  shifts: ShiftService,
  saleId: string,
  paidBack: RefundedTo,
  executorId: string,
  alreadyApplied: boolean,
): void {
  if (alreadyApplied) return;
  shifts.recordSaleVoid(saleId, paidBack, executorId);
}

/** A customer's cash payment taken at this counter: into the drawer once, never on a replay. */
export function recordAfterDirectCustomerPayment(
  shifts: ShiftService,
  customerPaymentId: string,
  amountMinor: number,
  executorId: string,
  alreadyApplied: boolean,
): void {
  if (alreadyApplied) return;
  shifts.recordCustomerPayment(customerPaymentId, amountMinor, executorId);
}

/** A customer's cash payment handed back at this counter: out of the drawer once. */
export function recordAfterDirectCustomerPaymentReversal(
  shifts: ShiftService,
  customerPaymentId: string,
  amountMinor: number,
  executorId: string,
  alreadyApplied: boolean,
): void {
  if (alreadyApplied) return;
  shifts.recordCustomerPaymentReversal(customerPaymentId, amountMinor, executorId);
}

/**
 * A Returns outcome — from submitting a return, or from a manager's co-sign that let it execute.
 * Only a refund that executed here moves the drawer; one still waiting for approval moves nothing.
 */
export function recordAfterReturnOutcome(
  shifts: ShiftService,
  outcome: ReturnOutcome,
  executorId: string,
): void {
  if (outcome.status !== "refunded") return;
  recordAfterDirectRefundExecute(
    shifts,
    outcome.refund.refundRequestId,
    outcome.refund.refundedTo,
    executorId,
    outcome.refund.alreadyApplied,
  );
}

/**
 * Lost-response retry on this counter: book drawer cash once from the command receipt this
 * device signed. Everything it needs is in the receipt, so it works with no further network
 * call. A receipt whose effect is "already_applied" means another command paid — this drawer
 * did not, so nothing is booked. Safe to call on every replay: posting ids are unique per
 * payout / refund request / customer payment / voided sale.
 */
export function recordAfterCommandRetry(
  shifts: ShiftService,
  receipt: OnlineCommandReceipt,
  executorId: string,
): void {
  if (receipt.operation === PAYOUT_EXECUTE) {
    const { result } = receipt as OnlineCommandReceipt<typeof PAYOUT_EXECUTE>;
    if (result.effect === "already_applied") return;
    shifts.recordSupplierPayout(
      result.cashPayoutId,
      result.amountMinor,
      executorId,
    );
    return;
  }
  if (receipt.operation === CUSTOMER_PAYMENT) {
    const { result } = receipt as OnlineCommandReceipt<typeof CUSTOMER_PAYMENT>;
    if (result.effect === "already_applied") return;
    shifts.recordCustomerPayment(result.customerPaymentId, result.amountMinor, executorId);
    return;
  }
  if (receipt.operation === CUSTOMER_PAYMENT_REVERSE) {
    const { result } = receipt as OnlineCommandReceipt<typeof CUSTOMER_PAYMENT_REVERSE>;
    if (result.effect === "already_applied") return;
    shifts.recordCustomerPaymentReversal(result.customerPaymentId, result.amountMinor, executorId);
    return;
  }
  if (receipt.operation === SALE_VOID) {
    const { result } = receipt as OnlineCommandReceipt<typeof SALE_VOID>;
    recordAfterDirectSaleVoid(shifts, result.saleId, result.paidBack, executorId, result.effect === "already_applied");
    return;
  }
  if (receipt.operation === REFUND_EXECUTE) {
    const { result } = receipt as OnlineCommandReceipt<typeof REFUND_EXECUTE>;
    if (result.effect === "already_applied") return;
    shifts.recordRefund(result.refundRequestId, result.refundedTo, executorId);
  }
}
