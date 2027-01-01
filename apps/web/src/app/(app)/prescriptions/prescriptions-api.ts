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
