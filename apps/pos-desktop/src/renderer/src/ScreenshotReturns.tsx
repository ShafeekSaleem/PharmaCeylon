/**
 * The real Returns page on fixture answers, for screenshot captures (UI1 #205). Not shipped in the
 * Electron app — built only into screenshot.html. `?page=returns&state=empty|refund`: the page
 * before a sale is found, and a sale found with two items coming back over the refund limit.
 * `state=journey` starts empty and records every refund sent in `window.__journey`, for the
 * keyboard-only return test (scripts/keyboard-return-close.mjs).
 */
import type { ReturnSale } from "../../shared/ipc-contract";

export type ReturnsShotState = "empty" | "refund" | "journey";

export function returnsShotState(search: string): ReturnsShotState | null {
  const params = new URLSearchParams(search);
  if (params.get("page") !== "returns") return null;
  const state = params.get("state");
  return state === "refund" || state === "journey" ? state : "empty";
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const line = (
  n: number,
  name: string,
  batchNo: string,
  expiryDate: string,
  soldQty: number,
  remainingQty: number,
  paidTotal: string,
  extra: { unit?: string; requiresPrescription?: boolean } = {},
) => ({
  productId: id(100 + n),
  batchId: id(200 + n),
  name,
  sku: `SKU${n}`,
  batchNo,
  expiryDate,
  unit: extra.unit ?? null,
  soldQty,
  remainingQty,
  paidTotal,
  isControlled: false,
  requiresPrescription: extra.requiresPrescription ?? false,
});

export const returnsShotSale: ReturnSale = {
  saleId: id(1),
  invoiceNo: "INV-T1-1029-0188",
  status: "completed",
  soldAt: daysAgo(8),
  grandTotal: "6992.00",
  sellerName: "Kasun Jayasinghe",
  customer: { fullName: "Ruwan Jayawardena", phone: "071 482 0937" },
  payments: [{ method: "card", amount: "6992.00", reference: "Visa •• 4417" }],
  needsPharmacist: true,
  refundLimit: "5000.00",
  earlierRefunds: [{ returnNumber: "RF-0029", amount: "192.00", createdAt: daysAgo(7) }],
  lines: [
    line(1, "Accu-Chek Active Strips ×50", "ACA-2210", "2027-05-31", 1, 1, "4850.00", { unit: "box" }),
    line(2, "Softclix Lancets ×25", "SCL-0874", "2028-09-30", 1, 1, "1450.00", { unit: "box" }),
    line(3, "Losartan 50mg Tablets", "LS-4410", "2028-01-31", 30, 30, "300.00", {
      unit: "tablet",
      requiresPrescription: true,
    }),
    line(4, "Jeevanee ORS Sachet", "JV-0412", "2027-10-31", 4, 4, "200.00", { unit: "sachet" }),
    line(5, "Panadol 500mg Tablets", "PN-1180", "2027-03-31", 2, 0, "192.00", { unit: "strip" }),
  ],
};

export function installReturnsFixture() {
  const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
  const sent: Record<string, unknown[]> = {};
  const record = (name: string, input: unknown) => (sent[name] ??= []).push(input);
  (window as unknown as { __journey: typeof sent }).__journey = sent;
  const pos = {
    refundsReady: () =>
      ok([
        {
          refundRequestId: id(50),
          requestNumber: "RF-0031",
          invoiceNo: "INV-T1-1027-0042",
          amount: "1840.00",
          refundMethod: "card",
          reason: "Damaged",
          requestedBy: "Nimal Perera",
          approvedBy: "Dilini Fernando",
          approvalEvidenceId: null,
        },
      ]),
    returnsToday: () => ok([]),
    returnFindSale: (input: unknown) => {
      record("returnFindSale", input);
      return ok(returnsShotSale);
    },
    submitReturn: (input: {
      lines: { productId: string; qty: number }[];
      coSign?: { approverUserId: string };
    }) => {
      record("submitReturn", input);
      const amountMinor = input.lines.reduce((sum, l) => {
        const line = returnsShotSale.lines.find((x) => x.productId === l.productId);
        return sum + Math.round((Number(line?.paidTotal ?? 0) * 100 * l.qty) / (line?.soldQty ?? 1));
      }, 0);
      return ok({
        status: "refunded" as const,
        refund: {
          refundRequestId: id(51),
          requestNumber: "RF-0032",
          amountMinor,
          refundedTo: [{ method: "card", amountMinor }],
          alreadyApplied: false,
          requestedBy: "Sachini Rathnayake",
          approvedBy: input.coSign ? "Dilini Fernando" : null,
        },
      });
    },
    returnSearchSales: () => ok([]),
    listRefundApprovers: () => ok([{ userId: id(60), fullName: "Dilini Fernando", hasPin: true }]),
  };
  Object.defineProperty(window, "pos", { value: pos, configurable: true, writable: true });
}
