import { apiJson } from "@/lib/auth-client";
import { PAGE_SIZE } from "../constants";
import type {
  CollectedMoneyRow,
  PaymentRecoveryRow,
  SaleDetail,
  SaleIncidentNoteRow,
  SalesFilters,
  SalesHistoryOptions,
  SalesHistoryPage,
  SalesHistoryViewCounts,
  SalesQueuePage,
} from "../types";

function counterScopeRegisterId(filters: SalesFilters): string | undefined {
  const invoice = filters.invoiceNo.trim();
  if (!invoice) return undefined;
  if (filters.registerId !== "all") return filters.registerId;
  if (filters.receiptCounterScope !== "any") return filters.receiptCounterScope;
  return undefined;
}

/** Maps UI filters to `GET /sales/history` query params (PR #242). */
export function salesHistoryQuery(filters: SalesFilters, page: number): string {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("pageSize", String(PAGE_SIZE));
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.soldBy !== "all") params.set("soldBy", filters.soldBy);
  if (filters.paymentMethod !== "all") params.set("paymentMethod", filters.paymentMethod);
  const invoiceNo = filters.invoiceNo.trim();
  if (invoiceNo) params.set("invoiceNo", invoiceNo);
  if (filters.channel !== "all") params.set("channel", filters.channel);
  const scopedRegister = counterScopeRegisterId(filters);
  const registerFilter = filters.registerId !== "all" ? filters.registerId : scopedRegister;
  if (registerFilter) params.set("registerId", registerFilter);
  if (filters.tillId !== "all") params.set("tillId", filters.tillId);
  if (filters.shiftId !== "all") params.set("shiftId", filters.shiftId);
  if (filters.offlineSyncState !== "all") {
    params.set("offlineSyncState", filters.offlineSyncState);
  }
  if (filters.view !== "all" && filters.view !== "needs-look") params.set("view", filters.view);
  return params.toString();
}

/** Rows per tab for the same filters; the API ignores the page's own tab. */
export function fetchSalesHistoryViews(filters: SalesFilters): Promise<SalesHistoryViewCounts> {
  const params = new URLSearchParams(salesHistoryQuery({ ...filters, view: "all" }, 1));
  params.delete("page");
  params.delete("pageSize");
  return apiJson<SalesHistoryViewCounts>(`/sales/history/views?${params.toString()}`);
}

export function fetchSalesHistory(filters: SalesFilters, page: number): Promise<SalesHistoryPage> {
  return apiJson<SalesHistoryPage>(`/sales/history?${salesHistoryQuery(filters, page)}`);
}

export function fetchSalesHistoryOptions(): Promise<SalesHistoryOptions> {
  return apiJson<SalesHistoryOptions>("/sales/history/options").then((options) => ({
    branches: options.branches ?? [],
    sellers: options.sellers ?? [],
    registers: options.registers ?? [],
    terminals: options.terminals ?? [],
    shifts: options.shifts ?? [],
    offlineSyncStates: options.offlineSyncStates ?? [],
  }));
}

export type IncidentNotesQueueStatus = "open" | "held";

export function fetchIncidentNotes(
  page: number,
  pageSize = PAGE_SIZE,
  status: IncidentNotesQueueStatus = "open",
  sort: "recordedAt" | "receivedAt" = "recordedAt",
): Promise<SalesQueuePage<SaleIncidentNoteRow>> {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    status,
    sort,
  });
  return apiJson(`/sales/incident-notes?${params}`);
}

export function fetchIncidentNotesTotal(
  status: IncidentNotesQueueStatus = "open",
): Promise<number> {
  const params = new URLSearchParams({ page: "1", pageSize: "1", status });
  return apiJson<SalesQueuePage<SaleIncidentNoteRow>>(`/sales/incident-notes?${params}`).then((p) => p.total);
}

export function fetchIncidentNoteByRecordId(recordId: string): Promise<SaleIncidentNoteRow> {
  return apiJson<SaleIncidentNoteRow>(
    `/sales/incident-notes/${encodeURIComponent(recordId)}`,
  );
}

/** Refund requests waiting at this branch (the Daily work queue the approvals view reads). */
export function fetchRefundApprovalsTotal(branchId: string): Promise<number> {
  const params = new URLSearchParams({ page: "1", pageSize: "1", kind: "sale_refund.approve", filter: "all" });
  return apiJson<{ total: number }>(`/dashboard/work?${params}`, {
    headers: { "x-branch-id": branchId },
  }).then((p) => p.total);
}

export function fetchPaymentRecovery(page: number, pageSize = PAGE_SIZE): Promise<SalesQueuePage<PaymentRecoveryRow>> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  return apiJson(`/sales/payment-recovery?${params}`);
}

export function fetchPaymentRecoveryTotal(): Promise<number> {
  const params = new URLSearchParams({ page: "1", pageSize: "1" });
  return apiJson<SalesQueuePage<PaymentRecoveryRow>>(`/sales/payment-recovery?${params}`).then((p) => p.total);
}

export function fetchPaymentRecoveryByAttemptId(attemptId: string): Promise<PaymentRecoveryRow> {
  return apiJson<PaymentRecoveryRow>(
    `/sales/payment-recovery/${encodeURIComponent(attemptId)}`,
  );
}

export function fetchCollectedMoney(page: number, pageSize = PAGE_SIZE): Promise<SalesQueuePage<CollectedMoneyRow>> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  return apiJson(`/sales/collected-money?${params}`);
}

export function fetchCollectedMoneyTotal(): Promise<number> {
  const params = new URLSearchParams({ page: "1", pageSize: "1" });
  return apiJson<SalesQueuePage<CollectedMoneyRow>>(`/sales/collected-money?${params}`).then((p) => p.total);
}

export function fetchCollectedMoneyByPaymentId(paymentId: string): Promise<CollectedMoneyRow> {
  return apiJson<CollectedMoneyRow>(
    `/sales/collected-money/${encodeURIComponent(paymentId)}`,
  );
}

export function fetchSaleDetail(id: string): Promise<SaleDetail> {
  return apiJson<SaleDetail>(`/sales/history/${encodeURIComponent(id)}`);
}

