import type { OwnerPayableInvoice, OwnerPayables, OwnerPayableSupplier } from "@pharmaceylon/shared";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { ownerWords } from "./owner.words";

/** Phone plan Phase 3 item 2: how "Payments due" reads. Kept apart from the screen for tests. */

/** The web page where invoices are recorded and paid. */
export const PAYABLES_WEB_PATH = "/purchasing/invoices";

function dayMonth(dateKey: string): string {
  return localDateWords(
    new Date(`${dateKey}T00:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
  );
}

/** "Nothing owed" or "LKR 12,000.00 overdue · LKR 3,000.00 this week". */
export function supplierLine(supplier: OwnerPayableSupplier): string {
  const parts: string[] = [];
  if (supplier.overdue > 0) {
    parts.push(t(ownerWords.paymentsOverdueAmount, { amount: formatMoney(supplier.overdue) }));
  }
  if (supplier.dueThisWeek > 0) {
    parts.push(t(ownerWords.paymentsThisWeekAmount, { amount: formatMoney(supplier.dueThisWeek) }));
  }
  if (supplier.later > 0) {
    parts.push(t(ownerWords.paymentsLaterAmount, { amount: formatMoney(supplier.later) }));
  }
  return parts.length ? parts.join(" · ") : t(ownerWords.paymentsNothingOwed);
}

/** "INV-204 · due 12 Dec · 7 days late" or "Delivery waiting for an invoice · due 21 Dec". */
export function invoiceLine(invoice: OwnerPayableInvoice): string {
  const name = invoice.awaitingInvoice
    ? t(ownerWords.paymentsAwaitingInvoice)
    : invoice.invoiceNumber;
  const due = t(ownerWords.paymentsDueOn, { date: dayMonth(invoice.dueDate) });
  const when =
    invoice.overdueDays > 0
      ? `${due} · ${t(ownerWords.paymentsDaysLate, { count: invoice.overdueDays })}`
      : due;
  return [name, invoice.branchName, when].filter(Boolean).join(" · ");
}

/** The figures at the top: overdue, due by the end of the week, and later. */
export function totalsFigures(payables: OwnerPayables): { label: string; value: string }[] {
  return [
    { label: t(ownerWords.paymentsOverdue), value: formatMoney(payables.totals.overdue) },
    {
      label: t(ownerWords.paymentsDueBy, { date: dayMonth(payables.weekEndKey) }),
      value: formatMoney(payables.totals.dueThisWeek),
    },
    { label: t(ownerWords.paymentsLater), value: formatMoney(payables.totals.later) },
  ];
}

/** "Credits from supplier returns: LKR 300.00 not used yet", or null. */
export function creditsLine(payables: OwnerPayables): string | null {
  return payables.totals.openCredits > 0
    ? t(ownerWords.paymentsCredits, { amount: formatMoney(payables.totals.openCredits) })
    : null;
}
