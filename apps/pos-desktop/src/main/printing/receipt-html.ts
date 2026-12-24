import { DISPLAY_LOCALE, formatDisplayDateTime, type CounterWorkReturnDetail } from "@pharmaceylon/shared";
import type { CustomerPaymentTaken } from "../../shared/ipc-contract";
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** Where a receipt was printed, and the pharmacy's accent for its header (UI1 #205). */
export type ReceiptPlace = { branchName: string; counterLabel: string; accent?: string | null };

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The header: branch name in the pharmacy's accent over a rule in the same colour. Every accent an
 * owner can save reaches 4.5:1 on white, so on a one-colour thermal printer it still prints as solid
 * dark text. Anything that is not a plain hex colour is left out rather than put in the style.
 */
function receiptHeader(place: ReceiptPlace, { counter = true }: { counter?: boolean } = {}): string {
  const accent = place.accent && HEX.test(place.accent) ? place.accent.toLowerCase() : null;
  const style = accent ? ` style="color: ${accent}; border-bottom: 2px solid ${accent};"` : "";
  return `<header class="brand"${style}>
<h1>${escapeHtml(place.branchName)}</h1>
</header>${counter ? `
<p>${escapeHtml(place.counterLabel)}</p>` : ""}`;
}

const RECEIPT_STYLE = `
  body { font: 12px/1.4 Consolas, monospace; margin: 0; padding: 4mm; color: #000; }
  h1 { font-size: 14px; text-align: center; margin: 0 0 2mm; }
  .brand { margin: 0 0 2mm; }
  .brand h1 { color: inherit; margin: 0 0 1mm; }
  p { text-align: center; margin: 0 0 2mm; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 0.5mm 0; vertical-align: top; }
  td:last-child { text-align: right; }
  hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
  .total td { font-weight: bold; }
  .grand td { font-size: 15px; font-weight: bold; }
  .reprint { font-weight: bold; border: 1px solid #000; padding: 1mm 0; }
  .rewards { border: 1px solid #000; padding: 1mm 2mm; margin: 2mm 0 0; }
  .rewards h2 { font-size: 12px; text-align: center; margin: 0 0 1mm; }
  .rewards p { margin: 1mm 0 0; }
  .rewards .sub { margin: 0; }`;

export type ReceiptSale = {
  invoiceNo: string;
  soldAt: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  amountPaid: string;
  changeDue: string;
  sellerName: string;
  /** Who approved a discount over the limit (P2b #103), printed beside the seller. */
  discountApproverName?: string | null;
  lines: {
    name: string;
    qty: number;
    unitPrice: string;
    discountAmount?: string;
    /** C1 #397: the member's tier discount within `discountAmount`, printed on its own row. */
    memberDiscountAmount?: string;
    lineTotal: string;
  }[];
  payments: { method: string; amount: string; reference: string | null }[];
  loyalty?: ReceiptLoyalty | null;
};

/**
 * C1 #397 phase 6: the rewards box. Online it shows the tier, points used and earned and the new
 * balance; offline only the member's masked mobile and that points come at sync, with no balance,
 * because the counter can't know it. The mobile is always masked ("077***4521").
 */
export type ReceiptLoyalty =
  | {
      kind: "online";
      /** Their tier when the receipt was read: the sale can have moved them up. */
      tierName: string | null;
      /** The tier whose discount the sale took. Not known from an older server. */
      discountTierName?: string | null;
      pointsUsed: number;
      pointsEarned: number;
      balance: number;
      mobile: string | null;
    }
  | { kind: "offline"; mobile: string };

type OnlineLoyalty = Omit<Extract<ReceiptLoyalty, { kind: "online" }>, "kind">;

/** A sale the server confirmed, as its receipt prints: its rewards box marked as an online one. */
export function onlineReceiptSale(
  sale: Omit<ReceiptSale, "loyalty"> & { loyalty?: OnlineLoyalty | null },
): ReceiptSale {
  return { ...sale, loyalty: sale.loyalty ? { kind: "online", ...sale.loyalty } : null };
}

/** Cents from a "12.34" amount, so discount rows subtract exactly. */
function cents(amount: string | undefined): number {
  return amount ? Math.round(Number(amount) * 100) : 0;
}

function points(n: number): string {
  return n.toLocaleString(DISPLAY_LOCALE);
}

function rewardsBox(
  loyalty: ReceiptLoyalty,
  savedCents: number,
  /** `readAgain`: a copy of a sale read back now, so its balance is today's. `undone`: voided or refunded since. */
  { readAgain, undone }: { readAgain: boolean; undone: boolean },
): string {
  const row = (label: string, value: string, cls = "") =>
    `<tr${cls ? ` class="${cls}"` : ""}><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;
  if (loyalty.kind === "offline")
    return `<div class="rewards">
<h2>Rewards</h2>
<table>
${row("Member", loyalty.mobile)}
</table>
<p>Points will be added at sync.</p>
</div>`;
  return `<div class="rewards">
<h2>${escapeHtml(loyalty.tierName ? `Rewards · ${loyalty.tierName}` : "Rewards")}</h2>
<table>
${!undone && loyalty.pointsUsed > 0 ? row("Points used", `-${points(loyalty.pointsUsed)}`) : ""}
${undone ? "" : row("Points earned", `+${points(loyalty.pointsEarned)}`)}
${row(readAgain ? "Balance now" : "Balance", points(loyalty.balance), "total")}
</table>
${!undone && savedCents > 0 ? `<p>You saved Rs ${(savedCents / 100).toFixed(2)} as a member</p>` : ""}
${loyalty.mobile ? `<p class="sub">${escapeHtml(loyalty.mobile)}</p>` : ""}
</div>`;
}

/** How a payment reads on the receipt. Points (C1 #397) are named, never printed as cash. */
function paymentLabel(p: { method: string; reference: string | null }, loyalty?: ReceiptLoyalty | null): string {
  if (p.method === "card") return `Card${p.reference ? ` (${p.reference})` : ""}`;
  if (p.method === "credit") return "On account";
  if (p.method === "loyalty_points")
    return loyalty?.kind === "online" && loyalty.pointsUsed > 0 ? `Points (${points(loyalty.pointsUsed)})` : "Points";
  return "Cash";
}

/** The copy's mark. A voided sale's copy can't pass for proof of payment. */
function reprintMark(status: string | undefined): string {
  if (status === "voided") return "REPRINT · SALE VOIDED · NOT PROOF OF PAYMENT";
  if (status === "refunded") return "REPRINT · SALE REFUNDED";
  if (status === "partially_refunded") return "REPRINT · PART REFUNDED";
  return "REPRINT";
}

/** A customer receipt for a completed sale, from the server's own totals. */
export function renderSaleReceiptHtml(
  sale: ReceiptSale,
  place: ReceiptPlace,
  /** A copy of a receipt already printed: marked, so it can't pass for a second sale. */
  options: {
    reprint?: boolean;
    /** When the copy was printed, beside its mark. */
    reprintedAt?: Date;
    /** What happened to the sale since: a copy of a voided or refunded sale must say so. */
    status?: "posted" | "voided" | "refunded" | "partially_refunded";
  } = {},
): string {
  const row = (label: string, value: string, cls = "") =>
    `<tr${cls ? ` class="${cls}"` : ""}><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;
  const tierName = sale.loyalty?.kind === "online" ? sale.loyalty.discountTierName : null;
  const memberLabel = tierName ? `${tierName} discount` : "Member discount";
  const memberCents = sale.lines.reduce((sum, l) => sum + Math.max(0, cents(l.memberDiscountAmount)), 0);
  const ownCents = cents(sale.discountTotal) - memberCents;
  const mark = options.reprintedAt
    ? `${reprintMark(options.status)} · ${formatDisplayDateTime(options.reprintedAt)}`
    : reprintMark(options.status);
  const lines = sale.lines
    // Each discount on its own row, under the amount it's taken from.
    .map((l) => {
      // C1 #397: the member discount on its own row, named, under any discount the cashier gave.
      const member = Math.max(0, cents(l.memberDiscountAmount));
      const own = Math.max(0, cents(l.discountAmount) - member);
      // Before discount and tax, as the subtotal counts it: the line total has tax in it.
      const gross = cents(l.unitPrice) * l.qty;
      const percent = gross > 0 ? Math.round((member / gross) * 1000) / 10 : 0;
      return [
        row(l.name, ""),
        row(`  ${l.qty} x ${l.unitPrice}`, (gross / 100).toFixed(2)),
        own > 0 ? row("  Discount", `-${(own / 100).toFixed(2)}`) : "",
        member > 0 ? row(`  ${memberLabel} ${percent}%`, `-${(member / 100).toFixed(2)}`) : "",
      ].join("");
    })
    .join("\n");
  const payments = sale.payments
    .map((p) => row(paymentLabel(p, sale.loyalty), p.amount))
    .join("\n");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>${RECEIPT_STYLE}</style>
</head>
<body>
${receiptHeader(place, { counter: false })}
${options.reprint ? `<p class="reprint">${escapeHtml(mark)}</p>` : ""}
<table>
${row(sale.invoiceNo, place.counterLabel)}
${row(formatDisplayDateTime(sale.soldAt), sale.sellerName)}
${sale.discountApproverName ? row("Discount approved by", sale.discountApproverName) : ""}
</table>
<hr>
<table>
${lines}
</table>
<hr>
<table>
${row("Subtotal", sale.subtotal)}
${ownCents > 0 ? row("Discount", `-${(ownCents / 100).toFixed(2)}`) : ""}
${memberCents > 0 ? row(memberLabel, `-${(memberCents / 100).toFixed(2)}`) : ""}
${row("Tax", sale.taxTotal)}
${row("TOTAL Rs", sale.grandTotal, "grand")}
${payments}
${row("Change", sale.changeDue)}
</table>
${sale.loyalty ? rewardsBox(sale.loyalty, memberCents, {
        readAgain: options.reprintedAt !== undefined,
        undone: options.status !== undefined && options.status !== "posted",
      }) : ""}
<hr>
<p>Thank you</p>
</body>
</html>`;
}

export type SupplierCashPayoutReceipt = {
  payoutNumber: string;
  amountMinor: number;
  supplierPaymentId: string;
  supplierPaymentNo?: string | null;
  supplierName: string | null;
  movementReason: string;
  executedAt: string;
};

function supplierPaymentReceiptLabel(payout: SupplierCashPayoutReceipt): string {
  const no = payout.supplierPaymentNo?.trim();
  if (no) return no;
  return payout.supplierPaymentId.slice(0, 8);
}

function minorMoney(minor: number): string {
  return (minor / 100).toFixed(2);
}

/** Till receipt for a supplier cash payout executed on this counter. */
export function renderSupplierCashPayoutReceiptHtml(
  payout: SupplierCashPayoutReceipt,
  place: ReceiptPlace,
): string {
  const row = (label: string, value: string) =>
    `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>${RECEIPT_STYLE}</style>
</head>
<body>
${receiptHeader(place)}
<table>
${row("Receipt", "supplier_cash_payout.executed")}
${row("Supplier", payout.supplierName ?? "Supplier")}
${row("Payout", payout.payoutNumber)}
${row("Payment", supplierPaymentReceiptLabel(payout))}
${row("Till cash out", payout.movementReason)}
${row("Amount", `Rs ${minorMoney(payout.amountMinor)}`)}
${row("Paid at", formatDisplayDateTime(payout.executedAt))}
</table>
<hr>
<p>Supplier cash payout</p>
</body>
</html>`;
}

const CUSTOMER_PAYMENT_METHOD_LABEL: Record<CustomerPaymentTaken["method"], string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
};

/** The customer's receipt for a payment against what they owe on credit. */
export function renderCustomerPaymentReceiptHtml(
  payment: CustomerPaymentTaken,
  place: ReceiptPlace,
): string {
  const row = (label: string, value: string) =>
    `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;
  const lines = payment.allocations
    .map((a) => row(a.invoiceNo, `Rs ${minorMoney(a.amountMinor)}`))
    .join("\n");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>${RECEIPT_STYLE}</style>
</head>
<body>
${receiptHeader(place)}
<p>PAYMENT RECEIVED</p>
<table>
${row("Payment", payment.paymentNo)}
${row("Customer", payment.customerName)}
${row("Paid by", CUSTOMER_PAYMENT_METHOD_LABEL[payment.method])}
${payment.reference ? row("Reference", payment.reference) : ""}
${row("Taken by", payment.takenBy)}
${row("Paid at", formatDisplayDateTime(payment.takenAt))}
</table>
<hr>
<table>
${lines}
</table>
<hr>
<table>
<tr class="total"><td>Paid</td><td>Rs ${escapeHtml(minorMoney(payment.amountMinor))}</td></tr>
${row("Still owed", `Rs ${minorMoney(payment.owesMinor)}`)}
</table>
<hr>
<p>Thank you</p>
</body>
</html>`;
}

/**
 * The supplier return note the rep signs (decision 4: the signed paper is the hand-over record).
 * Lines are the approved return as the server has it; costs print only when the counter may see them.
 */
export function renderSupplierReturnNoteHtml(
  detail: CounterWorkReturnDetail,
  place: ReceiptPlace,
  options: { copy: "Supplier copy" | "Branch copy"; printedAt: Date },
): string {
  const row = (label: string, value: string) =>
    `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;
  const units = detail.lines.reduce((n, l) => n + l.qty, 0);
  const reason = detail.notes.find((n) => n.label === "Reason")?.text ?? null;
  const lines = detail.lines
    .map((l) => {
      const where = l.quarantined ? "quarantine" : "shelf";
      const batch = [l.batchNo, l.expiryDate ? `exp ${l.expiryDate.slice(0, 7)}` : null, where]
        .filter(Boolean)
        .join(" · ");
      return `<tr><td>${escapeHtml(l.productName)}<br><small>${escapeHtml(batch)}</small></td><td>${escapeHtml(
        l.qty.toLocaleString(DISPLAY_LOCALE),
      )}</td></tr>`;
    })
    .join("\n");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>${RECEIPT_STYLE}
  small { font-size: 10px; }
  .sign td { padding-top: 6mm; }</style>
</head>
<body>
${receiptHeader(place)}
<p>SUPPLIER RETURN NOTE · ${escapeHtml(options.copy.toUpperCase())}</p>
<table>
${row("Return", detail.reference)}
${row("Supplier", detail.subject ?? "Supplier")}
${reason ? row("Reason", reason) : ""}
${row("Approved by", detail.approved?.name ?? "—")}
</table>
<hr>
<table>
${lines}
</table>
<hr>
<table>
<tr class="total"><td>Units</td><td>${escapeHtml(units.toLocaleString(DISPLAY_LOCALE))}</td></tr>
${detail.amount !== null ? row("Value at cost", `Rs ${Number(detail.amount).toLocaleString(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`) : ""}
${row("Printed", formatDisplayDateTime(options.printedAt))}
</table>
<hr>
<table class="sign">
<tr><td>Received by (rep)</td><td>____________</td></tr>
<tr><td>Name</td><td>____________</td></tr>
<tr><td>Handed over by</td><td>____________</td></tr>
</table>
</body>
</html>`;
}

export function renderTestReceiptHtml(input: { printerName: string; printedAt: Date; appVersion: string }): string {
  const row = (label: string, value: string) => `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font: 12px/1.4 Consolas, monospace; margin: 0; padding: 4mm; color: #000; }
  h1 { font-size: 14px; text-align: center; margin: 0 0 2mm; }
  p { text-align: center; margin: 0 0 2mm; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 0.5mm 0; vertical-align: top; }
  td:last-child { text-align: right; }
  hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
</style>
</head>
<body>
<h1>PharmaCeylon POS</h1>
<p>TEST RECEIPT — NOT A SALE</p>
<hr>
<table>
${row("Printer", input.printerName)}
${row("Printed", formatDisplayDateTime(input.printedAt))}
${row("App version", input.appVersion)}
</table>
<hr>
<p>If you can read this, the printer works.</p>
</body>
</html>`;
}
