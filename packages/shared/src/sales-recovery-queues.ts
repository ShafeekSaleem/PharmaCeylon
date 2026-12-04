/**
 * W11 #145 — Sales recovery queue row shapes (GET list items and GET-by-id responses).
 * Mirrors `apps/web/src/app/(app)/sales/types.ts` without coupling the web package.
 */

export const SALES_RECOVERY_BY_ID_ROUTES = {
  incidentNote: (recordId: string) =>
    `/api/v1/sales/incident-notes/${recordId}` as const,
  paymentRecovery: (attemptId: string) =>
    `/api/v1/sales/payment-recovery/${attemptId}` as const,
  collectedMoney: (paymentId: string) =>
    `/api/v1/sales/collected-money/${paymentId}` as const,
} as const;

export type SaleIncidentNoteRow = {
  id: string;
  recordId: string;
  branchId: string;
  terminalId: string;
  terminalLabel: string;
  registerLabel: string | null;
  status: "accepted" | "held";
  heldReason: string | null;
  incidentCategory: string;
  description: string;
  recordedAt: string;
  receivedAt: string;
  recordedBy: { id: string; fullName: string } | null;
  sale: { id: string; invoiceNo: string } | null;
  offlineCommandId: string | null;
  href: string | null;
  /** P6 #52: set once a manager has reviewed the note; the note itself is unchanged. */
  review?: { reviewedBy: { id: string; fullName: string }; reviewedAt: string; note: string } | null;
};

export type PaymentRecoveryRow = {
  attemptId: string;
  branchId: string;
  terminalId: string;
  terminalLabel: string;
  heldReason: string;
  explanation: string;
  amountMinor: number | null;
  providerReference: string | null;
  approvalCode: string | null;
  cardState: string | null;
  recordedAt: string;
  receivedAt: string;
  sale: { id: string; invoiceNo: string } | null;
  offlineCommandId: string | null;
  clearsOnUpload: boolean;
};

export type CollectedMoneyRow = {
  id: string;
  branchId: string;
  amountMinor: number;
  method: string;
  providerReference: string | null;
  approvalCode: string | null;
  approvedAt: string | null;
  collectedAt: string;
  shiftId: string | null;
  shiftNumber: string | null;
  staffUserId: string;
  staffName: string;
  settlementId: string;
  journalReviewId: string;
  offlineCommandId: string | null;
  receiptNumber: string | null;
  /** P6 #52: `resolved` once a manager has accounted for the charge. */
  status: "unresolved" | "resolved";
  resolution?: CollectedMoneyResolution | null;
};

export type CollectedMoneyResolutionKind = "refunded_to_customer" | "applied_to_sale";

/** How collected card money was accounted for. Records it; the refund itself is on the card machine. */
export type CollectedMoneyResolution = {
  kind: CollectedMoneyResolutionKind;
  resolvedBy: { id: string; fullName: string };
  resolvedAt: string;
  note: string;
  refundReference: string | null;
  saleId: string | null;
};