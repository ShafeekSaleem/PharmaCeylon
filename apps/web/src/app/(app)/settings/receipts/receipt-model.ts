import type { TenantSettings } from "../lib/tenant-settings";

/** The receipt settings this page edits, with the words the Save bar uses for them. */
export const RECEIPT_FIELDS = [
  { key: "receiptHeaderText", label: "top line" },
  { key: "receiptFooterText", label: "bottom line" },
  { key: "receiptShowLogo", label: "logo" },
  { key: "receiptShowStaffName", label: "cashier name" },
  { key: "receiptShowVatBreakdown", label: "VAT line" },
  { key: "receiptShowLoyaltyPoints", label: "loyalty points" },
  { key: "receiptPaperSize", label: "paper" },
  { key: "posAutoPrintReceipt", label: "print after every sale" },
] as const satisfies readonly { key: keyof TenantSettings; label: string }[];

export const PAPER_SIZES = [
  { value: "80mm", label: "80 mm" },
  { value: "58mm", label: "58 mm" },
  { value: "a4", label: "A4" },
] as const;

function norm(value: unknown): unknown {
  return typeof value === "string" ? value.trim() || null : value ?? null;
}

export function receiptChanges(saved: TenantSettings, draft: TenantSettings): string[] {
  return RECEIPT_FIELDS.filter((f) => norm(saved[f.key]) !== norm(draft[f.key])).map((f) => f.label);
}

/** What the receipt endpoint takes. Auto-print is stored with the counter settings instead. */
export function toReceiptUpdate(draft: TenantSettings): Partial<TenantSettings> {
  return {
    receiptPaperSize: draft.receiptPaperSize,
    receiptHeaderText: draft.receiptHeaderText?.trim() || null,
    receiptFooterText: draft.receiptFooterText?.trim() || null,
    receiptShowLogo: draft.receiptShowLogo,
    receiptShowVatBreakdown: draft.receiptShowVatBreakdown,
    receiptShowStaffName: draft.receiptShowStaffName,
    receiptShowLoyaltyPoints: draft.receiptShowLoyaltyPoints,
  };
}
