"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconClipboardList, IconDownload, IconPlus, IconSearch } from "@/components/icons";
import { ActionButton, DataTable, PageHeader, type Column } from "@/components/ui";
import { fetchTenantBranches, type TenantBranch } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import { SUMMARY_PERIOD_OPTIONS } from "../purchasing/constants";
import layoutCss from "../purchasing/purchasing.module.css";
import type { SummaryPeriod } from "../purchasing/types";
import { isDateInSummaryPeriod } from "../purchasing/utils";
import { CreateStocktakeModal } from "./components/create-stocktake-modal";
import { useStocktakes } from "./hooks/use-stocktakes";
import {
  areaLine,
  countedByLine,
  countedLine,
  inPeriodBy,
  matchesStocktakeStage,
  stageFromStatusParam,
  stocktakeNextStep,
  stocktakePeriodTotals,
  stocktakeStage,
  stocktakeStageCounts,
  stocktakeStageLabel,
  type StocktakeStageFilter,
} from "./stocktake-stage";
import scss from "./stocktakes.module.css";
import { PAGE_SIZE, type StocktakeListItem } from "./types";
import {
  formatMoney,
  formatSigned,
  hasStocktakeWriteAccess,
  scopeLabel,
  statusLabel,
  stocktakeHref,
} from "./utils";

function unitsText(n: number): string {
  const abs = Math.abs(n);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${abs.toLocaleString(DISPLAY_LOCALE)} unit${abs === 1 ? "" : "s"}`;
}

function moneyText(n: number): string {
  // "LKR −68.00": the sign sits on the number, after the currency.
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return formatMoney(Math.abs(n)).replace(/^(\D*)/, `$1${sign}`);
}

export default function StocktakesPage() {
  const { user, branchId } = useAuth();
  const canWrite = hasStocktakeWriteAccess(user, branchId);
  const stocktakes = useStocktakes();

  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<StocktakeStageFilter>("all");
  const [period, setPeriod] = useState<SummaryPeriod>("this_month");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [branches, setBranches] = useState<TenantBranch[]>([]);

  useEffect(() => {
    setPage(1);
  }, [search, stageFilter, period]);

  // Inventory's "Start a stocktake" lands here with the new-stocktake form open, and old links
  // may carry ?status=. Read from the location rather than useSearchParams, which would need a
  // Suspense boundary.
  const router = useRouter();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromLink = stageFromStatusParam(params.get("status"));
    if (fromLink) setStageFilter(fromLink);
    if (params.get("action") !== "create" || !canWrite) return;
    setCreateOpen(true);
    router.replace("/stocktakes");
  }, [canWrite, router]);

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

  const branchName = branches.find((b) => b.id === branchId)?.name ?? null;
  const periodLabel = SUMMARY_PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? period;
  const isInPeriod = useMemo(() => (iso: string) => isDateInSummaryPeriod(iso, period), [period]);
  const inPeriod = useMemo(() => inPeriodBy(isInPeriod), [isInPeriod]);

  const stages = useMemo(
    () => stocktakeStageCounts(stocktakes.rows, { periodLabel, inPeriod }),
    [stocktakes.rows, periodLabel, inPeriod],
  );
  const totals = useMemo(() => stocktakePeriodTotals(stocktakes.rows, isInPeriod), [stocktakes.rows, isInPeriod]);
  const waitingReview = stages.find((s) => s.stage === "review")?.count ?? 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stocktakes.rows.filter((row) => {
      if (!matchesStocktakeStage(row, stageFilter, inPeriod)) return false;
      if (!q) return true;
      const hay = [
        row.stocktakeNumber,
        row.title ?? "",
        row.areaLabel ?? "",
        row.notes ?? "",
        row.counter.fullName,
        row.reviewer?.fullName ?? "",
        ...row.assignments.map((a) => a.user.fullName),
        scopeLabel(row.scope),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [search, stageFilter, inPeriod, stocktakes.rows]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (filtered.length > 0 && page > totalPages) {
      setPage(totalPages);
    } else if (filtered.length === 0 && page !== 1) {
      setPage(1);
    }
  }, [filtered.length, page]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const hasActiveFilters = !!search.trim() || stageFilter !== "all";

  function clearFilters() {
    setSearch("");
    setStageFilter("all");
  }

  function toggleStage(next: StocktakeStageFilter) {
    setStageFilter((prev) => (prev === next ? "all" : next));
  }

  function exportCsv() {
    const header = [
      "Stocktake",
      "Title",
      "Stage",
      "Status",
      "Scope",
      "Area",
      "Lines counted",
      "Total lines",
      "Lines that differ",
      "Net units",
      "Counted by",
      "Updated",
    ];
    const lines = filtered.map((row) => [
      row.stocktakeNumber,
      row.title ?? "",
      stocktakeStageLabel(stocktakeStage(row.status)),
      statusLabel(row.status),
      scopeLabel(row.scope),
      row.areaLabel ?? "",
      String(row.countedLineCount),
      String(row.lineCount),
      row.varianceLineCount == null ? "" : String(row.varianceLineCount),
      row.varianceUnitsNet == null ? "" : formatSigned(row.varianceUnitsNet),
      countedByLine(row).who,
      row.updatedAt,
    ]);
    const csv = [header, ...lines]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "stocktakes-export.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns: Column<StocktakeListItem>[] = useMemo(
    () => [
      {
        key: "number",
        header: "Stocktake",
        render: (row) => (
          <div className={layoutCss.cellStack}>
            <span className={scss.titleRow}>
              <Link href={stocktakeHref(row.id)} className={layoutCss.orderNo}>
                {row.stocktakeNumber}
              </Link>
              {row.blindCount ? <span className={scss.blindPill}>Blind</span> : null}
            </span>
            <span className={layoutCss.cellSub}>{row.title || scopeLabel(row.scope)}</span>
          </div>
        ),
      },
      {
        key: "area",
        header: "Area",
        render: (row) => <span className={layoutCss.cellStage}>{areaLine(row)}</span>,
      },
      {
        key: "stage",
        header: "Stage",
        render: (row) => (
          <span className={layoutCss.cellStage}>{stocktakeStageLabel(stocktakeStage(row.status))}</span>
        ),
      },
      {
        key: "counted",
        header: "Counted",
        render: (row) => {
          const got = countedLine(row);
          return (
            <div className={layoutCss.receivedCell}>
              <div className={layoutCss.progressTrack} aria-hidden>
                <div className={layoutCss.progressFill} style={{ width: `${got.percent}%` }} />
              </div>
              <span className={layoutCss.cellSub}>{got.text}</span>
            </div>
          );
        },
      },
      {
        key: "difference",
        header: "Difference",
        render: (row) => {
          const stage = stocktakeStage(row.status);
          if (stage === "draft" || stage === "scheduled" || stage === "cancelled") {
            return <span className={layoutCss.cellSub}>—</span>;
          }
          if (row.varianceLineCount == null) {
            return <span className={layoutCss.cellSub}>{row.blindCount ? "Hidden (blind count)" : "Hidden"}</span>;
          }
          if (row.varianceLineCount === 0) {
            return <span className={layoutCss.cellSub}>{stage === "counting" ? "None so far" : "No differences"}</span>;
          }
          const net = row.varianceUnitsNet ?? 0;
          return (
            <div className={layoutCss.cellStack}>
              <span>
                {row.varianceLineCount} line{row.varianceLineCount === 1 ? "" : "s"} differ
                {row.varianceLineCount === 1 ? "s" : ""}
              </span>
              <span className={net < 0 ? layoutCss.cellLate : layoutCss.cellSub}>
                Net {unitsText(net)}
                {row.varianceValueApprox != null ? ` · ${moneyText(row.varianceValueApprox)}` : ""}
              </span>
            </div>
          );
        },
      },
      {
        key: "countedBy",
        header: "Counted by",
        render: (row) => {
          const line = countedByLine(row);
          return (
            <div className={layoutCss.cellStack}>
              <span>{line.who}</span>
              <span className={layoutCss.cellSub}>{line.when}</span>
            </div>
          );
        },
      },
      {
        key: "next",
        header: "Next step",
        align: "right",
        render: (row) => {
          const step = stocktakeNextStep(row, { canWrite });
          return (
            <Link href={stocktakeHref(row.id)} className={step.quiet ? scss.nextQuiet : layoutCss.nextLink}>
              {step.label}
            </Link>
          );
        },
      },
    ],
    [canWrite],
  );

  const headerLead = [
    branchName,
    periodLabel.toLowerCase(),
    `${totals.submitted} count${totals.submitted === 1 ? "" : "s"} submitted`,
    `${totals.linesDiffer} line${totals.linesDiffer === 1 ? "" : "s"} differ${totals.linesDiffer === 1 ? "s" : ""}`,
    totals.submitted > 0
      ? `net ${unitsText(totals.netUnits)}${totals.netValue != null ? ` (${moneyText(totals.netValue)})` : ""}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={layoutCss.page}>
      <PageHeader
        subtitleOnly
        floatingActions
        description={
          stocktakes.hasBranch ? (
            <>
              {headerLead} · <Link href="/inventory/batches">Inventory batches</Link>
              {waitingReview > 0 ? (
                <span className={layoutCss.headerAlert}>
                  {waitingReview} count{waitingReview === 1 ? " is" : "s are"} waiting for a reviewer
                </span>
              ) : null}
            </>
          ) : (
            "Count the shelves, have a reviewer explain the differences, and post the count to stock."
          )
        }
        actions={
          <>
            {stocktakes.hasBranch ? (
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
                New stocktake
              </ActionButton>
            ) : null}
          </>
        }
      />

      {!stocktakes.hasBranch ? (
        <div className={layoutCss.branchNotice}>
          Select a branch in the header to manage stocktakes for that location.
        </div>
      ) : (
        <>
          <div role="group" aria-label="Stocktake stage" className={layoutCss.stageGrid}>
            {stages.map((s) => {
              const active = stageFilter === s.stage;
              return (
                <button
                  key={s.stage}
                  type="button"
                  className={`${layoutCss.stageCell}${active ? ` ${layoutCss.stageCellActive}` : ""}`}
                  aria-pressed={active}
                  onClick={() => toggleStage(s.stage)}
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

          <section aria-label="Stocktakes" className={layoutCss.ordersCard}>
            <div className={layoutCss.ordersToolbar}>
              <div className={layoutCss.searchWrap}>
                <IconSearch size={15} className={layoutCss.searchIcon} />
                <input
                  type="search"
                  aria-label="Search stocktakes"
                  className={layoutCss.searchInput}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Number, title, area or person"
                />
              </div>
              <InventoryFilterSelect
                label="Period"
                value={period}
                defaultValue="this_month"
                options={SUMMARY_PERIOD_OPTIONS}
                onChange={(value) => setPeriod(value as SummaryPeriod)}
              />
              <div className={layoutCss.toolbarSpacer} />
              <span className={layoutCss.showing} aria-live="polite">
                Showing: {stageFilter === "all" ? "all stages" : stocktakeStageLabel(stageFilter).toLowerCase()} ·{" "}
                {filtered.length} stocktake{filtered.length === 1 ? "" : "s"}
              </span>
              {hasActiveFilters ? (
                <button type="button" className={layoutCss.clearLink} onClick={clearFilters}>
                  Clear filters
                </button>
              ) : null}
            </div>

            {stocktakes.error ? <Alert variant="error">{stocktakes.error}</Alert> : null}

            <DataTable
              columns={columns}
              data={paged}
              rowKey={(row) => row.id}
              loading={stocktakes.loading}
              page={page}
              pageSize={PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
              emptyTitle={hasActiveFilters ? "No stocktakes match" : "No stocktakes yet"}
              emptyDescription={
                hasActiveFilters
                  ? "Try another stage or period, or clear the filters."
                  : canWrite
                    ? "Start a stocktake to count a shelf, a fridge or the whole branch."
                    : "Stocktakes for this branch will appear here."
              }
              emptyIcon={<IconClipboardList size={46} />}
              compact
            />
          </section>
        </>
      )}

      <CreateStocktakeModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          void stocktakes.reload();
        }}
      />
    </div>
  );
}
