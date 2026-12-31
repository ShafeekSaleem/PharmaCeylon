"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/alert";
import { IconDownload, IconReceipt, IconSearch } from "@/components/icons";
import {
  ActionButton,
  ActiveFilterBanner,
  DataTable,
  FilterChips,
  ListToolbar,
  ListToolbarActions,
  ListToolbarFilters,
  PageHeader,
  rowViewColumn,
  type Column,
  type FilterChip,
  type FilterPill,
} from "@/components/ui";
import { branchDateKey } from "@/lib/branch-date";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import { DISPLAY_LOCALE, type SaleChannel } from "@pharmaceylon/shared";
import {
  SalesFilterPanel,
  salesPanelFiltersAreActive,
  salesPanelFiltersFrom,
  type SalesPanelFilters,
} from "./components/sales-filter-panel";
import {
  BRANCH_SCOPED_FILTER_DEFAULTS,
  CHANNEL_LABELS,
  DEFAULT_FILTERS,
  offlineSyncFilterOptions,
  PAGE_SIZE,
  PAYMENT_METHOD_LABELS,
} from "./constants";
import { EllipsisTip } from "./ellipsis-tip";
import { rowDisplayStatus, saleDisplayStatusBadge, saleWhere } from "./sale-row-display";
import { useSalesHistory, useSalesHistoryOptions, useSalesHistoryViews } from "./hooks/use-sales-history";
import { useSaleDetail } from "./hooks/use-sale-detail";
import { downloadSalesExport } from "./services/sales-api";
import { BatchTraceStrip, useBatchTrace } from "./components/batch-trace";
import type { BatchTrace } from "./types";
import { DATE_PRESETS, SalesDateControl, type DatePreset, type FixedDatePreset } from "./components/sales-date-control";
import { SaleSheet } from "./components/sale-details";
import { SaleReceiptCopy } from "./components/sale-receipt-copy";
import { NeedsLookDetails, NeedsLookTable, useNeedsLook } from "./components/needs-look";
import { counterFilterOptions, registersForPicker, tillLabelForId } from "./register-options";
import { shiftOptionLabel, shiftsForPicker } from "./shift-options";
import type { SaleListRow, SalesFilters, SalesHistoryView, SalesHistoryViewCounts } from "./types";
import { BUSINESS_TIME_ZONE, DASH, formatDate, formatShiftDetail, formatTime, paymentMethodsLabel } from "./utils";
import css from "./sales.module.css";

function shiftDateKey(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The `from`/`to` days a preset stands for, counted back from `today`. */
export function presetRange(preset: FixedDatePreset, today: string): { from: string; to: string } {
  switch (preset) {
    case "yesterday": {
      const day = shiftDateKey(today, -1);
      return { from: day, to: day };
    }
    case "7d":
      return { from: shiftDateKey(today, -6), to: today };
    case "30d":
      return { from: shiftDateKey(today, -29), to: today };
    default:
      return { from: today, to: today };
  }
}

/** Which preset a range is, or `custom`. */
export function presetFor(from: string, to: string, today: string): DatePreset {
  for (const { id } of DATE_PRESETS) {
    const range = presetRange(id, today);
    if (range.from === from && range.to === to) return id;
  }
  return "custom";
}

const VIEW_CHIPS: { id: SalesHistoryView; label: string; countKey: keyof SalesHistoryViewCounts }[] = [
  { id: "all", label: "All", countKey: "all" },
  { id: "needs-look", label: "Needs a look", countKey: "needsLook" },
  { id: "refunds", label: "Refunds", countKey: "refunds" },
  { id: "voided", label: "Voided", countKey: "voided" },
  { id: "offline", label: "Sent from offline", countKey: "offline" },
];

/** Search, Filter and Export act on the sales list; Needs a look is a list of work. */
const NOT_ON_NEEDS_LOOK = "Needs a look shows everything that is waiting. Choose All to use this.";

const RANGE_WORDS: Record<FixedDatePreset, string> = {
  today: "today",
  yesterday: "yesterday",
  "7d": "in the last 7 days",
  "30d": "in the last 30 days",
};

function amountPillLabel(min: string, max: string): string {
  const money = (value: string) => `LKR ${Number(value).toLocaleString(DISPLAY_LOCALE)}`;
  if (min && max) return `${money(min)} to ${money(max)}`;
  return min ? `From ${money(min)}` : `Up to ${money(max)}`;
}

function salesFiltersAreActive(filters: SalesFilters): boolean {
  return (
    // All branches widens the list, so on its own it doesn't make an empty one "no match".
    salesPanelFiltersAreActive({ ...salesPanelFiltersFrom(filters), branchScope: "current" }) ||
    Boolean(filters.q.trim()) ||
    Boolean(filters.batch)
  );
}

type Props = {
  initialDate?: string;
  initialView?: SalesHistoryView;
  /** May see "Needs a look": approves refunds or manages the branch. */
  showNeedsLook: boolean;
  /** A Needs a look record to open, e.g. `refund:<id>` from an old queue link. */
  initialItem?: string | null;
  /** The sale the address names (`saleHref`), opened over the list whatever the list shows. */
  linkedSale?: string | null;
};

/**
 * Sales history (SH1 #530): find one sale fast. Laid out like Products: dates in the header, then
 * one toolbar with Filter, search, quick chips and Export; each row says in one word what state
 * the sale is in, and opens over the list as a sheet, like a product's stock in Inventory.
 */
export default function SalesHistory({
  initialDate,
  initialView = "all",
  showNeedsLook,
  initialItem = null,
  linkedSale = null,
}: Props) {
  const router = useRouter();
  const { branchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const mayViewCustomers = permissionKeys.includes("customers.view");
  const selectedView: SalesHistoryView = initialView === "needs-look" && !showNeedsLook ? "all" : initialView;
  // The device's day until the options say which timezone the API counts days in.
  const [today, setToday] = useState(() => branchDateKey(undefined));

  const mayExport = permissionKeys.includes("sales.export");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [filters, setFilters] = useState<SalesFilters>(() => ({
    ...DEFAULT_FILTERS,
    ...(initialDate ? { from: initialDate, to: initialDate } : presetRange("today", today)),
    view: selectedView,
  }));
  const [customDates, setCustomDates] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const options = useSalesHistoryOptions();
  // A search looks on every date: last week's receipt is the usual refund or
  // reprint, and it must not hide behind the Today preset.
  const searchingAllDates = Boolean(filters.q.trim());
  const queryFilters = useMemo(
    () => (searchingAllDates ? { ...filters, from: "", to: "" } : filters),
    [filters, searchingAllDates],
  );
  const history = useSalesHistory(queryFilters, page, branchId);
  const [countsVersion, setCountsVersion] = useState(0);
  const counts = useSalesHistoryViews(queryFilters, branchId, countsVersion);
  const lookList = filters.view === "needs-look";
  const needsLook = useNeedsLook(
    showNeedsLook && lookList,
    branchId,
    filters.branchScope === "all",
  );
  const [lookItemId, setLookItemId] = useState<string | null>(lookList ? initialItem : null);
  const prevBranchId = useRef<string | null>(null);
  const zone = options.timezone;

  // A row opens the sale in a sheet over the list, which keeps its place underneath.
  // It is in the address too, so a link from another page opens it and a reload keeps it.
  const [selectedId, setSelectedId] = useState<string | null>(linkedSale);
  const selected = useSaleDetail(selectedId ?? undefined);
  // Until the chosen sale has loaded, `selected.data` is still the one opened before it.
  const openedSale = selected.data && selected.data.id === selectedId ? selected.data : null;
  const [receiptOpen, setReceiptOpen] = useState(false);

  const preset = customDates ? "custom" : presetFor(filters.from, filters.to, today);
  const batchTrace = useBatchTrace(filters.batch?.batchNo ?? filters.q);
  const traces = filters.batch
    ? batchTrace.batches.filter((trace) => trace.product.id === filters.batch?.productId)
    : batchTrace.batches;
  // SH1 PR 8: with more than one branch, the list can read them all at once.
  const allBranches = filters.branchScope === "all";
  const branchCount = options.branches.length;
  const branchNames = useMemo(
    () => new Map(options.branches.map((b) => [b.id, b.name])),
    [options.branches],
  );

  async function exportList(target: SalesFilters = queryFilters) {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      await downloadSalesExport(target, today);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Couldn't export these sales");
    } finally {
      setExporting(false);
    }
  }

  const registerPicks = useMemo(
    () => registersForPicker(options.registers, branchId, options.branches),
    [options.registers, options.branches, branchId],
  );
  const counterOptions = useMemo(() => counterFilterOptions(registerPicks, "All"), [registerPicks]);
  // One object per change of filters: the panel starts its draft again whenever this changes.
  const panelFilters = useMemo(() => salesPanelFiltersFrom(filters), [filters]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      // A new search replaces a batch's "Show every sale"; the two would narrow each other.
      setFilters((f) =>
        f.q === searchInput ? f : { ...f, q: searchInput, batch: searchInput.trim() ? null : f.batch },
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (prevBranchId.current !== null && prevBranchId.current !== branchId) {
      setFilters((f) => ({ ...f, ...BRANCH_SCOPED_FILTER_DEFAULTS }));
      // The open Needs a look record belonged to the old branch's list.
      if (lookItemId) selectLook(null);
      if (selectedId) selectSale(null);
    }
    prevBranchId.current = branchId;
    setPage(1);
    // Runs on a branch switch only; the rest is read as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  useEffect(() => {
    setPage(1);
  }, [filters]);

  // Search, an alert or the audit log can name another sale while this page is open.
  useEffect(() => {
    setSelectedId(linkedSale);
  }, [linkedSale]);

  // The chip follows the URL, so the sidebar link or a Daily work link works while on the page.
  useEffect(() => {
    setFilters((f) => (f.view === selectedView ? f : { ...f, view: selectedView }));
  }, [selectedView]);

  // Once the tenant's timezone is known, count "today" there, as the API does, and move a
  // preset range that was counted from the device's day.
  useEffect(() => {
    if (!zone) return;
    const next = branchDateKey(zone);
    if (next === today) return;
    const current = customDates ? "custom" : presetFor(filters.from, filters.to, today);
    const fromLink = Boolean(initialDate) && filters.from === initialDate && filters.to === initialDate;
    setToday(next);
    if (current !== "custom" && !fromLink) setFilters((f) => ({ ...f, ...presetRange(current, next) }));
    // Runs when the zone arrives; the rest is read as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone]);

  /** Opens a sale over the list, or closes it; the list, its chip and dates stay as they are. */
  function selectSale(id: string | null) {
    setReceiptOpen(false);
    setSelectedId(id);
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("sale", id);
    else params.delete("sale");
    const query = params.toString();
    router.replace(query ? `/sales?${query}` : "/sales", { scroll: false });
  }

  /** From or To in the date panel: the dates are the person's own from here, whatever they equal. */
  function pickDates(range: Partial<Pick<SalesFilters, "from" | "to">>) {
    setCustomDates(true);
    setFilters((f) => ({ ...f, ...range }));
  }

  // The chip is part of the URL, so a link from Daily work or a notification lands on it.
  function changeView(chosen: SalesHistoryView) {
    // Pressing the applied chip again goes back to every sale, as on Products and Inventory.
    const view = chosen === filters.view ? "all" : chosen;
    setFilters((f) => ({ ...f, view }));
    setLookItemId(null);
    const params = new URLSearchParams(window.location.search);
    if (view === "all") params.delete("tab");
    else params.set("tab", view);
    params.delete("item");
    const query = params.toString();
    router.replace(query ? `/sales?${query}` : "/sales", { scroll: false });
  }

  /** The open Needs a look record is in the URL too, so a reload keeps it open. */
  function selectLook(id: string | null) {
    setLookItemId(id);
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("item", id);
    else params.delete("item");
    const query = params.toString();
    router.replace(query ? `/sales?${query}` : "/sales", { scroll: false });
  }

  function lookDecided() {
    needsLook.reload();
    setCountsVersion((v) => v + 1);
  }

  /** Every day and branch the batch was sold on, for "Show every sale" and its export. */
  function traceRange(trace: BatchTrace): Pick<SalesFilters, "from" | "to" | "branchScope"> {
    const from = trace.firstSoldAt ? branchDateKey(zone ?? BUSINESS_TIME_ZONE, Date.parse(trace.firstSoldAt)) : today;
    return { from, to: today, branchScope: branchCount > 1 ? "all" : filters.branchScope };
  }

  function choosePreset(id: FixedDatePreset) {
    // Worked out again on each click, so a page left open past midnight moves to the new day.
    const now = branchDateKey(zone);
    setToday(now);
    setCustomDates(false);
    setFilters((f) => ({ ...f, ...presetRange(id, now) }));
  }

  const shiftOptions = useMemo(
    () => shiftsForPicker(options.shifts ?? [], branchId),
    [options.shifts, branchId],
  );

  const pills: FilterPill[] = [
    ...(allBranches ? [{ key: "branch", label: `All ${branchCount} branches` }] : []),
    ...(filters.registerId !== "all"
      ? [
          {
            key: "counter",
            label: counterOptions.find((o) => o.value === filters.registerId)?.label ?? "Counter",
          },
        ]
      : []),
    ...(filters.paymentMethod !== "all"
      ? [{ key: "payment", label: PAYMENT_METHOD_LABELS[filters.paymentMethod] }]
      : []),
    ...(filters.channel !== "all"
      ? [{ key: "channel", label: `Sold from ${CHANNEL_LABELS[filters.channel as SaleChannel]}` }]
      : []),
    ...(filters.tillId !== "all"
      ? [{ key: "till", label: tillLabelForId(filters.tillId, registerPicks) ?? "Till" }]
      : []),
    ...(filters.shiftId !== "all" && shiftOptions.length > 0
      ? [
          {
            key: "shift",
            label:
              shiftOptions
                .filter((s) => s.shiftId === filters.shiftId)
                .map((s) => shiftOptionLabel(s, branchId, options.branches))[0] ?? "Shift",
          },
        ]
      : []),
    ...(filters.soldBy !== "all"
      ? [
          {
            key: "staff",
            label: options.sellers.find((s) => s.id === filters.soldBy)?.fullName ?? "Staff",
          },
        ]
      : []),
    ...(filters.offlineSyncState !== "all"
      ? [
          {
            key: "sync",
            label:
              offlineSyncFilterOptions(options.offlineSyncStates).find(
                (o) => o.value === filters.offlineSyncState,
              )?.label ?? "Sync",
          },
        ]
      : []),
    ...(filters.minTotal.trim() || filters.maxTotal.trim()
      ? [{ key: "amount", label: amountPillLabel(filters.minTotal.trim(), filters.maxTotal.trim()) }]
      : []),
    ...(filters.customerPhone.trim() ? [{ key: "phone", label: `Phone: ${filters.customerPhone.trim()}` }] : []),
    ...(filters.q.trim() ? [{ key: "search", label: `Search: ${filters.q.trim()}` }] : []),
    ...(filters.batch ? [{ key: "batch", label: filters.batch.label }] : []),
  ];
  const filtered = salesFiltersAreActive(filters);

  function clearFilters() {
    setSearchInput("");
    setFilters((f) => ({
      ...DEFAULT_FILTERS,
      from: f.from,
      to: f.to,
      view: f.view,
    }));
  }

  function applyPanel(panel: SalesPanelFilters) {
    setFilters((f) => ({ ...f, ...panel }));
  }

  function clearPanel() {
    setFilters((f) => ({ ...f, ...salesPanelFiltersFrom(DEFAULT_FILTERS) }));
  }

  const columns: Column<SaleListRow>[] = [
    {
      key: "receipt",
      header: "Receipt",
      width: "15rem",
      render: (row) => (
        <span className={css.cellStack}>
          <span className={css.receiptNo}>{row.invoiceNo}</span>
          <span className={css.cellSub} title={row.summary}>
            {row.summary || `${row.itemCount} item${row.itemCount === 1 ? "" : "s"}`}
          </span>
        </span>
      ),
    },
    {
      key: "soldAt",
      header: "Time",
      width: "6.5rem",
      render: (row) =>
        preset === "today" || preset === "yesterday" ? (
          formatTime(row.soldAt)
        ) : (
          <span className={css.cellStack}>
            <span>{formatTime(row.soldAt)}</span>
            <span className={css.cellSub}>{formatDate(row.soldAt)}</span>
          </span>
        ),
    },
    {
      key: "counter",
      header: allBranches ? "Branch · sold by" : "Counter · sold by",
      width: "11rem",
      render: (row) => {
        const where = saleWhere(row);
        return (
          <span className={css.cellStack}>
            {allBranches ? (
              <EllipsisTip text={`${row.branch.name} · ${where.main}`} className={css.cellOneLine} />
            ) : (
              <span title={row.shift ? formatShiftDetail(row.shift) : undefined}>{where.main}</span>
            )}
            <EllipsisTip text={row.sellerName} className={css.cellSub} />
          </span>
        );
      },
    },
    {
      key: "payment",
      header: "Payment",
      width: "8rem",
      render: (row) => {
        const label = paymentMethodsLabel(row.paymentMethods);
        return label === DASH ? DASH : <EllipsisTip text={label} />;
      },
    },
    {
      key: "grandTotal",
      header: "Total",
      width: "8rem",
      align: "right",
      render: (row) => (
        <span className={`${css.amount}${rowDisplayStatus(row) === "voided" ? ` ${css.amountVoided}` : ""}`}>
          {formatMoney(row.grandTotal)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      width: "9rem",
      render: (row) => saleDisplayStatusBadge(row),
    },
    rowViewColumn((row) => selectSale(row.id), "View sale", (row) => row.invoiceNo),
  ];

  const chips: FilterChip<SalesHistoryView>[] = VIEW_CHIPS.filter(
    (chip) => chip.id !== "needs-look" || showNeedsLook,
  ).map(({ id, label, countKey }) => ({ id, label, count: counts?.[countKey] }));
  const rangeWords = preset === "custom" ? "in these dates" : RANGE_WORDS[preset];
  const emptyTitle = filtered
    ? "No sales match these filters"
    : filters.view === "refunds"
      ? `No refunds ${rangeWords}`
      : filters.view === "voided"
        ? `No voided sales ${rangeWords}`
        : filters.view === "offline"
          ? `No sales sent from offline ${rangeWords}`
          : `No sales ${rangeWords}`;

  return (
    <div className={css.page}>
      <PageHeader
        subtitleOnly
        description={
          allBranches
            ? `All branches · the ${branchCount} branches you can see.`
            : "Find a sale, see exactly what happened, and deal with what needs a look."
        }
        actions={
          <SalesDateControl
            preset={preset}
            from={filters.from}
            to={filters.to}
            today={today}
            onPreset={choosePreset}
            onFromChange={(from) => pickDates({ from })}
            onToChange={(to) => pickDates({ to })}
          />
        }
      />

      {/* Everything here stays where it is whichever chip, date or filter is chosen: what the list
          on show can't use is greyed out, never taken away. */}
      <ListToolbar>
        <ListToolbarFilters>
          <SalesFilterPanel
            applied={panelFilters}
            options={options}
            registerPicks={registerPicks}
            branchId={branchId}
            onApply={applyPanel}
            onClear={clearPanel}
            mayViewCustomers={mayViewCustomers}
            disabled={lookList}
            hint={lookList ? NOT_ON_NEEDS_LOOK : undefined}
          />
          <div className={css.listSearch} role="search">
            <IconSearch size={15} className={css.searchIcon} aria-hidden />
            <input
              type="search"
              className={css.listSearchInput}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Receipt, product, batch, phone or amount"
              aria-label="Search sales"
              disabled={lookList}
              title={lookList ? NOT_ON_NEEDS_LOOK : undefined}
            />
          </div>
          <FilterChips
            label="Which sales"
            chips={chips}
            active={filters.view}
            onChange={changeView}
          />
        </ListToolbarFilters>
        {mayExport ? (
          <ListToolbarActions>
            <ActionButton
              variant="secondary"
              icon={<IconDownload size={15} aria-hidden />}
              onClick={() => void exportList()}
              disabled={exporting || lookList}
              title={lookList ? NOT_ON_NEEDS_LOOK : "Download these sales as a CSV file"}
            >
              {exporting ? "Exporting…" : "Export"}
            </ActionButton>
          </ListToolbarActions>
        ) : null}
      </ListToolbar>

      {lookList ? (
        <NeedsLookTable
          items={needsLook.items}
          total={needsLook.total}
          loading={needsLook.loading}
          error={needsLook.error}
          branchNames={allBranches ? branchNames : undefined}
          onSelect={selectLook}
          onOpenSale={selectSale}
        />
      ) : (
        <>
          {traces.map((trace) => {
            const range = traceRange(trace);
            // "Show every sale" lists the batch's sales by the batch itself, not by the
            // search text, which would also match receipts and other products' batches.
            const target: SalesFilters = {
              ...DEFAULT_FILTERS,
              ...range,
              batch: {
                batchNo: trace.batchNo,
                productId: trace.product.id,
                label: `Batch ${trace.batchNo} · ${trace.product.name}`,
              },
            };
            const showingAll =
              filters.batch?.productId === trace.product.id &&
              filters.batch.batchNo === trace.batchNo &&
              (!filters.from || filters.from <= range.from) &&
              (!filters.to || filters.to >= range.to) &&
              filters.branchScope === range.branchScope;
            return (
              <BatchTraceStrip
                key={trace.product.id}
                trace={trace}
                showingAll={showingAll}
                truncated={batchTrace.truncated}
                onShowAll={() => {
                  setSearchInput("");
                  setCustomDates(true);
                  setPage(1);
                  setFilters((f) => ({
                    ...target,
                    view: f.view === "needs-look" ? "all" : f.view,
                  }));
                }}
                onExport={mayExport ? () => void exportList(target) : null}
                exporting={exporting}
              />
            );
          })}

          {exportError ? <Alert variant="error">{exportError}</Alert> : null}

          {filtered || allBranches ? (
            <ActiveFilterBanner
              active
              summary={`Filtered · ${history.total} sale${history.total === 1 ? "" : "s"}${searchingAllDates ? " · searching all dates" : ""}`}
              pills={pills}
              onClear={clearFilters}
              clearTooltip="Clear all filters"
            />
          ) : null}

          {history.error ? <Alert variant="error">{history.error}</Alert> : null}

          <div className={css.tableStage}>
            {history.error ? null : (
              <DataTable
                variant="list"
                minTableWidth="860px"
                columns={columns}
                data={history.items}
                rowKey={(row) => row.id}
                loading={history.loading}
                page={page}
                pageSize={PAGE_SIZE}
                total={history.total}
                onPageChange={setPage}
                onRowClick={(row) => selectSale(row.id)}
                fixedLayout
                stickyHeader
                emptyIcon={<IconReceipt size={40} />}
                emptyTitle={emptyTitle}
                emptyDescription={
                  searchingAllDates
                    ? "No sale on any date matches this search with these filters."
                    : filtered
                    ? "Try other dates, or clear the filters."
                    : "Sales rung up at the counter appear here."
                }
              />
            )}
            {history.loading ? (
              <p className={css.loadingFoot} role="status">
                Loading sales…
              </p>
            ) : null}
          </div>
        </>
      )}

      {/* One panel at a time: a record's sale takes its place, and closing the sale comes back. */}
      {lookItemId && lookList && !selectedId ? (
        <NeedsLookDetails
          itemId={lookItemId}
          item={needsLook.items.find((item) => item.id === lookItemId)}
          branchId={branchId}
          onClose={() => selectLook(null)}
          onDecided={lookDecided}
          onOpenSale={selectSale}
        />
      ) : null}

      <SaleSheet
        key={selectedId}
        row={history.items.find((row) => row.id === selectedId) ?? null}
        open={selectedId !== null}
        sale={openedSale}
        error={selected.error}
        onClose={() => selectSale(null)}
        onReceiptCopy={() => setReceiptOpen(true)}
        onChanged={() => {
          selected.reload();
          void history.reload();
          // Only reads when Needs a look is the list on show.
          lookDecided();
        }}
      />
      {openedSale ? (
        <SaleReceiptCopy
          sale={openedSale}
          open={receiptOpen}
          onClose={() => setReceiptOpen(false)}
        />
      ) : null}
    </div>
  );
}
