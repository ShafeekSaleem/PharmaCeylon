import { parseApiError } from "@/lib/api-error";
import { apiFetch, apiJson } from "@/lib/auth-client";
import type {
  PrescriptionActivityEntry,
  PrescriptionRecord,
  RegisterPanelFilters,
  RegisterResponse,
  RegisterSort,
  RegisterStatus,
} from "./types";

export type RegisterFilters = {
  q: string;
  status: RegisterStatus;
  panel: RegisterPanelFilters;
  sort: RegisterSort | null;
};

/** The register's query for these filters and order, without the page. */
export function registerParams({ q, status, panel, sort }: RegisterFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (status !== "all") params.set("status", status);
  for (const [name, value] of Object.entries(panel)) if (value) params.set(name, value);
  if (sort) {
    params.set("sort", sort.key);
    params.set("dir", sort.dir);
  }
  return params;
}

export function fetchRegister(filters: RegisterFilters, page: number, pageSize: number): Promise<RegisterResponse> {
  const params = registerParams(filters);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  return apiJson<RegisterResponse>(`/prescriptions/register?${params.toString()}`);
}

export function fetchPrescription(id: string): Promise<PrescriptionRecord> {
  return apiJson<PrescriptionRecord>(`/prescriptions/${encodeURIComponent(id)}/record`);
}

export function fetchPrescriptionActivity(id: string): Promise<PrescriptionActivityEntry[]> {
  return apiJson<PrescriptionActivityEntry[]>(`/prescriptions/${encodeURIComponent(id)}/activity`);
}

/** Adds a note for the team. Notes can't be edited or removed. */
export function addPrescriptionNote(id: string, body: string): Promise<PrescriptionActivityEntry> {
  return apiJson<PrescriptionActivityEntry>(`/prescriptions/${encodeURIComponent(id)}/notes`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

const change = (id: string, path: string, method: "POST" | "PUT", body: unknown) =>
  apiJson<{ id: string }>(`/prescriptions/${encodeURIComponent(id)}/${path}`, { method, body: JSON.stringify(body) });

export type PrescriptionCorrection = {
  revision: number;
  patientName: string;
  doctorName: string;
  doctorRegNo: string | null;
  /** `YYYY-MM-DD`. */
  issuedOn: string;
  /** Null: the doctor wrote none, so the pharmacy's rule sets it. */
  validUntil: string | null;
};

/** Only until the first sale on it; a pharmacist's check is cleared and needed again. */
export const correctPrescription = (id: string, body: PrescriptionCorrection) => change(id, "correct", "POST", body);
/** It stays on record; counters can't use it any more. */
export const cancelPrescription = (id: string, reason: string) => change(id, "cancel", "POST", { reason });
/** Null takes the customer off. */
export const linkPrescriptionCustomer = (id: string, customerId: string | null) =>
  change(id, "customer", "PUT", { customerId });

export type CustomerMatch = { id: string; fullName: string; phone: string | null };
export const searchCustomers = (q: string) =>
  apiJson<CustomerMatch[]>(`/customers?${new URLSearchParams({ q, take: "8" }).toString()}`);

/** The register under these filters as a CSV file the browser saves. */
export async function downloadRegister(filters: RegisterFilters, today: Date = new Date()): Promise<void> {
  const res = await apiFetch(`/prescriptions/register/export?${registerParams(filters).toString()}`);
  if (!res.ok) throw new Error(parseApiError(await res.text(), `Export failed (${res.status})`));
  // The bytes as sent: `res.text()` would drop the byte-order mark Excel needs for Sinhala and Tamil.
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `prescriptions-${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
