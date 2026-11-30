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
  status: "unresolved";
};