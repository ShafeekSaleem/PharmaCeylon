import type { RecordCustomerPaymentResult } from "@pharmaceylon/shared";
import { formatMoney } from "@/lib/money";

/** What a payment did, in one line for the page's notice. */
export function paymentNotice(result: RecordCustomerPaymentResult): string {
  return result.replayed
    ? `That payment was already recorded as ${result.payment.paymentNo}.`
    : `Recorded ${formatMoney(result.payment.amount)} as ${result.payment.paymentNo}. They now owe ${formatMoney(result.owes)}.`;
}
