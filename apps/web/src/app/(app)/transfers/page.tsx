"use client";

import Link from "next/link";
import { DISPLAY_LOCALE, type StockRequestView } from "@pharmaceylon/shared";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import { IconDownload, IconPlus, IconSearch, IconTruck } from "@/components/icons";
import { ProductContextBanner } from "@/components/product-context-banner";
import { ActionButton, DataTable, PageHeader, type Column } from "@/components/ui";
import { apiJson, fetchTenantBranches, type TenantBranch } from "@/lib/auth-client";
import { useBranchRollout } from "@/lib/branch-rollout";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import layoutCss from "../purchasing/purchasing.module.css";
import { CreateTransferModal } from "./components/create-transfer-modal";
import { StockRequestsPanel } from "./components/stock-requests-panel";
import { TransferDetailModal } from "./components/transfer-detail-modal";
import { SUMMARY_PERIOD_OPTIONS } from "./constants";
import { useTransfers } from "./hooks/use-transfers";
import tcss from "./transfers.module.css";
import {
  matchesTransferFilter,
  requestedLine,
  routeLine,
  transferDirection,
  transferLateLine,
  transferNextStep,
  transferPeriodTotals,
  transferReceivedLine,
  transferStage,
  transferStageCounts,
  transferStageForFilter,
  transferStageLabel,
  type DirectionTab,
} from "./transfer-stage";
import { PAGE_SIZE, type SummaryPeriod, type TransferListItem, type TransferStatusFilter } from "./types";
import {
  canApproveTransfer,
  displayTransferStatus,
  formatDate,
  formatTransferNo,
  hasTransferWriteAccess,
  isDateInSummaryPeriod,
  isTransferOverdue,
  transferLineCount,
} from "./utils";

const ALLOWED_STATUS: TransferStatusFilter[] = [
  "all",
  "requested",
  "approved",
  "in_transit",
  "partially_received",
  "received",
  "overdue",
  "cancelled",
  "rejected",
];

const DIRECTION_TABS: ReadonlyArray<{ value: DirectionTab; label: string }> = [
  { value: "all", label: "All" },
  { value: "in", label: "Coming in" },
  { value: "out", label: "Going out" },
];

function showingLabel(filter: TransferStatusFilter): string {
  if (filter === "all") return "all stages";
  if (filter === "overdue") return "past expected date";
  const stage = transferStageForFilter(filter);
  return stage ? transferStageLabel(stage).toLowerCase() : filter.replace(/_/g, " ");
}

function TransfersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, branchId } = useAuth();
  const canWrite = hasTransferWriteAccess(user, branchId);
  const canApprove = canApproveTransfer(user, branchId);
  const { rollout } = useBranchRollout();
  // Dispatch and receipt are physical: only a branch still selling from the web does them here.
  const physicalOnWeb = rollout?.state === "not_live";
  const transfers = useTransfers();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<TransferStatusFilter>("all");
  const [direction, setDirection] = useState<DirectionTab>("all");
  const [otherBranch, setOtherBranch] = useState("all");
  const [period, setPeriod] = useState<SummaryPeriod>("this_month");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  // Sending on another branch's request: the new-transfer form, filled in from it.
  const [sendingRequest, setSendingRequest] = useState<StockRequestView | null>(null);
  const [requestsReload, setRequestsReload] = useState(0);
  const [detailTransfer, setDetailTransfer] = useState<TransferListItem | null>(null);
  const [branches, setBranches] = useState<TenantBranch[]>([]);

  const productId = searchParams.get("productId");
  const action = searchParams.get("action");
  const transferParam = searchParams.get("transfer");
  const requestParam = searchParams.get("request");
  const tabParam = searchParams.get("tab");

  useEffect(() => {
    if (tabParam === "in" || tabParam === "out") setDirection(tabParam);
  }, [tabParam]);

  useEffect(() => {
    if (action === "create" && canWrite) setCreateOpen(true);
  }, [action, canWrite]);

  useEffect(() => {
    if (!transferParam) return;
    let cancelled = false;
    apiJson<TransferListItem>(`/transfers/${transferParam}`)
      .then((t) => {
        if (!cancelled) setDetailTransfer(t);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [transferParam]);

  function clearTransferParam() {
    if (!searchParams.get("transfer")) return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("transfer");
    const qs = next.toString();
    router.replace(qs ? `/transfers?${qs}` : "/transfers");
  }

  useEffect(() => {
    const status = searchParams.get("status");
    if (status && ALLOWED_STATUS.includes(status as TransferStatusFilter)) {
      setStatusFilter(status as TransferStatusFilter);
    }
  }, [searchParams]);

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
  }, [search, statusFilter, direction, otherBranch, period, productId]);

  const branchName = branches.find((b) => b.id === branchId)?.name ?? null;

  const otherBranchOptions = useMemo(
    () => [
      { value: "all", label: "Any branch" },
      ...branches.filter((b) => b.id !== branchId).map((b) => ({ value: b.id, label: b.name })),
    ],
    [branches, branchId],
  );

  // "This month", not "December 2026": the header reads as a sentence.
  const periodLabel = SUMMARY_PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? period;
  const inPeriod = useMemo(
    () => (row: TransferListItem) => isDateInSummaryPeriod(row.createdAt, period),
    [period],
  );

  // Direction and the other branch narrow everything below the header, stage counts included.
  const scoped = useMemo(
    () =>
      transfers.rows.filter((row) => {
        if (direction !== "all" && transferDirection(row, branchId) !== direction) return false;
        if (otherBranch !== "all" && row.fromBranchId !== otherBranch && row.toBranchId !== otherBranch) {
          return false;
        }
        return true;
      }),
    [transfers.rows, direction, otherBranch, branchId],
  );

  const totals = useMemo(
    () => transferPeriodTotals(transfers.rows, branchId, inPeriod),
    [transfers.rows, branchId, inPeriod],
  );
  const lateCount = useMemo(() => transfers.rows.filter(isTransferOverdue).length, [transfers.rows]);

  const stages = useMemo(
    () =>
      transferStageCounts(scoped, {
        canApproveHere: (row) => canApprove && row.fromBranchId === branchId,
        periodLabel,
        inPeriod,
      }),
    [scoped, canApprove, branchId, periodLabel, inPeriod],
  );
  const activeStage = transferStageForFilter(statusFilter);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scoped.filter((row) => {
      if (productId && !row.items.some((i) => i.productId === productId)) return false;
      if (!matchesTransferFilter(row, statusFilter, inPeriod)) return false;
      if (!q) return true;
      const hay = [
        formatTransferNo(row),
        row.fromBranch.name,
        row.toBranch.name,
        row.requester.fullName,
        row.notes ?? "",
        ...row.items.map((i) => `${i.product.sku} ${i.product.name}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [scoped, search, statusFilter, inPeriod, productId]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  function toggleStage(next: TransferStatusFilter) {
    setStatusFilter((cur) => (cur === next ? "all" : next));
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setDirection("all");
    setOtherBranch("all");
    setPage(1);
    if (productId || searchParams.get("status")) {
      const next = new URLSearchParams(searchParams.toString());
      next.delete("productId");
      next.delete("status");
      const qs = next.toString();
      router.replace(qs ? `/transfers?${qs}` : "/transfers");
    }
  }

  const filtersActive =
    search.trim().length > 0 ||
    statusFilter !== "all" ||
    direction !== "all" ||
    otherBranch !== "all" ||
    !!productId;

  function exportCsv() {
    const header = ["Transfer", "From", "To", "Stage", "Status", "Items", "Units", "Requested", "Expected", "Created by"];
    const lines = filtered.map((row) => [
      formatTransferNo(row),
      row.fromBranch.name,
      row.toBranch.name,
      transferStageLabel(transferStage(row.status)),
      displayTransferStatus(row),
      String(row.items.length),
      String(transferLineCount(row.items)),
      row.createdAt,
      row.expectedOn ?? "",
      row.requester.fullName,
    ]);
    const csv = [header, ...lines]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "transfers-export.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns: Column<TransferListItem>[] = useMemo(
    () => [
      {
        key: "transferNo",
        header: "Transfer",
        render: (row) => (
          <div className={layoutCss.cellStack}>
            <button type="button" className={layoutCss.orderNo} onClick={() => setDetailTransfer(row)}>
              {formatTransferNo(row)}
            </button>
            <span className={layoutCss.cellSub}>{requestedLine(row)}</span>
          </div>
        ),
      },
      {
        key: "route",
        header: "Route",
        render: (row) => (
          <div className={layoutCss.cellStack}>
            <span className={layoutCss.cellMain}>
              {row.fromBranch.name} → {row.toBranch.name}
            </span>
            <span className={layoutCss.cellSub}>{routeLine(row, transferDirection(row, branchId))}</span>
          </div>
        ),
      },
      {
        key: "items",
        header: "Items",
        render: (row) => {
          const units = transferLineCount(row.items);
          return (
            <span className={tcss.itemsCell}>
              {row.items.length} product{row.items.length === 1 ? "" : "s"} · {units} unit
              {units === 1 ? "" : "s"}
            </span>
          );
        },
      },
      {
        key: "stage",
        header: "Stage",
        render: (row) => (
          <span className={layoutCss.cellStage}>{transferStageLabel(transferStage(row.status))}</span>
        ),
      },
      {
        key: "expected",
        header: "Expected",
        render: (row) => {
          const line = transferLateLine(row);
          return (
            <div className={layoutCss.cellStack}>
              <span>{row.expectedOn ? formatDate(row.expectedOn) : "—"}</span>
              {line ? <span className={line.late ? layoutCss.cellLate : layoutCss.cellSub}>{line.text}</span> : null}
            </div>
          );
        },
      },
      {
        key: "received",
        header: "Received",
        render: (row) => {
          const got = transferReceivedLine(row);
          return (
            <div className={layoutCss.receivedCell}>
              <div className={layoutCss.progressTrack} aria-hidden>
                <div className={layoutCss.progressFill} style={{ width: `${got.percent}%` }} />
              </div>
              <span className={layoutCss.cellSub}>
                {got.received} of {got.total}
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
          const step = transferNextStep(row, { branchId, canApprove, canWrite, physicalOnWeb });
          return (
            <button
              type="button"
              className={step.kind === "counter" ? tcss.nextMuted : layoutCss.nextLink}
              onClick={() => setDetailTransfer(row)}
            >
              {step.label}
            </button>
          );
        },
      },
    ],
    [branchId, canApprove, canWrite, physicalOnWeb],
  );

  const headerLead = [
    branchName,
    periodLabel.toLowerCase(),
    `sent ${totals.sent.toLocaleString(DISPLAY_LOCALE)} unit${totals.sent === 1 ? "" : "s"}`,
    `received ${totals.received.toLocaleString(DISPLAY_LOCALE)}`,
    `${totals.onTheWay} transfer${totals.onTheWay === 1 ? "" : "s"} on the way`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={layoutCss.page}>
      <ProductContextBanner />

      <PageHeader
        subtitleOnly
        floatingActions
        description={
          transfers.hasBranch ? (
            <>
              {headerLead} · <Link href="/inventory/movements?category=transfers">Transfer movements</Link>
              {lateCount > 0 ? (
                <span className={layoutCss.headerAlert}>
                  {lateCount} transfer{lateCount === 1 ? " is" : "s are"} past {lateCount === 1 ? "its" : "their"}{" "}
                  expected date
                </span>
              ) : null}
            </>
          ) : (
            "Move stock between branches and follow each transfer until it is received."
          )
        }
        actions={
          <>
            {transfers.hasBranch ? (
              <ActionButton
                variant="secondary"
                icon={<IconDownload size={15} />}
                onClick={exportCsv}
                disabled={filtered.length === 0}
              >
                Export
              </ActionButton>
            ) : null}
            {canWrite ? (
              <ActionButton icon={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
                New transfer
              </ActionButton>
            ) : null}
          </>
        }
      />

      {!transfers.hasBranch && (
        <div className={layoutCss.branchNotice}>
          Select a branch in the header to view transfers involving that location.
        </div>
      )}

      {transfers.hasBranch && (
        <>
          <div role="tablist" aria-label="Direction" className={tcss.directionTabs}>
            {DIRECTION_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={direction === tab.value}
                className={`${tcss.directionTab}${direction === tab.value ? ` ${tcss.directionTabActive}` : ""}`}
                onClick={() => setDirection(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {direction !== "in" ? (
            <StockRequestsPanel
              branchId={branchId}
              direction="out"
              canWrite={canWrite}
              focusId={requestParam}
              onSend={(request) => {
                setSendingRequest(request);
                setCreateOpen(true);
              }}
              reloadKey={requestsReload}
            />
          ) : null}
          {direction !== "out" ? (
            <StockRequestsPanel
              branchId={branchId}
              direction="in"
              canWrite={canWrite}
              focusId={requestParam}
              onSend={() => undefined}
              reloadKey={requestsReload}
            />
          ) : null}

          <div role="group" aria-label="Transfer stage" className={layoutCss.stageGrid}>
            {stages.map((s) => {
              const active = activeStage === s.stage;
              return (
                <button
                  key={s.stage}
                  type="button"
                  className={`${layoutCss.stageCell}${active ? ` ${layoutCss.stageCellActive}` : ""}`}
                  aria-pressed={active}
                  onClick={() => toggleStage(s.filter)}
                >
                  <span className={layoutCss.stageCount}>{s.count}</span>
                  <span className={layoutCss.stageName}>{s.label}</span>
                  <span className={`${layoutCss.stageNote}${s.tone === "late" ? ` ${layoutCss.stageNoteLate}` : ""}`}>
                    {s.note || " "}
                  </span>
                </button>
              );
            })}
          </div>

          <section aria-label="Transfers" className={layoutCss.ordersCard}>
            <div className={layoutCss.ordersToolbar}>
              <div className={layoutCss.searchWrap}>
                <IconSearch size={15} className={layoutCss.searchIcon} />
                <input
                  type="search"
                  aria-label="Search transfers"
                  className={layoutCss.searchInput}
                  placeholder="Transfer number, branch or product"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <InventoryFilterSelect
                label="Other branch"
                value={otherBranch}
                options={otherBranchOptions}
                onChange={setOtherBranch}
              />
              <InventoryFilterSelect
                label="Period"
                value={period}
                defaultValue="this_month"
                options={SUMMARY_PERIOD_OPTIONS}
                onChange={(value) => setPeriod(value as SummaryPeriod)}
              />
              <div className={layoutCss.toolbarSpacer} />
              <span className={layoutCss.showing} aria-live="polite">
                Showing: {showingLabel(statusFilter)} · {filtered.length} transfer
                {filtered.length === 1 ? "" : "s"}
              </span>
              {filtersActive ? (
                <button type="button" className={layoutCss.clearLink} onClick={clearFilters}>
                  Clear filters
                </button>
              ) : null}
            </div>

            {transfers.error && <Alert variant="error">{transfers.error}</Alert>}

            <DataTable
              columns={columns}
              data={paged}
              rowKey={(r) => r.id}
              loading={transfers.loading}
              page={page}
              pageSize={PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
              emptyTitle="No transfers match"
              emptyDescription={
                filtersActive
                  ? "Try another stage, direction or period, or clear the filters."
                  : canWrite
                    ? "Nothing is moving. Start a new transfer to send stock to another branch."
                    : "Transfers involving this branch will appear here."
              }
              emptyIcon={<IconTruck size={48} />}
              compact
            />
          </section>
        </>
      )}

      <CreateTransferModal
        open={createOpen}
        request={sendingRequest}
        onClose={() => {
          setCreateOpen(false);
          setSendingRequest(null);
        }}
        onCreated={() => {
          void transfers.reload();
          setRequestsReload((n) => n + 1);
        }}
      />

      <TransferDetailModal
        transfer={detailTransfer}
        branchId={branchId}
        canWrite={canWrite}
        user={user}
        onClose={() => {
          setDetailTransfer(null);
          clearTransferParam();
        }}
        onChanged={() => void transfers.reload()}
      />
    </div>
  );
}

export default function TransfersPage() {
  return (
    <Suspense fallback={null}>
      <TransfersContent />
    </Suspense>
  );
}
