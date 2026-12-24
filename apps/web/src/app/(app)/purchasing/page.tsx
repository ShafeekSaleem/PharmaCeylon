"use client";

import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Suspense, useEffect, useMemo, useState } from "react";
import { branchDateKey } from "@/lib/branch-date";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import {
  IconClipboardList,
  IconDownload,
  IconPlus,
  IconSearch,
  IconUpload,
} from "@/components/icons";
import { ProductContextBanner } from "@/components/product-context-banner";
import {
  ActionButton,
  DataTable,
  PageHeader,
  StartTiles,
  usePracticeExampleTile,
  type Column,
} from "@/components/ui";
import { apiJson, fetchTenantBranches, type TenantBranch } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import { PurchasingSubnav } from "./components/purchasing-subnav";
import { ReorderSuggestionsModal } from "./components/reorder-suggestions-modal";
import { usePurchasingAccess } from "./hooks/use-purchasing-access";
import { CreatePoModal } from "./components/create-po-modal";
import { PoDetailModal } from "./components/po-detail-modal";
import { SUMMARY_PERIOD_OPTIONS } from "./constants";
import { usePurchaseOrders } from "./hooks/use-purchase-orders";
import css from "./purchasing.module.css";
import {
  lateLine,
  madeLine,
  rowStageLabel,
  matchesStageFilter,
  periodTotals,
  poNextStep,
  poStage,
  receivedLine,
  stageCounts,
  stageForFilter,
  stageLabel,
  worstLateSupplier,
} from "./po-stage";
import {
  PAGE_SIZE,
  type PoStatusFilter,
  type PurchaseOrderListItem,
  type ReorderSuggestions,
  type SummaryPeriod,
} from "./types";
import {
  displayPoStatus,
  formatDate,
  formatMoney,
  isDateInSummaryPeriod,
  poEstimatedValue,
  poLineCount,
  receivedPercent,
  resolveSummaryPeriod,
  todayIsoDate,
} from "./utils";

const ALLOWED_STATUS: PoStatusFilter[] = [
  "all",
  "overdue",
  "receivable",
  "closed",
  "draft",
  "pending_approval",
  "issued",
  "partially_received",
  "received",
  "cancelled",
  "short_closed",
];

/** What a stage filter is called in "Showing: …". */
function showingLabel(filter: PoStatusFilter): string {
  if (filter === "all") return "all stages";
  if (filter === "overdue") return "late orders";
  if (filter === "receivable") return "orders with the supplier";
  const stage = stageForFilter(filter);
  return stage ? stageLabel(stage).toLowerCase() : filter.replace(/_/g, " ");
}

/** Whole rupees for the header line: "LKR 1,071,199". */
function wholeMoney(value: number): string {
  return `LKR ${Math.round(value).toLocaleString(DISPLAY_LOCALE)}`;
}

function reorderLineCount(data: ReorderSuggestions): number {
  return data.suppliers.reduce((n, group) => n + group.items.length, 0) + data.unassigned.length;
}

function PurchasingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { branchId, setBranchId } = useAuth();
  const access = usePurchasingAccess();
  // An order commits the pharmacy to a price, so raising one takes the cost permission as well
  // as the purchasing one — the API refuses otherwise, and the button says so rather than
  // failing on submit.
  const canWrite = access.canManage && access.canViewCost;
  const blockedByCost = access.canManage && !access.canViewCost;
  const canCancel = access.canApprove;
  const canApprove = access.canApprove;
  const orders = usePurchaseOrders();
  const exampleTile = usePracticeExampleTile();

  const productId = searchParams.get("productId");
  const supplierIdParam = searchParams.get("supplierId");
  const action = searchParams.get("action");
  const poParam = searchParams.get("po");
  const heldParam = searchParams.get("held");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PoStatusFilter>("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [period, setPeriod] = useState<SummaryPeriod>("last_30_days");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestCount, setSuggestCount] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailStartInEdit, setDetailStartInEdit] = useState(false);
  const [branches, setBranches] = useState<TenantBranch[]>([]);

  useEffect(() => {
    if (action === "create-po" && canWrite) setCreateOpen(true);
    if (action === "suggest" && canWrite) setSuggestOpen(true);
  }, [action, canWrite]);

  useEffect(() => {
    const status = searchParams.get("status");
    if (status && ALLOWED_STATUS.includes(status as PoStatusFilter)) {
      setStatusFilter(status as PoStatusFilter);
    }
  }, [searchParams]);

  useEffect(() => {
    if (poParam) {
      setDetailStartInEdit(false);
      setDetailId(poParam);
    }
  }, [poParam]);

  useEffect(() => {
    let cancelled = false;
    fetchTenantBranches()
      .then((rows) => {
        if (!cancelled) setBranches(rows);
      })
      .catch(() => {
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // "What to order · N": the count of lines the reorder suggestions would put on an order.
  const [suggestVersion, setSuggestVersion] = useState(0);
  useEffect(() => {
    if (!canWrite || !branchId) {
      setSuggestCount(null);
      return;
    }
    let cancelled = false;
    apiJson<ReorderSuggestions>("/purchasing/reorder-suggestions")
      .then((data) => {
        if (!cancelled) setSuggestCount(reorderLineCount(data));
      })
      .catch(() => {
        if (!cancelled) setSuggestCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canWrite, branchId, suggestVersion]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, supplierFilter, period, productId]);

  const branchOptions = useMemo(
    () => branches.map((b) => ({ value: b.id, label: b.name })),
    [branches],
  );

  const supplierOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of orders.rows) map.set(row.supplier.id, row.supplier.name);
    return [
      { value: "all", label: "All suppliers" },
      ...[...map.entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([value, label]) => ({ value, label })),
    ];
  }, [orders.rows]);

  const periodLabel = useMemo(() => resolveSummaryPeriod(period).label, [period]);
  const inPeriod = useMemo(
    () => (row: PurchaseOrderListItem) => isDateInSummaryPeriod(row.createdAt, period),
    [period],
  );

  const totals = useMemo(() => periodTotals(orders.rows, inPeriod), [orders.rows, inPeriod]);
  const stages = useMemo(
    () => stageCounts(orders.rows, { canApprove, receivedLabel: periodLabel, inPeriod }),
    [orders.rows, canApprove, periodLabel, inPeriod],
  );
  const lateSupplier = useMemo(() => worstLateSupplier(orders.rows), [orders.rows]);
  const activeStage = stageForFilter(statusFilter);

  const expectedToday = searchParams.get("expected") === "today";
  const branchToday = branchDateKey(branches.find(({ id }) => id === branchId)?.timezone);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.rows.filter((row) => {
      if (!matchesStageFilter(row, statusFilter, inPeriod)) return false;
      if (expectedToday && row.expectedOn?.slice(0, 10) !== branchToday) return false;
      if (supplierFilter !== "all" && row.supplier.id !== supplierFilter) return false;
      if (productId && !row.items.some((i) => i.productId === productId)) return false;
      if (!q) return true;
      return (
        row.poNumber.toLowerCase().includes(q) ||
        row.supplier.name.toLowerCase().includes(q) ||
        row.supplier.code.toLowerCase().includes(q) ||
        (row.supplierReference ?? "").toLowerCase().includes(q) ||
        row.items.some(
          (i) =>
            i.product.name.toLowerCase().includes(q) ||
            i.product.sku.toLowerCase().includes(q),
        )
      );
    });
  }, [orders.rows, search, statusFilter, supplierFilter, productId, inPeriod, expectedToday, branchToday]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  function toggleStage(next: PoStatusFilter) {
    setStatusFilter((s) => (s === next ? "all" : next));
  }

  function openOrder(id: string) {
    setDetailStartInEdit(false);
    setDetailId(id);
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setSupplierFilter("all");
    setPage(1);
    if (productId || action === "create-po" || searchParams.get("status") || expectedToday) {
      const next = new URLSearchParams(searchParams.toString());
      next.delete("productId");
      next.delete("action");
      next.delete("status");
      next.delete("expected");
      const qs = next.toString();
      router.replace(qs ? `/purchasing?${qs}` : "/purchasing");
    }
  }

  const filtersActive = expectedToday ||
    search.trim().length > 0 || statusFilter !== "all" || supplierFilter !== "all" || !!productId;

  function exportCsv() {
    const header = [
      "PO Number",
      "Supplier",
      "Stage",
      "Status",
      "Lines",
      "Qty",
      "Est Value",
      "Expected",
      "Created",
      "Received %",
    ];
    const rows = filtered.map((row) => [
      row.poNumber,
      row.supplier.name,
      rowStageLabel(row),
      displayPoStatus(row),
      String(row.items.length),
      String(poLineCount(row.items)),
      String(poEstimatedValue(row.items, row.shippingCharges).toFixed(2)),
      row.expectedOn ?? "",
      row.createdAt,
      String(receivedPercent(row)),
    ]);
    const csv = [header, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `purchase-orders-${todayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns: Column<PurchaseOrderListItem>[] = useMemo(
    () => [
      {
        key: "poNumber",
        header: "Order",
        getValue: (row) => row.poNumber,
        render: (row) => (
          <div className={css.cellStack}>
            <button type="button" className={css.orderNo} onClick={() => openOrder(row.id)}>
              {row.poNumber}
            </button>
            <span className={css.cellSub}>{madeLine(row)}</span>
          </div>
        ),
      },
      {
        key: "supplier",
        header: "Supplier",
        getValue: (row) => row.supplier.name,
        render: (row) => {
          const units = poLineCount(row.items);
          return (
            <div className={css.cellStack}>
              <span className={css.cellMain}>{row.supplier.name}</span>
              <span className={css.cellSub}>
                {row.items.length} line{row.items.length === 1 ? "" : "s"} · {units} unit
                {units === 1 ? "" : "s"}
              </span>
            </div>
          );
        },
      },
      {
        key: "value",
        header: "Value",
        align: "right",
        render: (row) => (
          <span className={css.cellValue}>
            {formatMoney(poEstimatedValue(row.items, row.shippingCharges))}
          </span>
        ),
      },
      {
        key: "stage",
        header: "Stage",
        render: (row) => <span className={css.cellStage}>{rowStageLabel(row)}</span>,
      },
      {
        key: "expectedOn",
        header: "Expected",
        render: (row) => {
          const line = lateLine(row);
          return (
            <div className={css.cellStack}>
              <span>{row.expectedOn ? formatDate(row.expectedOn) : "—"}</span>
              {line ? (
                <span className={line.late ? css.cellLate : css.cellSub}>{line.text}</span>
              ) : null}
            </div>
          );
        },
      },
      {
        key: "received",
        header: "Received",
        render: (row) => {
          const got = receivedLine(row);
          return (
            <div className={css.receivedCell}>
              <div className={css.progressTrack} aria-hidden>
                <div className={css.progressFill} style={{ width: `${got.percent}%` }} />
              </div>
              <span className={css.cellSub}>
                {got.received} of {got.ordered}
              </span>
            </div>
          );
        },
      },
      {
        key: "next",
        header: "Next step",
        align: "right",
        render: (row) => {
          const step = poNextStep(row, { canWrite, canApprove });
          if (step.kind === "supplier") {
            return (
              <Link href={`/suppliers?supplier=${step.supplierId}`} className={css.nextLink}>
                {step.label}
              </Link>
            );
          }
          if (step.kind === "note") {
            // Posting a delivery is counter work: the web says where it waits, not a button.
            return <span className={css.nextNote}>{step.label}</span>;
          }
          if (step.kind === "delivery") {
            const href = step.heldDeliveryId
              ? `/purchasing?po=${row.id}&held=${step.heldDeliveryId}`
              : `/purchasing?po=${row.id}`;
            return (
              <Link href={href} className={css.nextLink}>
                {step.label}
              </Link>
            );
          }
          return (
            <button type="button" className={css.nextLink} onClick={() => openOrder(row.id)}>
              {step.label}
            </button>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canWrite, canApprove],
  );

  function clearPoParam() {
    if (!searchParams.get("po")) return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("po");
    next.delete("held");
    const qs = next.toString();
    router.replace(qs ? `/purchasing?${qs}` : "/purchasing");
  }

  function clearCreateAction() {
    if (action !== "create-po" && !productId) return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("action");
    next.delete("supplierId");
    const qs = next.toString();
    router.replace(qs ? `/purchasing?${qs}` : "/purchasing");
  }

  const headerLead = access.canViewCost
    ? `${periodLabel} · ordered ${wholeMoney(totals.ordered)} · received ${wholeMoney(
        totals.received,
      )} · still on order ${wholeMoney(totals.onOrder)}`
    : `${periodLabel} · ${totals.count} order${totals.count === 1 ? "" : "s"} raised`;

  return (
    <div className={css.page}>
      <ProductContextBanner />

      <PageHeader
        subtitleOnly
        floatingActions
        description={
          orders.hasBranch ? (
            <>
              {headerLead} ·{" "}
              <Link href="/inventory/movements?category=purchases">Purchase movements</Link>
              {lateSupplier ? (
                <span className={css.headerAlert}>
                  Supplier alert: {lateSupplier.name} has {lateSupplier.late} late order
                  {lateSupplier.late === 1 ? "" : "s"} ·{" "}
                  <Link href={`/suppliers?supplier=${lateSupplier.id}`}>See supplier</Link>
                </span>
              ) : null}
            </>
          ) : (
            "Order stock from suppliers, follow each order until it is booked in at the counter."
          )
        }
        actions={
          canWrite ? (
            <>
              <ActionButton variant="secondary" onClick={() => setSuggestOpen(true)}>
                {suggestCount != null ? `What to order · ${suggestCount}` : "What to order"}
              </ActionButton>
              <ActionButton icon={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
                New order
              </ActionButton>
            </>
          ) : blockedByCost ? (
            <span data-tooltip="An order sets what the pharmacy agrees to pay, so raising one needs permission to see costs. Ask an owner or manager.">
              <ActionButton icon={<IconPlus size={16} />} disabled>
                New order
              </ActionButton>
            </span>
          ) : null
        }
      />

      <PurchasingSubnav />

      {!orders.hasBranch && (
        <div className={css.branchNotice}>
          Select a branch in the header to manage purchase orders for that location.
        </div>
      )}

      {orders.hasBranch && (
        <>
          <div role="group" aria-label="Order stage" className={css.stageGrid}>
            {stages.map((s) => {
              const active = activeStage === s.stage;
              return (
                <button
                  key={s.stage}
                  type="button"
                  className={`${css.stageCell}${active ? ` ${css.stageCellActive}` : ""}`}
                  aria-pressed={active}
                  onClick={() => toggleStage(s.filter)}
                >
                  <span className={css.stageCount}>{s.count}</span>
                  <span className={css.stageName}>{s.label}</span>
                  <span
                    className={`${css.stageNote}${
                      s.tone === "late" ? ` ${css.stageNoteLate}` : s.tone === "warn" ? ` ${css.stageNoteWarn}` : ""
                    }`}
                  >
                    {s.note || " "}
                  </span>
                </button>
              );
            })}
          </div>

          <section aria-label="Orders" className={css.ordersCard}>
            <div className={css.ordersToolbar}>
              <div className={css.searchWrap}>
                <IconSearch size={15} className={css.searchIcon} />
                <input
                  type="search"
                  aria-label="Search orders"
                  className={css.searchInput}
                  placeholder="PO number or supplier"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <InventoryFilterSelect
                label="Supplier"
                value={supplierFilter}
                options={supplierOptions}
                onChange={setSupplierFilter}
              />
              <InventoryFilterSelect
                label="Branch"
                value={branchId ?? ""}
                defaultValue={branchId ?? ""}
                options={
                  branchOptions.length
                    ? branchOptions
                    : [{ value: branchId ?? "", label: "Current branch" }]
                }
                onChange={(value) => setBranchId(value)}
              />
              <InventoryFilterSelect
                label="Period"
                value={period}
                defaultValue="last_30_days"
                options={SUMMARY_PERIOD_OPTIONS}
                onChange={(value) => setPeriod(value as SummaryPeriod)}
              />
              <div className={css.toolbarSpacer} />
              <span className={css.showing} aria-live="polite">
                Showing: {showingLabel(statusFilter)}{expectedToday ? " · Due today" : ""} · {filtered.length} order
                {filtered.length === 1 ? "" : "s"}
              </span>
              {filtersActive ? (
                <button type="button" className={css.clearLink} onClick={clearFilters}>
                  Clear filters
                </button>
              ) : null}
              <button type="button" className={css.actionBtn} onClick={exportCsv}>
                <IconDownload size={14} />
                Export
              </button>
            </div>

            {orders.error && <Alert variant="error">{orders.error}</Alert>}

            <DataTable
              columns={columns}
              data={paged}
              rowKey={(r) => r.id}
              loading={orders.loading}
              page={page}
              pageSize={PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
              emptyTitle={
                !orders.loading && orders.rows.length === 0 ? "No orders yet" : "No orders match"
              }
              emptyDescription={
                statusFilter === "all" && !filtersActive
                  ? canWrite
                    ? "Nothing is on order. Start a new order, or see what to order."
                    : "Nothing is on order. Ask a manager or inventory clerk to raise one."
                  : "Try another stage or period, or clear the filters."
              }
              emptyIcon={<IconClipboardList size={48} />}
              emptyActions={
                !orders.loading && orders.rows.length === 0 && canWrite ? (
                  <StartTiles
                    label="Ways to start ordering"
                    tiles={[
                      {
                        key: "order",
                        icon: <IconPlus size={20} />,
                        title: "Start an order",
                        description: "Pick a supplier and add what you need",
                        onClick: () => setCreateOpen(true),
                      },
                      {
                        key: "suggest",
                        icon: <IconClipboardList size={20} />,
                        title: "See what to order",
                        description: "Products at or below their reorder level",
                        onClick: () => setSuggestOpen(true),
                      },
                      {
                        key: "suppliers",
                        icon: <IconUpload size={20} />,
                        title: "Bring your suppliers across",
                        description: "Import them, with what you owe",
                        href: "/suppliers/import",
                      },
                      ...exampleTile,
                    ]}
                  />
                ) : undefined
              }
              compact
            />
          </section>
        </>
      )}

      <ReorderSuggestionsModal
        open={suggestOpen}
        canViewCost={access.canViewCost}
        onClose={() => setSuggestOpen(false)}
        onCreated={() => {
          setSuggestOpen(false);
          setSuggestVersion((v) => v + 1);
          void orders.reload();
        }}
      />

      <CreatePoModal
        open={createOpen}
        initialProductId={productId}
        initialSupplierId={supplierIdParam}
        onClose={() => {
          setCreateOpen(false);
          clearCreateAction();
        }}
        onCreated={() => {
          void orders.reload();
        }}
      />

      <PoDetailModal
        poId={detailId}
        canWrite={canWrite}
        canReceiveGoods={access.canReceive}
        canCancelPo={canCancel}
        canApprovePo={canApprove}
        startInEdit={detailStartInEdit}
        reviewHeldId={heldParam}
        onClose={() => {
          setDetailId(null);
          setDetailStartInEdit(false);
          clearPoParam();
        }}
        onChanged={() => void orders.reload()}
      />
    </div>
  );
}

export default function PurchasingPage() {
  return (
    <Suspense fallback={<div className={css.loading}>Loading purchasing…</div>}>
      <PurchasingContent />
    </Suspense>
  );
}
