import { apiFetch, apiJson } from "@/lib/auth-client";
import { parseApiError } from "@/lib/api-error";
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
  NeedsLookPage,
  SaleActivityEntry,
  BatchTrace,
} from "../types";

/** Maps UI filters to `GET /sales/history` query params (PR #242). */
export function salesHistoryQuery(filters: SalesFilters, page: number): string {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("pageSize", String(PAGE_SIZE));
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.soldBy !== "all") params.set("soldBy", filters.soldBy);
  if (filters.paymentMethod !== "all") params.set("paymentMethod", filters.paymentMethod);
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.batch) {
    params.set("batchNo", filters.batch.batchNo);
    params.set("productId", filters.batch.productId);
  }
  const minTotal = filters.minTotal.trim();
  if (minTotal) params.set("minTotal", minTotal);
  const maxTotal = filters.maxTotal.trim();
  if (maxTotal) params.set("maxTotal", maxTotal);
  const customerPhone = filters.customerPhone.trim();
  if (customerPhone) params.set("customerPhone", customerPhone);
  if (filters.channel !== "all") params.set("channel", filters.channel);
  if (filters.registerId !== "all") params.set("registerId", filters.registerId);
  if (filters.tillId !== "all") params.set("tillId", filters.tillId);
  if (filters.shiftId !== "all") params.set("shiftId", filters.shiftId);
  if (filters.offlineSyncState !== "all") {
    params.set("offlineSyncState", filters.offlineSyncState);
  }
  if (filters.view !== "all" && filters.view !== "needs-look") params.set("view", filters.view);
  if (filters.branchScope === "all") params.set("branchId", "all");
  return params.toString();
}

/** Rows per tab for the same filters; the API ignores the page's own tab. */
export function fetchSalesHistoryViews(filters: SalesFilters): Promise<SalesHistoryViewCounts> {
  const params = new URLSearchParams(salesHistoryQuery({ ...filters, view: "all" }, 1));
  params.delete("page");
  params.delete("pageSize");
  return apiJson<SalesHistoryViewCounts>(`/sales/history/views?${params.toString()}`);
}

/**
 * The Needs a look tab's records at the selected branch, refunds then oldest first.
 * `allBranches` reads every branch, matching the list's All branches and its count.
 */
export function fetchNeedsLook(allBranches = false): Promise<NeedsLookPage> {
  return apiJson<NeedsLookPage>(
    `/sales/history/needs-look${allBranches ? "?branchId=all" : ""}`,
  );
}

export function fetchSalesHistory(filters: SalesFilters, page: number): Promise<SalesHistoryPage> {
  return apiJson<SalesHistoryPage>(`/sales/history?${salesHistoryQuery(filters, page)}`);
}

export function fetchSalesHistoryOptions(): Promise<SalesHistoryOptions> {
  return apiJson<SalesHistoryOptions>("/sales/history/options").then((options) => ({
    branches: options.branches ?? [],
    timezone: options.timezone,
    sellers: options.sellers ?? [],
    registers: options.registers ?? [],
    terminals: options.terminals ?? [],
    shifts: options.shifts ?? [],
    offlineSyncStates: options.offlineSyncStates ?? [],
  }));
}

/** The record's own branch, which under All branches need not be the one in the top bar. */
function atBranch(branchId: string | null): RequestInit | undefined {
  return branchId ? { headers: { "x-branch-id": branchId } } : undefined;
}

/** One record each, for the Needs a look panel. */
export function fetchIncidentNoteByRecordId(
  recordId: string,
  branchId: string | null,
): Promise<SaleIncidentNoteRow> {
  return apiJson<SaleIncidentNoteRow>(
    `/sales/incident-notes/${encodeURIComponent(recordId)}`,
    atBranch(branchId),
  );
}

export function fetchPaymentRecoveryByAttemptId(
  attemptId: string,
  branchId: string | null,
): Promise<PaymentRecoveryRow> {
  return apiJson<PaymentRecoveryRow>(
    `/sales/payment-recovery/${encodeURIComponent(attemptId)}`,
    atBranch(branchId),
  );
}

export function fetchCollectedMoneyByPaymentId(
  paymentId: string,
  branchId: string | null,
): Promise<CollectedMoneyRow> {
  return apiJson<CollectedMoneyRow>(
    `/sales/collected-money/${encodeURIComponent(paymentId)}`,
    atBranch(branchId),
  );
}

export function fetchSaleDetail(id: string): Promise<SaleDetail> {
  return apiJson<SaleDetail>(`/sales/history/${encodeURIComponent(id)}`);
}


/** SH1 #530 PR 7: what happened to one sale, newest first. */
export function fetchSaleActivity(id: string): Promise<SaleActivityEntry[]> {
  return apiJson<SaleActivityEntry[]>(`/sales/history/${encodeURIComponent(id)}/activity`);
}

/** Adds a note for the team to a sale. Notes can't be edited or removed. */
export function addSaleNote(id: string, body: string): Promise<SaleActivityEntry> {
  return apiJson<SaleActivityEntry>(`/sales/${encodeURIComponent(id)}/notes`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

/**
 * SH1 #530 PR 8: the list under these filters and this tab, as a CSV file the browser saves.
 * The API refuses more than 5,000 sales rather than cut the file short.
 */
export async function downloadSalesExport(filters: SalesFilters, today: string): Promise<void> {
  const params = new URLSearchParams(salesHistoryQuery(filters, 1));
  params.delete("page");
  params.delete("pageSize");
  const res = await apiFetch(`/sales/history/export?${params.toString()}`);
  if (!res.ok) {
    throw new Error(parseApiError(await res.text(), `Export failed (${res.status})`));
  }
  // The bytes as sent: `res.text()` would drop the byte-order mark that tells Excel the file
  // is UTF-8, and Sinhala and Tamil names would open garbled.
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `sales-${filters.from || today}${filters.to && filters.to !== filters.from ? `-to-${filters.to}` : ""}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Where one batch went, at every branch the caller can view sales at (SH1 #530 PR 9). */
export function fetchBatchTrace(batchNo: string): Promise<{ batches: BatchTrace[]; truncated: boolean }> {
  return apiJson(`/sales/history/batch-trace?batchNo=${encodeURIComponent(batchNo)}`);
}
