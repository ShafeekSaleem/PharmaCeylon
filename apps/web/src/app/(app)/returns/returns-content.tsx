"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import {
  IconAlertTriangle,
  IconBell,
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconClipboardList,
  IconDownload,
  IconEye,
  IconFileText,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTruck,
  IconX,
} from "@/components/icons";
import { ProductContextBanner } from "@/components/product-context-banner";
import {
  ActionButton,
  ActiveFilterBanner,
  DataTable,
  DateRangeField,
  PageHeader,
  StatCard,
  StatusBadge,
  type Column,
  type FilterPill,
} from "@/components/ui";
import { apiJson, fetchTenantBranches, type TenantBranch } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import inventoryCss from "../inventory/inventory.module.css";
import layoutCss from "../purchasing/purchasing.module.css";
import { CreateReturnModal } from "./components/create-return-modal";
import { ReturnDetailModal } from "./components/return-detail-modal";
import { STATUS_OPTIONS, SUMMARY_PERIOD_OPTIONS, TYPE_OPTIONS } from "./constants";
import { useReturns } from "./hooks/use-returns";
import rcss from "./returns.module.css";
import {
  PAGE_SIZE,
  type GoodsReturnStatusFilter,
  type GoodsReturnTypeFilter,
  type ReturnListItem,
  type SummaryPeriod,
} from "./types";
import {
  displayStatus,
  displayStatusLabel,
  formatDate,
  formatMoney,
  formatReturnNo,
  hasReturnWriteAccess,
  parseDateOnlyLocal,
  periodSummaryFromReturns,
  resolveSummaryPeriod,
  returnLineCount,
  returnPartyLabel,
  startOfMonthIso,
  todayIsoDate,
} from "./utils";

type ReturnsContentProps = {
  /**
   * Show one kind of return only. Purchasing's Supplier returns tab pins this to `supplier`, so
   * sending stock back to a vendor lives with the orders, deliveries and invoices it belongs to.
   * The Returns page itself stays unpinned until customer returns move into POS refunds.
   */
  lockedType?: "customer" | "supplier";
  /** Rendered under the page header — the Purchasing tab strip, when pinned there. */
  subnav?: ReactNode;
};

export function ReturnsContent({ lockedType, subnav }: ReturnsContentProps = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, branchId } = useAuth();
  const canWrite = hasReturnWriteAccess(user, branchId);
  const returns = useReturns();
  // Everything below reads this, so a pinned view never counts the other kind of return.
  const typedRows = useMemo(
    () => (lockedType ? returns.rows.filter((row) => row.type === lockedType) : returns.rows),
    [returns.rows, lockedType],
  );

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<GoodsReturnStatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<GoodsReturnTypeFilter>(lockedType ?? "all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [summaryPeriod, setSummaryPeriod] = useState<SummaryPeriod>("this_month");
  const [createOpen, setCreateOpen] = useState(false);
  const [detailReturn, setDetailReturn] = useState<ReturnListItem | null>(null);
  const [branches, setBranches] = useState<TenantBranch[]>([]);

  const productId = searchParams.get("productId");
  const statusParam = searchParams.get("status");
  const returnParam = searchParams.get("return");
  // `?grn=…&damaged=1` — "Return to supplier" from a delivery opens the form on it.
  const grnParam = searchParams.get("grn");
  const damagedParam = searchParams.get("damaged") === "1";
  // `?new=1&supplier=…` — "New return" from a supplier's window opens the form on that supplier.
  const newParam = searchParams.get("new") === "1";
  const supplierParam = searchParams.get("supplier");

  useEffect(() => {
    if (grnParam || newParam) setCreateOpen(true);
  }, [grnParam, newParam]);

  useEffect(() => {
    if (!returnParam) return;
    let cancelled = false;
    apiJson<ReturnListItem>(`/returns/${returnParam}`)
      .then((r) => {
        if (!cancelled) setDetailReturn(r);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [returnParam]);

  function clearReturnParam() {
    if (!searchParams.get("return")) return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("return");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  }

  useEffect(() => {
    if (!statusParam) return;
    const allowed: GoodsReturnStatusFilter[] = [
      "all",
      "draft",
      "pending_approval",
      "awaiting_logistics",
      "in_review",
      "completed",
      "rejected",
      "cancelled",
    ];
    if (allowed.includes(statusParam as GoodsReturnStatusFilter)) {
      setStatusFilter(statusParam as GoodsReturnStatusFilter);
    }
  }, [statusParam]);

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

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, typeFilter, branchFilter, dateFrom, dateTo, productId]);

  const branchOptions = useMemo(
    () => [
      { value: "all", label: "All branches" },
      ...branches.map((b) => ({ value: b.id, label: b.name })),
    ],
    [branches],
  );

  const summary = useMemo(() => {
    const counts = {
      draft: 0,
      pending_approval: 0,
      awaiting_logistics: 0,
      in_review: 0,
      completed: 0,
      rejected: 0,
    };
    for (const row of typedRows) {
      if (row.status in counts) {
        counts[row.status as keyof typeof counts] += 1;
      }
    }
    return counts;
  }, [typedRows]);

  const periodStats = useMemo(
    () => periodSummaryFromReturns(typedRows, summaryPeriod),
    [typedRows, summaryPeriod],
  );

  const summaryPeriodLabel = useMemo(
    () => resolveSummaryPeriod(summaryPeriod).label,
    [summaryPeriod],
  );

  const alerts = useMemo(() => {
    const pendingApproval = typedRows.filter((r) => r.status === "pending_approval").length;
    const awaiting = typedRows.filter((r) => r.status === "awaiting_logistics").length;
    const inReview = typedRows.filter((r) => r.status === "in_review").length;
    const drafts = typedRows.filter((r) => r.status === "draft").length;
    return [
      {
        key: "approval",
        label: "Pending approval",
        hint: "Needs manager sign-off",
        count: pendingApproval,
        tone: "warning" as const,
        filter: "pending_approval" as GoodsReturnStatusFilter,
      },
      {
        key: "logistics",
        label: "Awaiting pickup/dispatch",
        hint: "Logistics step pending",
        count: awaiting,
        tone: "info" as const,
        filter: "awaiting_logistics" as GoodsReturnStatusFilter,
      },
      {
        key: "review",
        label: "In review",
        hint: "Ready to complete",
        count: inReview,
        tone: "info" as const,
        filter: "in_review" as GoodsReturnStatusFilter,
      },
      {
        key: "draft",
        label: "Draft returns",
        hint: "Not yet submitted",
        count: drafts,
        tone: "info" as const,
        filter: "draft" as GoodsReturnStatusFilter,
      },
    ].filter((a) => a.count > 0);
  }, [typedRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return typedRows.filter((row) => {
      if (productId && !row.items.some((i) => i.product.id === productId)) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (typeFilter !== "all" && row.type !== typeFilter) return false;
      if (branchFilter !== "all" && row.branchId !== branchFilter) return false;
      if (dateFrom) {
        const from = parseDateOnlyLocal(dateFrom);
        const created = new Date(row.createdAt);
        if (from && created < from) return false;
      }
      if (dateTo) {
        const to = parseDateOnlyLocal(dateTo);
        if (to) {
          to.setHours(23, 59, 59, 999);
          const created = new Date(row.createdAt);
          if (created > to) return false;
        }
      }
      if (!q) return true;
      const hay = [
        formatReturnNo(row),
        row.type,
        returnPartyLabel(row),
        row.reason ?? "",
        row.notes ?? "",
        row.requester.fullName,
        row.supplier?.name ?? "",
        row.customerName ?? "",
        row.sale?.invoiceNo ?? "",
        ...row.items.map((i) => `${i.product.sku} ${i.product.name}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [
    typedRows,
    search,
    statusFilter,
    typeFilter,
    branchFilter,
    dateFrom,
    dateTo,
    productId,
  ]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const isThisMonthPreset = dateFrom === startOfMonthIso() && dateTo === todayIsoDate();

  function toggleStatus(next: GoodsReturnStatusFilter) {
    setStatusFilter((cur) => (cur === next ? "all" : next));
  }

  function toggleThisMonth() {
    if (isThisMonthPreset) {
      setDateFrom("");
      setDateTo("");
    } else {
      setDateFrom(startOfMonthIso());
      setDateTo(todayIsoDate());
    }
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
    setBranchFilter("all");
    setDateFrom("");
    setDateTo("");
    setPage(1);
    if (productId) {
      const next = new URLSearchParams(searchParams.toString());
      next.delete("productId");
      const qs = next.toString();
      router.replace(qs ? `/returns?${qs}` : "/returns");
    }
  }

  const filtersActive =
    search.trim().length > 0 ||
    statusFilter !== "all" ||
    (!lockedType && typeFilter !== "all") ||
    branchFilter !== "all" ||
    !!dateFrom ||
    !!dateTo ||
    !!productId;

  const activeFilterPills: FilterPill[] = [
    ...(statusFilter !== "all"
      ? [{ key: "status", label: STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label ?? statusFilter }]
      : []),
    ...(!lockedType && typeFilter !== "all"
      ? [{ key: "type", label: TYPE_OPTIONS.find((o) => o.value === typeFilter)?.label ?? typeFilter }]
      : []),
    ...(branchFilter !== "all"
      ? [
          {
            key: "branch",
            label: `Branch: ${branchOptions.find((o) => o.value === branchFilter)?.label ?? "Selected"}`,
          },
        ]
      : []),
    ...(dateFrom || dateTo
      ? [
          {
            key: "date",
            label: `Date: ${dateFrom ? formatDate(dateFrom) : "…"} – ${dateTo ? formatDate(dateTo) : "…"}`,
          },
        ]
      : []),
  ];

  function exportCsv() {
    const header = [
      "Return No",
      "Type",
      "Party",
      "Reason",
      "Status",
      "Items",
      "Qty",
      "Amount",
      "Requested",
      "Updated",
      "Requested by",
    ];
    const lines = filtered.map((row) => [
      formatReturnNo(row),
      row.type,
      returnPartyLabel(row),
      row.reason ?? "",
      row.status,
      String(row.items.length),
      String(returnLineCount(row.items)),
      String(row.amount),
      row.createdAt,
      row.updatedAt,
      row.requester.fullName,
    ]);
    const csv = [header, ...lines]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "returns-export.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns: Column<ReturnListItem>[] = useMemo(
    () => [
      {
        key: "returnNo",
        header: "Return no.",
        render: (row) => (
          <button
            type="button"
            className={rcss.returnNo}
            onClick={() => setDetailReturn(row)}
          >
            {formatReturnNo(row)}
          </button>
        ),
      },
      {
        key: "type",
        header: "Type",
        render: (row) => (
          <span
            className={`${rcss.typeTag} ${
              row.type === "customer" ? rcss.typeTagCustomer : rcss.typeTagSupplier
            }`}
          >
            {row.type === "customer" ? "Customer" : "Supplier"}
          </span>
        ),
      },
      {
        key: "party",
        header: "From / customer / supplier",
        render: (row) => (
          <div className={rcss.partyCell}>
            <span className={rcss.partyName}>{returnPartyLabel(row)}</span>
            {row.type === "customer" && row.sale?.invoiceNo ? (
              <span className={rcss.partyMeta}>{row.sale.invoiceNo}</span>
            ) : null}
            {row.type === "supplier" && row.supplier?.code ? (
              <span className={rcss.partyMeta}>{row.supplier.code}</span>
            ) : null}
          </div>
        ),
      },
      {
        key: "reason",
        header: "Reason",
        render: (row) => (
          <span className={layoutCss.muted}>{row.reason?.trim() || "—"}</span>
        ),
      },
      {
        key: "status",
        header: "Status",
        render: (row) => (
          <StatusBadge
            status={displayStatus(row)}
            label={displayStatusLabel(row.status, row.type)}
          />
        ),
      },
      {
        key: "items",
        header: "Items / qty",
        render: (row) => (
          <span className={layoutCss.muted}>
            {row.items.length} item{row.items.length === 1 ? "" : "s"} ·{" "}
            {returnLineCount(row.items)} units
          </span>
        ),
      },
      {
        key: "amount",
        header: "Amount",
        render: (row) => <span>{formatMoney(row.amount)}</span>,
      },
      {
        key: "requested",
        header: "Requested",
        render: (row) => (
          <div className={rcss.dateStack}>
            <span>{formatDate(row.createdAt)}</span>
            <span className={layoutCss.muted}>{row.requester.fullName}</span>
          </div>
        ),
      },
      {
        key: "updated",
        header: "Processed / updated",
        render: (row) => (
          <div className={rcss.dateStack}>
            <span>{formatDate(row.updatedAt)}</span>
            <span className={layoutCss.muted}>
              {row.processor?.fullName ?? row.approver?.fullName ?? "—"}
            </span>
          </div>
        ),
      },
      {
        key: "actions",
        header: "Actions",
        width: "64px",
        align: "right",
        render: (row) => (
          <div className={layoutCss.actionsCell}>
            <button
              type="button"
              className={`${layoutCss.actionIcon} ${layoutCss.actionIconView}`}
              onClick={() => setDetailReturn(row)}
              aria-label={`View ${formatReturnNo(row)}`}
              data-tooltip="View return"
            >
              <IconEye size={17} />
            </button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className={layoutCss.page}>
      <ProductContextBanner />

      <PageHeader
        subtitleOnly
        floatingActions
        description={
          lockedType === "supplier"
            ? "Stock sent back to suppliers — expired, damaged or recalled — and the debit note each one raises against what you owe them."
            : "Create customer and supplier returns, approve them, handle pickup/dispatch, and complete stock adjustments."
        }
        actions={
          canWrite ? (
            <ActionButton
              icon={<IconPlus size={16} />}
              tooltip={
                lockedType === "supplier"
                  ? "Send stock back to a supplier"
                  : "Create a customer or supplier return"
              }
              onClick={() => setCreateOpen(true)}
            >
              {lockedType === "supplier" ? "New supplier return" : "New return"}
            </ActionButton>
          ) : null
        }
      />

      {subnav}

      {!returns.hasBranch && (
        <div className={layoutCss.branchNotice}>
          Select a branch in the header to view returns for that location.
        </div>
      )}

      {returns.hasBranch && (
        <div className={layoutCss.dashboard}>
          <div className={layoutCss.mainCol}>
            <div className={layoutCss.kpiRow}>
              <StatCard size="sm"
                title="Draft"
                value={summary.draft}
                subtitle="Not submitted"
                icon={<IconFileText size={16} />}
                iconTone="info"
                active={statusFilter === "draft"}
                onClick={() => toggleStatus("draft")}
              />
              <StatCard size="sm"
                title="Pending approval"
                value={summary.pending_approval}
                subtitle="Awaiting approval"
                icon={<IconBell size={16} />}
                iconTone="warning"
                active={statusFilter === "pending_approval"}
                onClick={() => toggleStatus("pending_approval")}
              />
              <StatCard size="sm"
                title="Awaiting logistics"
                value={summary.awaiting_logistics}
                subtitle="Logistics pending"
                icon={<IconTruck size={16} />}
                iconTone="info"
                active={statusFilter === "awaiting_logistics"}
                onClick={() => toggleStatus("awaiting_logistics")}
              />
              <StatCard size="sm"
                title="In review"
                value={summary.in_review}
                subtitle="Ready to complete"
                icon={<IconClipboardList size={16} />}
                iconTone="primary"
                active={statusFilter === "in_review"}
                onClick={() => toggleStatus("in_review")}
              />
              <StatCard size="sm"
                title="Completed"
                value={summary.completed}
                subtitle="Stock posted"
                icon={<IconCheck size={16} />}
                iconTone="success"
                active={statusFilter === "completed"}
                onClick={() => toggleStatus("completed")}
              />
              <StatCard size="sm"
                title="Rejected"
                value={summary.rejected}
                subtitle="Declined"
                icon={<IconX size={16} />}
                iconTone="danger"
                active={statusFilter === "rejected"}
                onClick={() => toggleStatus("rejected")}
              />
            </div>

            <div className={layoutCss.toolbar}>
              <div className={layoutCss.searchWrap}>
                <IconSearch size={15} className={layoutCss.searchIcon} />
                <input
                  type="search"
                  className={layoutCss.searchInput}
                  placeholder="Search return no., party, items…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {lockedType ? null : (
                <InventoryFilterSelect
                  label="Return type"
                  value={typeFilter}
                  options={[...TYPE_OPTIONS]}
                  onChange={(v) => setTypeFilter(v as GoodsReturnTypeFilter)}
                />
              )}
              <InventoryFilterSelect
                label="Status"
                value={statusFilter}
                options={[...STATUS_OPTIONS]}
                onChange={(v) => setStatusFilter(v as GoodsReturnStatusFilter)}
              />
              <InventoryFilterSelect
                label="Branch"
                value={branchFilter}
                options={branchOptions}
                onChange={setBranchFilter}
              />
              <DateRangeField
                label="Created date range"
                from={dateFrom}
                to={dateTo}
                onFromChange={setDateFrom}
                onToChange={setDateTo}
              />
              <button
                type="button"
                className={`${layoutCss.periodChip}${isThisMonthPreset ? ` ${layoutCss.periodChipActive}` : ""}`}
                onClick={toggleThisMonth}
                aria-pressed={isThisMonthPreset}
              >
                <IconCalendar size={13} />
                This month
              </button>
              <div className={layoutCss.toolbarSpacer} />
              <button
                type="button"
                className={layoutCss.actionBtn}
                onClick={exportCsv}
                data-tooltip="Download filtered returns as CSV"
              >
                <IconDownload size={14} />
                Export
              </button>
            </div>

            {returns.error && <Alert variant="error">{returns.error}</Alert>}

            <ActiveFilterBanner
              active={filtersActive}
              summary={`Filtered returns · ${filtered.length} return${filtered.length === 1 ? "" : "s"}`}
              pills={activeFilterPills}
              onClear={clearFilters}
              clearTooltip="Reset all return filters"
            />

            <DataTable
              columns={columns}
              data={paged}
              rowKey={(r) => r.id}
              loading={returns.loading}
              page={page}
              pageSize={PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
              emptyTitle="No returns match your filters"
              emptyDescription={
                canWrite
                  ? "Create a return for a customer refund or supplier credit"
                  : "Returns for this branch will appear here"
              }
              emptyIcon={<IconRefresh size={48} />}
              compact
            />
          </div>

          <aside className={layoutCss.sideCol}>
            <div className={layoutCss.sideCard}>
              <div className={inventoryCss.summaryHeader}>
                <h3 className={`${layoutCss.sideCardTitle} ${layoutCss.sideCardTitleFlush}`}>
                  Returns summary
                </h3>
                <InventoryFilterSelect
                  label="Period"
                  value={summaryPeriod}
                  defaultValue="this_month"
                  options={SUMMARY_PERIOD_OPTIONS}
                  onChange={(value) => setSummaryPeriod(value as SummaryPeriod)}
                />
              </div>
              <p className={layoutCss.periodLabel}>{summaryPeriodLabel}</p>
              <div className={layoutCss.summaryGrid}>
                <div className={layoutCss.summaryRow}>
                  <span>Total value</span>
                  <span className={layoutCss.summaryValue}>
                    {formatMoney(periodStats.totalValue)}
                  </span>
                </div>
                <div className={layoutCss.summaryRow}>
                  <span>Refunded (customer)</span>
                  <span className={layoutCss.summaryValue}>
                    {formatMoney(periodStats.refundedCustomer)}
                  </span>
                </div>
                <div className={layoutCss.summaryRow}>
                  <span>Supplier credits</span>
                  <span className={layoutCss.summaryValue}>
                    {formatMoney(periodStats.supplierCredits)}
                  </span>
                </div>
                <div className={`${layoutCss.summaryRow} ${layoutCss.summaryHighlight}`}>
                  <span>Net</span>
                  <span className={layoutCss.summaryValue}>
                    {formatMoney(periodStats.net)}
                  </span>
                </div>
              </div>
              <p className={layoutCss.fieldHint}>
                {periodStats.returnCount} return
                {periodStats.returnCount === 1 ? "" : "s"} in period
              </p>
              <Link href="/inventory/movements?category=returns" className={layoutCss.sideLink}>
                View return movements →
              </Link>
            </div>

            <div className={layoutCss.sideCard}>
              <h3 className={layoutCss.sideCardTitle}>Return alerts</h3>
              {alerts.length === 0 ? (
                <p className={layoutCss.fieldHint}>No return alerts right now.</p>
              ) : (
                <ul className={layoutCss.alertList}>
                  {alerts.map((alert) => (
                    <li key={alert.key}>
                      <button
                        type="button"
                        className={layoutCss.alertItem}
                        onClick={() => toggleStatus(alert.filter)}
                      >
                        <div className={layoutCss.alertItemLeft}>
                          <span
                            className={`${layoutCss.alertIcon} ${
                              alert.tone === "warning"
                                ? layoutCss.alertIconWarning
                                : layoutCss.alertIconInfo
                            }`}
                          >
                            <IconAlertTriangle size={12} />
                          </span>
                          <span>
                            <span className={layoutCss.alertText}>{alert.label}</span>
                            <span className={layoutCss.fieldHint} style={{ display: "block" }}>
                              {alert.hint}
                            </span>
                          </span>
                        </div>
                        <span className={layoutCss.alertCount}>{alert.count}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={layoutCss.sideCard}>
              <h3 className={layoutCss.sideCardTitle}>Quick actions</h3>
              <div className={rcss.quickActions}>
                {canWrite && (
                  <button
                    type="button"
                    className={rcss.quickAction}
                    onClick={() => setCreateOpen(true)}
                  >
                    <IconPlus size={15} />
                    <span>Create return</span>
                    <IconChevronRight size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className={rcss.quickAction}
                  onClick={() => toggleStatus("pending_approval")}
                >
                  <IconBell size={15} />
                  <span>Pending approvals</span>
                  <IconChevronRight size={14} />
                </button>
                <button
                  type="button"
                  className={rcss.quickAction}
                  onClick={() => toggleStatus("awaiting_logistics")}
                >
                  <IconRefresh size={15} />
                  <span>Awaiting logistics</span>
                  <IconChevronRight size={14} />
                </button>
                <Link href="/inventory" className={rcss.quickAction}>
                  <IconClipboardList size={15} />
                  <span>View inventory</span>
                  <IconChevronRight size={14} />
                </Link>
              </div>
            </div>
          </aside>
        </div>
      )}

      <CreateReturnModal
        open={createOpen}
        lockedType={lockedType}
        fromGoodsReceiptId={grnParam}
        damagedOnly={damagedParam}
        supplierPreset={supplierParam}
        onClose={() => {
          setCreateOpen(false);
          if (grnParam || newParam) {
            const next = new URLSearchParams(searchParams.toString());
            next.delete("grn");
            next.delete("damaged");
            next.delete("new");
            next.delete("supplier");
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname);
          }
        }}
        onCreated={() => void returns.reload()}
      />

      <ReturnDetailModal
        returnItem={detailReturn}
        branchId={branchId}
        user={user}
        onClose={() => {
          setDetailReturn(null);
          clearReturnParam();
        }}
        onChanged={() => void returns.reload()}
      />
    </div>
  );
}
