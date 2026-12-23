import type { CompletedSale, CounterSaleRow, SaleActivity } from "../../shared/ipc-contract";
import { METHOD_LABELS } from "./returns-model";
import { minor } from "./sell-model";

/** The pill each status gets, in ui.module.css's tones. */
export type StatusTone = "ok" | "warn" | "bad" | "info" | "neutral";

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  paid: { label: "Paid", tone: "ok" },
  posted: { label: "Paid", tone: "ok" },
  refund_waiting: { label: "Refund waiting", tone: "warn" },
  payment_issue: { label: "Card not paid", tone: "bad" },
  not_sent: { label: "Not yet sent", tone: "warn" },
  part_refunded: { label: "Part refunded", tone: "info" },
  partially_refunded: { label: "Part refunded", tone: "info" },
  refunded: { label: "Refunded", tone: "neutral" },
  voided: { label: "Voided", tone: "neutral" },
};

/** SH1 #530: one word per sale, the same words the web's Sales history uses. */
export function saleStatus(status: string): { label: string; tone: StatusTone } {
  return STATUS[status] ?? { label: status.replace(/_/g, " "), tone: "neutral" };
}

/** "Cash + Card". */
export function paymentWords(methods: string[]): string {
  return methods.length ? methods.map((m) => METHOD_LABELS[m] ?? m).join(" + ") : "—";
}

/** The row's second line: what was sold and how it was paid. */
export function saleRowLine(row: CounterSaleRow): string {
  return [row.summary || `${row.itemCount} item${row.itemCount === 1 ? "" : "s"}`, paymentWords(row.paymentMethods)].join(
    " · ",
  );
}

/** How voiding a sale gives its money back: cash (less the change given) from the drawer, and card
 * or wallet amounts that are reversed on their own machine first. */
export function voidEffects(sale: Pick<CompletedSale, "payments" | "changeDue">): {
  cashMinor: number;
  elsewhere: { method: string; amountMinor: number }[];
} {
  const of = (method: string) =>
    sale.payments.filter((p) => p.method === method).reduce((sum, p) => sum + minor(p.amount), 0);
  return {
    cashMinor: Math.max(0, of("cash") - minor(sale.changeDue)),
    elsewhere: ["card", "mobile_wallet"]
      .map((method) => ({ method, amountMinor: of(method) }))
      .filter((part) => part.amountMinor > 0),
  };
}

const TITLES: Record<string, string> = {
  "sale.posted": "Sold",
  "sale.offline_committed": "Sent from this counter while offline",
  "sale.checkout_resolved": "Payment sorted out",
  "sale.discount_approved": "Discount approved",
  "sale.member_discount": "Member discount given",
  "sale.pharmacist_approved": "Pharmacist approved",
  "sale.pharmacist_pin_failed": "Pharmacist PIN refused",
  "sale.refund_prepared": "Refund asked for",
  "sale.refund_approved": "Refund approved",
  "sale.refund_cancelled": "Refund declined",
  "sale.refunded": "Refund paid out",
  "sale.voided": "Sale voided",
  "sale.receipt_reprinted": "Receipt printed again",
  "return.completed": "Goods came back",
  "sale.note": "Note",
};

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** "Receipt printed again (2nd copy)", "Refund paid out", … */
export function activityTitle(entry: SaleActivity): string {
  const title = TITLES[entry.kind] ?? entry.kind.split(".").pop()!.replace(/_/g, " ");
  if (entry.kind === "sale.receipt_reprinted") {
    const count = Number(entry.details.count);
    if (Number.isFinite(count) && count > 0) return `${title} (${ordinal(count + 1)} copy)`;
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/** Who did it, where and who approved it: "Dinesh W. at Counter 2 · approved by Sanduni F.". */
export function activityWho(entry: SaleActivity): string | null {
  const where = typeof entry.details.counterLabel === "string" ? entry.details.counterLabel : null;
  const reason = typeof entry.details.reason === "string" && entry.details.reason ? `“${entry.details.reason}”` : null;
  const who = [entry.actorName, where ? `at ${where}` : null].filter(Boolean).join(" ");
  const approver = typeof entry.details.approverName === "string" && entry.details.approverName ? `approved by ${entry.details.approverName}` : null;
  return [who || null, approver, reason].filter(Boolean).join(" · ") || null;
}
