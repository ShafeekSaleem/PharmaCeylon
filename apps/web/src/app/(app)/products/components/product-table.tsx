"use client";

import { useMemo, type ReactNode } from "react";
import { IconCheck, IconPackage, IconPlus } from "@/components/icons";
import {
  DataTable,
  rowMenuColumn,
  type Column,
  type SortDir,
} from "@/components/ui";
import { PAGE_SIZE } from "../constants";
import css from "../products.module.css";
import type { ColumnKey, Product, ProductCategory, ProductScope } from "../types";
import {
  distinctBrand,
  distinctGeneric,
  distinctSku,
  itemDepartment,
  priceCell,
  scheduleBadge,
  stockCell,
} from "../utils/list-cells";
import { genericAndMaker } from "../utils/product-words";
import cells from "./product-table.module.css";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";

/** Search Catalog's vocabulary, kept verbatim so the merged screen reads the same. */
const MATCH_LABELS: Record<string, string> = {
  exact: "Exact match",
  generic: "Generic match",
  alias: "Alias match",
  partial: "Partial match",
};

type ProductTableProps = {
  products: Product[];
  total: number;
  loading: boolean;
  page: number;
  sortBy: string;
  sortDir: SortDir;
  visibleColumns: Set<ColumnKey>;
  canWrite: boolean;
  canDelete?: boolean;
  categories?: ProductCategory[];
  /** Which tab the table is showing — changes the empty state and the actions column. */
  scope: ProductScope;
  selectedIds?: ReadonlySet<string>;
  onSelectionChange?: (ids: Set<string>) => void;
  onPageChange: (page: number) => void;
  onSort: (key: string, dir: SortDir | null) => void;
  onRowClick: (row: Product) => void;
  onEdit: (p: Product) => void;
  onDelete: (p: Product) => void;
  /** Reference scope only: promote one register row into the pharmacy's range. */
  onAddReference?: (p: Product) => void;
  /** Ids added in this session, so the row reads "In my products" before the list refetches. */
  addedReferenceIds?: ReadonlySet<string>;
  /** The row currently being added, for its pending label. */
  addingReferenceId?: string | null;
  /** OB1 E1: ways to add products, shown when "My products" is empty with nothing filtered. */
  emptyActions?: ReactNode;
};

const NO_CATEGORIES: ProductCategory[] = [];

/**
 * The Products list on the shared list pattern (#205): a name with its generic and maker under it,
 * one Type badge for a medicine or the department of anything else, its main barcode, what this
 * branch charges and what it holds. Amber marks only what someone has to fix.
 */
export function ProductTable({
  products,
  total,
  loading,
  page,
  sortBy,
  sortDir,
  visibleColumns,
  canWrite,
  canDelete = true,
  categories = NO_CATEGORIES,
  scope,
  selectedIds,
  onSelectionChange,
  onPageChange,
  onSort,
  onRowClick,
  onEdit,
  onDelete,
  onAddReference,
  addedReferenceIds,
  addingReferenceId,
  emptyActions,
}: ProductTableProps) {
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const allColumnDefs: Column<Product>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Product",
        sortable: true,
        getValue: (row) => row.name,
        render: (row) => {
          const second = (
            visibleColumns.has("brandName") ? [distinctGeneric(row), row.manufacturer] : genericAndMaker(row)
          )
            .filter(Boolean)
            .join(" · ");
          return (
            <div className={cells.nameCell}>
              <span className={cells.nameLine}>
                <span className={cells.name}>{row.name}</span>
                {(row.sameNameCount ?? 1) > 1 ? (
                  <span
                    className={cells.quietTag}
                    title={`${row.sameNameCount} registrations share this display name`}
                  >
                    {row.sameNameCount} regs
                  </span>
                ) : null}
                {/* Only ever present when a search term was given. Words, not a colour —
                    "why did this come back" has to be readable, not decoded. */}
                {row.matchType && row.matchType !== "partial" ? (
                  <span className={cells.quietTag}>
                    {MATCH_LABELS[row.matchType]}
                  </span>
                ) : null}
                {row.isActive ? null : <span className={cells.inactive}>Not selling</span>}
              </span>
              {second ? (
                <span className={cells.secondLine} title={second}>
                  {second}
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        key: "schedule",
        header: "Type",
        width: "14%",
        sortable: true,
        getValue: (row) => row.schedule ?? "",
        render: (row) => {
          const department = scope === "reference" ? null : itemDepartment(row, byId);
          return department ? (
            <span className={cells.department} title={department}>
              {department}
            </span>
          ) : (
            <ScheduleBadge row={row} />
          );
        },
      },
      {
        key: "barcode",
        header: "Barcode",
        width: "15%",
        render: (row) => {
          const more = (row.barcodes?.length ?? 0) - 1;
          if (!row.barcode) return <span className={cells.missing}>None</span>;
          return (
            <span className={cells.code}>
              {row.barcode}
              {more > 0 ? (
                <span className={cells.quietTag} title={row.barcodes!.map((b) => b.code).join(", ")}>
                  +{more}
                </span>
              ) : null}
            </span>
          );
        },
      },
      {
        key: "sellingPrice",
        header: "Price",
        width: "17%",
        align: "right",
        sortable: true,
        getValue: (row) => Number(row.price ?? 0),
        render: (row) => <PriceCell row={row} />,
      },
      {
        key: "stock",
        header: "In stock",
        width: "14%",
        render: (row) => <StockCell row={row} />,
      },
      {
        key: "sku",
        header: "Code (SKU)",
        sortable: true,
        width: "96px",
        getValue: (row) => row.sku,
        // Register imports use the registration number as the SKU. Printing it twice on every
        // row is noise, so while Reg. no. is showing that copy is the one kept.
        render: (row) => {
          const sku = visibleColumns.has("registrationNo")
            ? distinctSku(row)
            : row.sku;
          return sku ? <>{sku}</> : null;
        },
      },
      {
        key: "brandName",
        header: "Brand",
        width: "120px",
        sortable: true,
        getValue: (row) => row.brandName ?? "",
        render: (row) => <>{distinctBrand(row) ?? ""}</>,
      },
      {
        key: "dosageForm",
        header: "Form and strength",
        width: "160px",
        getValue: (row) => row.dosageForm ?? "",
        // One line, cut with an ellipsis; the full wording is in the tooltip.
        render: (row) => {
          const text = [row.dosageForm, row.strength].filter(Boolean).join(" · ");
          return text ? <span title={text}>{text}</span> : null;
        },
      },
      {
        key: "manufacturer",
        header: "Maker",
        width: "150px",
        getValue: (row) => row.manufacturer ?? "",
        render: (row) => <>{row.manufacturer ?? ""}</>,
      },
      {
        key: "registrationNo",
        header: "Reg. no.",
        width: "100px",
        sortable: true,
        getValue: (row) => row.registrationNo ?? "",
        render: (row) => <>{row.registrationNo ?? ""}</>,
      },
      scope === "reference"
        ? {
            key: "actions",
            header: <span className={cells.srOnlyHeader}>Actions</span>,
            mobileLabel: "",
            width: "132px",
            align: "right",
            // A reference row is the regulator's record, not the shop's. Edit and delete on
            // one would be editing the register, so the only action offered is the one that
            // makes sense: start selling it. (Deleting a claimed reference row is also refused
            // by the API's foreign key, which would otherwise strand the link history.)
            render: (row) => {
              if (!canWrite || !onAddReference) return null;
              const added = addedReferenceIds?.has(row.id) ?? false;
              if (added) {
                return (
                  <span className={css.referenceAddedChip}>
                    <IconCheck size={11} aria-hidden />
                    In my products
                  </span>
                );
              }
              const busy = addingReferenceId === row.id;
              return (
                <button
                  type="button"
                  className={css.referenceAddBtn}
                  disabled={busy}
                  aria-label={`Add ${row.name} to my products`}
                  onClick={(e) => {
                    // The row itself opens the detail page; the button must not do both.
                    e.stopPropagation();
                    onAddReference(row);
                  }}
                >
                  <IconPlus size={12} aria-hidden />
                  {busy ? "Adding…" : "Add"}
                </button>
              );
            },
          }
        : rowMenuColumn<Product>(
            (row) =>
              canWrite
                ? [
                    { label: "Edit", onClick: () => onEdit(row) },
                    ...(canDelete
                      ? [
                          {
                            label: "Delete",
                            danger: true,
                            onClick: () => onDelete(row),
                          },
                        ]
                      : []),
                  ]
                : [],
            (row) => row.name,
          ),
    ],
    [
      addedReferenceIds,
      addingReferenceId,
      byId,
      canDelete,
      canWrite,
      onAddReference,
      onDelete,
      onEdit,
      scope,
      visibleColumns,
    ],
  );

  const columns = useMemo(
    () =>
      allColumnDefs.filter(
        (col) =>
          visibleColumns.has(col.key as ColumnKey) &&
          !(
            scope === "reference" &&
            ["barcode", "sellingPrice", "stock"].includes(col.key)
          ),
      ),
    [allColumnDefs, scope, visibleColumns],
  );

  return (
    <DataTable<Product>
      columns={columns}
      data={products}
      rowKey={(r) => r.id}
      loading={loading}
      page={page}
      pageSize={PAGE_SIZE}
      total={total}
      onPageChange={onPageChange}
      sortKey={sortBy}
      sortDir={sortDir}
      onSort={onSort}
      onRowClick={onRowClick}
      selectedKeys={selectedIds}
      onSelectionChange={onSelectionChange}
      variant="list"
      fixedLayout
      minTableWidth={visibleColumns.size > 7 ? "1280px" : "960px"}
      emptyTitle={
        scope === "reference"
          ? "No reference products found"
          : emptyActions
            ? "No products yet"
            : "No products match"
      }
      emptyDescription={
        scope === "reference"
          ? "Import the NMRA register to search every medicine registered in Sri Lanka, then add the ones you sell."
          : emptyActions
            ? "Add a product, or pick one from the NMRA register."
            : "Try a shorter name, or clear the filters."
      }
      emptyIcon={<IconPackage size={42} />}
      emptyActions={scope === "reference" ? undefined : emptyActions}
    />
  );
}

/** One badge for how the product may be sold: OTC, Rx · II B, Controlled · III. */
export function ScheduleBadge({
  row,
}: {
  row: Pick<Product, "isControlled" | "requiresPrescription" | "schedule">;
}) {
  const info = scheduleBadge(row);
  const tone =
    info.kind === "controlled"
      ? cells.scheduleControlled
      : info.kind === "rx"
        ? cells.scheduleRx
        : cells.scheduleOtc;
  return (
    <span className={`${cells.schedule} ${tone}`} title={info.description}>
      {info.label}
    </span>
  );
}

/** Stock as a number with a short note. Only zero and low are coloured, and both say so in words. */
export function StockCell({
  row,
}: {
  row: Pick<
    Product,
    "qtyOnHand" | "stockStatus" | "reorderLevel" | "reorderGap"
  >;
}) {
  const info = stockCell(row);
  if (info.qty === null) {
    return (
      <span className={cells.muted} title={info.description}>
        —
      </span>
    );
  }
  const tone =
    info.tone === "out"
      ? cells.stockOut
      : info.tone === "low"
        ? cells.stockLow
        : "";
  return (
    <span
      className={`${cells.stock}${tone ? ` ${tone}` : ""}`}
      title={info.description}
    >
      <span className={cells.stockQty}>{info.qty.toLocaleString(DISPLAY_LOCALE)}</span>
      {info.note ? <span className={cells.stockNote}>{info.note}</span> : null}
    </span>
  );
}

function PriceCell({ row }: { row: Product }) {
  const info = priceCell(row);
  return (
    <span className={`${cells.price}${info.warn && info.price ? ` ${cells.priceWarn}` : ""}`}>
      {info.price ? <span className={cells.stockQty}>{info.price}</span> : <span className={cells.missing}>No price yet</span>}
      {info.note ? <span className={cells.stockNote}>{info.note}</span> : null}
    </span>
  );
}
