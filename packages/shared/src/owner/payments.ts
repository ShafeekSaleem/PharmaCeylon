/**
 * Phone plan Phase 3 item 2: what the pharmacy owes its suppliers, owners only, read only
 * (`GET /owner/payments-due`). Paying stays on the web.
 */
export type OwnerPayableInvoice = {
  id: string;
  invoiceNumber: string;
  /** A delivery booked in with no supplier invoice yet (a `system` placeholder). */
  awaitingInvoice: boolean;
  branchName: string | null;
  dueDate: string;
  /** What is still owed on it, in LKR. */
  balance: number;
  /** Days past its due date; 0 when not yet due. */
  overdueDays: number;
};

export type OwnerPayableSupplier = {
  supplierId: string;
  name: string;
  overdue: number;
  dueThisWeek: number;
  later: number;
  invoices: OwnerPayableInvoice[];
};

export type OwnerPayables = {
  asOf: string;
  /** Today, pharmacy time; "this week" is today and the six days after it. */
  todayKey: string;
  weekEndKey: string;
  totals: { overdue: number; dueThisWeek: number; later: number; openCredits: number };
  /** Suppliers with money owed, most overdue first. */
  suppliers: OwnerPayableSupplier[];
};
