"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { IconPackage } from "@/components/icons";
import { DataTable, RowMenu, type Column, type SortDir } from "@/components/ui";
import { PAGE_SIZE } from "../constants";
import css from "../inventory.module.css";
import { PendingOfflineNote } from "./pending-offline";
import {
  expiryCell,
  heldLine,
  levelLine,
  levelPercent,
  nextStep,
  otherBranchesCell,
  productSubline,
  unitWord,
} from "../stock-row-display";
import type { StockRow } from "../types";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";

export type StockSortKey = "name" | "available" | "onHand";

type StockTableProps = {
  rows: StockRow[];
  loading: boolean;
  page: number;
  total: number;
  sortKey: StockSortKey;
  sortDir: SortDir;
  canAdjust: boolean;
  /** May raise a purchase order: "Add to order" is offered on short rows. */
  canOrder?: boolean;
  /** The user can see another branch's stock (works at more than one, or owns the business). */
  showOtherBranches?: boolean;
  /** May ask another branch for stock: "Request transfer" leads on short rows others can help with. */
  canRequest?: boolean;
  /** Open requests this branch made, product id → the branch asked. */
  askedByProduct?: ReadonlyMap<string, string>;
  onRequest?: (row: StockRow) => void;
  onSort: (key: StockSortKey, dir: SortDir | null) => void;
  onPageChange: (page: number) => void;
  onOpen: (row: StockRow) => void;
  onAdjust: (row: StockRow) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  /** OB1 E1: ways to fill an empty list, shown under the empty message. */
  emptyActions?: ReactNode;
};

export function StockTable({
  rows,
  loading,
  page,
  total,
  sortKey,
  sortDir,
  canAdjust,
  canOrder = false,
  showOtherBranches = true,
  canRequest = false,
  askedByProduct,
  onRequest,
  onSort,
  onPageChange,
  onOpen,
  onAdjust,
  emptyTitle = "No stock rows match this view",
  emptyDescription = "Try another filter or search",
  emptyActions,
}: StockTableProps) {
  const router = useRouter();

  const columns: Column<StockRow>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Product",
        sortable: true,
        render: (row) => (
          <div>
            <button
              type="button"
              className={css.rowTitleButton}
              onClick={(event) => {
                event.stopPropagation();
                onOpen(row);
              }}
            >
              {row.product.name}
            </button>
            <div className={css.productMeta}>{productSubline(row.product)}</div>
          </div>
        ),
      },
      {
        key: "available",
        header: "Can sell",
        sortable: true,
        width: "120px",
        align: "right",
        render: (row) => (
          <span className={css.qtyStack}>
            <span>
              <span
                className={`${css.canSell} ${
                  row.stockStatus === "out" ? css.canSellOut : row.stockStatus === "low" ? css.canSellLow : ""
                }`}
              >
                {row.availableQty > 0 ? row.availableQty.toLocaleString(DISPLAY_LOCALE) : "Out"}
              </span>
              {row.availableQty > 0 ? (
                <span className={css.productMeta}> {unitWord(row.product.unit, row.availableQty)}</span>
              ) : null}
            </span>
            <PendingOfflineNote qty={row.pendingOfflineQty} />
          </span>
        ),
      },
      {
        key: "level",
        header: "Level",
        width: "170px",
        render: (row) => (
          <div>
            <div className={css.levelTrack} aria-hidden="true">
              <div
                className={`${css.levelFill} ${
                  row.stockStatus === "out" ? css.levelOut : row.stockStatus === "low" ? css.levelLow : ""
                }`}
                style={{ width: `${levelPercent(row.availableQty, row.product.reorderLevel)}%` }}
              />
            </div>
            <div className={css.productMeta}>{levelLine(row)}</div>
          </div>
        ),
      },
      {
        key: "held",
        header: "Held back",
        width: "150px",
        render: (row) => <span className={css.cellText}>{heldLine(row) ?? "—"}</span>,
      },
      {
        key: "expiry",
        header: "Nearest expiry",
        width: "150px",
        render: (row) => {
          const cell = expiryCell(row);
          return (
            <div>
              <span
                className={
                  cell.tone === "late" ? css.expiryLate : cell.tone === "soon" ? css.expirySoon : css.cellText
                }
              >
                {cell.text}
              </span>
              {cell.batches ? <div className={css.productMeta}>{cell.batches}</div> : null}
            </div>
          );
        },
      },
      ...(showOtherBranches
        ? [
            {
              key: "other",
              header: "Other branches",
              width: "150px",
              render: (row: StockRow) => {
                const cell = otherBranchesCell(row);
                return (
                  <div>
                    <div className={`${css.cellText} ${css.oneLine}`} title={cell.name}>
                      {cell.name}
                    </div>
                    {cell.detail ? <div className={css.productMeta}>{cell.detail}</div> : null}
                  </div>
                );
              },
            },
          ]
        : []),
      {
        key: "actions",
        header: "Next step",
        width: "170px",
        align: "right",
        render: (row) => {
          const step = nextStep(row, {
            canOrder,
            canRequest: canRequest && showOtherBranches && !!onRequest,
            askedBranch: askedByProduct?.get(row.productId) ?? null,
          });
          const canAsk =
            canRequest && showOtherBranches && !!onRequest && !askedByProduct?.has(row.productId) &&
            (row.otherBranches ?? []).some((b) => b.available > 0);
          return (
            <div className={css.nextStepCell}>
              {step && "request" in step ? (
                <button
                  type="button"
                  className={css.nextStepLink}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRequest?.(row);
                  }}
                >
                  {step.label}
                </button>
              ) : step && "asked" in step ? (
                <span className={css.nextStepNote}>{step.label}</span>
              ) : step ? (
                <Link
                  href={step.href}
                  className={css.nextStepLink}
                  onClick={(event) => event.stopPropagation()}
                >
                  {step.label}
                </Link>
              ) : null}
              <RowMenu
                label={row.product.name}
                actions={[
                  { label: "Stock details", onClick: () => onOpen(row) },
                  {
                    label: "Batches",
                    onClick: () => router.push(`/inventory/batches?productId=${row.productId}`),
                  },
                  {
                    label: "Movement history",
                    onClick: () => router.push(`/inventory/movements?productId=${row.productId}`),
                  },
                  ...(canAsk ? [{ label: "Request transfer", onClick: () => onRequest?.(row) }] : []),
                  ...(canAdjust
                    ? [{ label: "Adjust stock", onClick: () => onAdjust(row), separated: true }]
                    : []),
                ]}
              />
            </div>
          );
        },
      },
    ],
    [askedByProduct, canAdjust, canOrder, canRequest, onAdjust, onOpen, onRequest, router, showOtherBranches],
  );

  return (
    <DataTable<StockRow>
      columns={columns}
      data={rows}
      rowKey={(r) => r.productId}
      loading={loading}
      page={page}
      pageSize={PAGE_SIZE}
      total={total}
      onPageChange={onPageChange}
      sortKey={sortKey === "name" && sortDir === "asc" ? undefined : sortKey}
      sortDir={sortDir}
      onSort={(key, dir) => onSort(key as StockSortKey, dir)}
      onRowClick={onOpen}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyActions={emptyActions}
      emptyIcon={<IconPackage size={48} />}
      compact
      className={css.stockOverviewTable}
      noHorizontalScroll
    />
  );
}

