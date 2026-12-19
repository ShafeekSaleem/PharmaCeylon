import type { OwnerPayableInvoice, OwnerPayables, OwnerPayableSupplier } from "@pharmaceylon/shared";
import { formatMoney, plural } from "../ui/format";

/** Phone plan Phase 3 item 2: how "Payments due" reads. Kept apart from the screen for tests. */

/** The web page where invoices are recorded and paid. */
export const PAYABLES_WEB_PATH = "/purchasing/invoices";

function dayMonth(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** "Nothing owed" or "LKR 12,000.00 overdue · LKR 3,000.00 this week". */
export function supplierLine(supplier: OwnerPayableSupplier): string {
  const parts: string[] = [];
  if (supplier.overdue > 0) parts.push(`${formatMoney(supplier.overdue)} overdue`);
  if (supplier.dueThisWeek > 0) parts.push(`${formatMoney(supplier.dueThisWeek)} this week`);
  if (supplier.later > 0) parts.push(`${formatMoney(supplier.later)} later`);
  return parts.length ? parts.join(" · ") : "Nothing owed";
}

/** "INV-204 · due 12 Dec · 7 days late" or "Delivery waiting for an invoice · due 21 Dec". */
export function invoiceLine(invoice: OwnerPayableInvoice): string {
  const name = invoice.awaitingInvoice ? "Delivery waiting for its invoice" : invoice.invoiceNumber;
  const when =
    invoice.overdueDays > 0
      ? `due ${dayMonth(invoice.dueDate)} · ${plural(invoice.overdueDays, "day")} late`
      : `due ${dayMonth(invoice.dueDate)}`;
  return [name, invoice.branchName, when].filter(Boolean).join(" · ");
}

/** The figures at the top: overdue, due by the end of the week, and later. */
export function totalsFigures(payables: OwnerPayables): { label: string; value: string }[] {
  return [
    { label: "Overdue", value: formatMoney(payables.totals.overdue) },
    { label: `Due by ${dayMonth(payables.weekEndKey)}`, value: formatMoney(payables.totals.dueThisWeek) },
    { label: "Later", value: formatMoney(payables.totals.later) },
  ];
}

/** "Credits from supplier returns: LKR 300.00 not used yet", or null. */
export function creditsLine(payables: OwnerPayables): string | null {
  return payables.totals.openCredits > 0
    ? `Credits from supplier returns: ${formatMoney(payables.totals.openCredits)} not used yet`
    : null;
}
