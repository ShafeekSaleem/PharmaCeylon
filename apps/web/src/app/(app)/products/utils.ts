import { apiFetch } from "@/lib/auth-client";
import { parseApiError } from "@/lib/api-error";
import { COLUMN_STORAGE_KEY, columnMeta, defaultColumns, WRITE_ROLES } from "./constants";
import type { ColumnKey, Product, ProductScope } from "./types";

/**
 * Branch-scoped, mirroring the API's `RolesGuard` (owner on *any* branch
 * bypasses; otherwise roles are scoped to the currently selected branch).
 * Note: `user.roles` is a flattened union across *all* branches and must not
 * be used here directly, or a user with e.g. `inventory_clerk` at another
 * branch would see write access enabled while viewing a branch where they
 * hold no such role.
 */
export function hasWriteAccess(
  user: { branchRoles: { branchId: string; role: string }[] } | null,
  branchId?: string | null,
): boolean {
  if (!user) return false;
  if (user.branchRoles.some((br) => br.role === "owner")) return true;
  const scoped = branchId
    ? user.branchRoles.filter((br) => br.branchId === branchId)
    : user.branchRoles;
  return scoped.some((br) => WRITE_ROLES.has(br.role));
}

function columnStorageKey(scope: ProductScope): string {
  return scope === "reference" ? `${COLUMN_STORAGE_KEY}-register` : COLUMN_STORAGE_KEY;
}

/** The columns someone chose on this device, or the usual ones. */
export function loadVisibleColumns(scope: ProductScope): Set<ColumnKey> {
  if (typeof window === "undefined") return defaultColumns(scope);
  try {
    const raw = localStorage.getItem(columnStorageKey(scope));
    if (!raw) return defaultColumns(scope);
    const saved = new Set(JSON.parse(raw) as ColumnKey[]);
    return new Set(columnMeta(scope).filter((c) => !c.hideable || saved.has(c.key)).map((c) => c.key));
  } catch {
    return defaultColumns(scope);
  }
}

export function saveVisibleColumns(scope: ProductScope, columns: Set<ColumnKey>): void {
  try {
    localStorage.setItem(columnStorageKey(scope), JSON.stringify([...columns]));
  } catch {
    /* A full or blocked store only means the choice lasts for this visit. */
  }
}

export function stockStatusLabel(status: Product["stockStatus"]): string {
  if (status === "out") return "Out of stock";
  if (status === "low") return "Low stock";
  if (status === "ok") return "Healthy";
  return "—";
}

function escapeCsv(value: string | number | boolean | null | undefined): string {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Build a CSV for the current products page (same pattern as inventory/purchasing). */
export function productsToCsv(products: Product[]): string {
  const header = [
    "SKU",
    "Name",
    "Generic name",
    "Brand",
    "Manufacturer",
    "Dosage form",
    "Strength",
    "Unit",
    "Pack size",
    "Pack type",
    "Barcode",
    "Registration no.",
    "Schedule",
    "Registration type",
    "Dossier no.",
    "Country of origin",
    "Local agent",
    "Categories",
    "Status",
    "Requires prescription",
    "Controlled",
    "Reorder level",
    "Qty on hand",
    "Stock status",
  ];
  const rows = products.map((p) => [
    p.sku,
    p.name,
    p.genericName,
    p.brandName,
    p.manufacturer,
    p.dosageForm,
    p.strength,
    p.unit,
    p.packSize,
    p.packType,
    p.barcode,
    p.registrationNo,
    p.schedule,
    p.regType,
    p.dossierNo,
    p.countryOfOrigin,
    p.localAgent,
    (p.categories ?? []).map((c) => c.name).join("; "),
    p.isActive ? "Active" : "Inactive",
    p.requiresPrescription || p.isControlled ? "Yes" : "No",
    p.isControlled ? "Yes" : "No",
    p.reorderLevel,
    p.qtyOnHand ?? "",
    stockStatusLabel(p.stockStatus),
  ]);
  return [header, ...rows].map((line) => line.map(escapeCsv).join(",")).join("\n");
}

export function downloadProductsCsv(products: Product[]): void {
  if (products.length === 0) return;
  const csv = productsToCsv(products);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `products-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Download full CSV from `GET /products/export` (all filter matches, server-built). */
export async function downloadProductsExportCsv(queryString: string): Promise<void> {
  const path = queryString ? `/products/export?${queryString}` : "/products/export";
  const res = await apiFetch(path);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(parseApiError(text, `Export failed (${res.status})`));
  }
  const date = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `products-all-${date}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
