import type { CatalogSource, ColumnKey, ProductScope, ProductView } from "./types";

/** About 15 rows show at 1440 × 900 on the list pattern's 44px rows (#205); the rest scroll. */
export const PAGE_SIZE = 25;
export const COLUMN_STORAGE_KEY = "pc-products-visible-columns-v4";

export const WRITE_ROLES = new Set(["owner", "manager", "inventory_clerk"]);

/**
 * How a product record came into the catalog — provenance, shown read-only.
 *
 * This used to be an editable "Product type" dropdown, which asked the user to choose between
 * things that describe the record's history ("CSV import", "Barcode lookup") and things that
 * describe the product ("Retail / general item"). What a product *is* now comes from its
 * commercial category; this only says where the row came from.
 */
export const CATALOG_SOURCE_LABELS: Record<CatalogSource, string> = {
  MANUAL: "Added by hand",
  NMRA: "NMRA register import",
  SUPPLIER: "Supplier catalog",
  CSV_IMPORT: "Product list import",
  BARCODE: "Barcode lookup",
};

type ColumnMeta = { key: ColumnKey; label: string; hideable: boolean };

/** My products: the first set answers a counter's questions; the rest are there for who needs them. */
export const COLUMN_META: ColumnMeta[] = [
  { key: "name", label: "Product", hideable: false },
  { key: "schedule", label: "Type", hideable: true },
  { key: "barcode", label: "Barcode", hideable: true },
  { key: "sellingPrice", label: "Price", hideable: true },
  { key: "stock", label: "In stock", hideable: true },
  { key: "sku", label: "Code (SKU)", hideable: true },
  { key: "brandName", label: "Brand", hideable: true },
  { key: "dosageForm", label: "Form and strength", hideable: true },
  { key: "manufacturer", label: "Maker", hideable: true },
  { key: "registrationNo", label: "Registration no.", hideable: true },
  { key: "actions", label: "Actions", hideable: false },
];

/**
 * The register can't have a price, a barcode or stock: those belong to what the shop sells, and
 * stock arriving moves the medicine into My products.
 */
const REFERENCE_HIDDEN = new Set<ColumnKey>(["barcode", "sellingPrice", "stock"]);

export function columnMeta(scope: ProductScope): ColumnMeta[] {
  return scope === "reference" ? COLUMN_META.filter((c) => !REFERENCE_HIDDEN.has(c.key)) : COLUMN_META;
}

const DEFAULT_COLUMNS: Record<ProductScope, ColumnKey[]> = {
  mine: ["name", "schedule", "barcode", "sellingPrice", "stock", "actions"],
  reference: ["name", "brandName", "dosageForm", "registrationNo", "schedule", "actions"],
};

export function defaultColumns(scope: ProductScope): Set<ColumnKey> {
  return new Set(DEFAULT_COLUMNS[scope]);
}

/** Quick views over My products. The counts come from `GET /products/summary`. */
export const PRODUCT_VIEWS: Array<{ id: ProductView; label: string }> = [
  { id: "medicine", label: "Medicines" },
  { id: "other", label: "Other items" },
  { id: "low", label: "Low stock" },
  { id: "no_barcode", label: "No barcode" },
  // Reached from the line under the title; it has no chip of its own.
  { id: "no_price", label: "No price" },
];

export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PRODUCT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
