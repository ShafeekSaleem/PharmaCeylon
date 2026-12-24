"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Alert } from "@/components/alert";
import { IconCalendar, IconDownload, IconReceipt, IconSearch, IconX } from "@/components/icons";
import {
  ActiveFilterBanner,
  DataTable,
  DateRangeField,
  PageHeader,
  rowMenuColumn,
  type Column,
  type FilterPill,
  type RowMenuAction,
} from "@/components/ui";
import { branchDateKey } from "@/lib/branch-date";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import { DISPLAY_LOCALE, type SaleChannel } from "@pharmaceylon/shared";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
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
  PAYMENT_METHOD_OPTIONS,
} from "./constants";
import { EllipsisTip } from "./ellipsis-tip";
import { rowDisplayStatus, saleDisplayStatusBadge, saleWhere } from "./sale-row-display";
import { useSalesHistory, useSalesHistoryOptions, useSalesHistoryViews } from "./hooks/use-sales-history";
import { useSaleDetail } from "./hooks/use-sale-detail";
import { downloadSalesExport } from "./services/sales-api";
import { BatchTraceStrip, useBatchTrace } from "./components/batch-trace";
import type { BatchTrace } from "./types";
import { SaleDetails } from "./components/sale-details";
import { SaleReceiptCopy } from "./components/sale-receipt-copy";
import { NeedsLookDetails, NeedsLookTable, useNeedsLook } from "./components/needs-look";
import { counterFilterOptions, registersForPicker, tillLabelForId } from "./register-options";
import { shiftOptionLabel, shiftsForPicker } from "./shift-options";
import type { SaleListRow, SalesFilters, SalesHistoryView, SalesHistoryViewCounts } from "./types";
import { BUSINESS_TIME_ZONE, DASH, formatDate, formatShiftDetail, formatTime, paymentMethodsLabel } from "./utils";
import css from "./sales.module.css";

export type DatePreset = "today" | "yesterday" | "7d" | "30d" | "custom";

/** Matches the CSS breakpoint where the details panel would stack under the list. */
const NARROW_SCREEN = "(max-width: 1100px)";

const DATE_PRESETS: { id: Exclude<DatePreset, "custom">; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
];

function shiftDateKey(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The `from`/`to` days a preset stands for, counted back from `today`. */
export function presetRange(preset: Exclude<DatePreset, "custom">, today: string): { from: string; to: string } {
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

const VIEW_TABS: { id: SalesHistoryView; label: string; countKey: keyof SalesHistoryViewCounts }[] = [
  { id: "all", label: "All sales", countKey: "all" },
  { id: "needs-look", label: "Needs a look", countKey: "needsLook" },
  { id: "refunds", label: "Refunds", countKey: "refunds" },
  { id: "voided", label: "Voided", countKey: "voided" },
  { id: "offline", label: "Sent from offline", countKey: "offline" },
];

const RANGE_WORDS: Record<Exclude<DatePreset, "custom">, string> = {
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
    salesPanelFiltersAreActive(salesPanelFiltersFrom(filters)) ||
    filters.registerId !== "all" ||
    filters.paymentMethod !== "all" ||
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
};

/**
 * Sales history (SH1 #530, board 2): find one sale fast. Dates and Export-to-come sit in the
 * header; five tabs split the list; one search box with Counter and Payment beside it, the rest
 * under More filters; and each row says in one word what state the sale is in.
 */
export default function SalesHistory({ initialDate, initialView = "all", showNeedsLook, initialItem = null }: Props) {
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

  // The details panel (board 3): a row click opens the sale beside the list, which keeps its place.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useSaleDetail(selectedId ?? undefined);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const panelOpen = lookList ? lookItemId !== null : selectedId !== null;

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
  const branchOptions = useMemo(
    () => [
      { value: "current", label: options.branches.find((b) => b.id === branchId)?.name ?? "This branch" },
      { value: "all", label: `All ${branchCount}` },
    ],
    [options.branches, branchId, branchCount],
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
  const paymentOptions = useMemo(
    () => PAYMENT_METHOD_OPTIONS.map((o) => (o.value === "all" ? { ...o, label: "All" } : o)),
    [],
  );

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
    }
    prevBranchId.current = branchId;
    setPage(1);
    // Runs on a branch switch only; the rest is read as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  useEffect(() => {
    setPage(1);
    setSelectedId(null);
  }, [filters]);

  // The tab follows the URL, so the sidebar link or a Daily work link works while on the page.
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

  // Esc closes the panel; up and down move to the next sale while it stays open.
  useEffect(() => {
    if (!panelOpen) return;
    function onKey(event: KeyboardEvent) {
      // A dropdown in the panel (the refund's Reason) has already used this key to close its list,
      // and by now no longer says it was open, so the checks below can't tell.
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      // Leave keys to open menus, pickers and dialogs, and arrows to the panel so it scrolls.
      if (
        target?.closest(
          "input, textarea, select, [role='dialog'], [role='listbox'], [role='menu'], [aria-expanded='true']",
        )
      ) {
        return;
      }
      if (event.key === "Escape") {
        if (lookList) selectLook(null);
        else setSelectedId(null);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (target?.closest("aside")) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (lookList) {
        const index = needsLook.items.findIndex((item) => item.id === lookItemId);
        const next = needsLook.items[index + step];
        if (!next) return;
        event.preventDefault();
        selectLook(next.id);
        return;
      }
      const index = history.items.findIndex((row) => row.id === selectedId);
      const next = history.items[index + step];
      if (!next) return;
      event.preventDefault();
      setSelectedId(next.id);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // selectLook only writes state and the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, history.items, selectedId, lookList, needsLook.items, lookItemId]);

  /**
   * Beside the list on a wide screen. Below 1100px the panel would land under the whole list,
   * out of sight, so the row opens the sale's own page instead.
   */
  function openSale(id: string) {
    if (typeof window !== "undefined" && window.matchMedia?.(NARROW_SCREEN).matches) {
      router.push(`/sales/${id}`);
      return;
    }
    setSelectedId(id);
  }

  // The tab is part of the URL, so a link from Daily work or a notification lands on it.
  function changeView(view: SalesHistoryView) {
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
    // A record has no page of its own, so on a narrow screen bring the panel under the list
    // into view.
    if (id && typeof window !== "undefined" && window.matchMedia?.(NARROW_SCREEN).matches) {
      window.requestAnimationFrame(() =>
        document.querySelector("aside[aria-label='Needs a look details']")?.scrollIntoView({ block: "start" }),
      );
    }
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

  function choosePreset(id: Exclude<DatePreset, "custom">) {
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
      branchScope: f.branchScope,
    }));
  }

  function applyPanel(panel: SalesPanelFilters) {
    setFilters((f) => ({ ...f, ...panel }));
  }

  function clearPanel() {
    setFilters((f) => ({ ...f, ...salesPanelFiltersFrom(DEFAULT_FILTERS) }));
  }

  const rowActions = (row: SaleListRow): RowMenuAction[] => [
    { label: "View sale", onClick: () => setSelectedId(row.id) },
    { label: "Open full page", onClick: () => router.push(`/sales/${row.id}`) },
    { label: "Receipt copy", onClick: () => router.push(`/sales/${row.id}?receipt=1`) },
  ];

  const columns: Column<SaleListRow>[] = [
    {
      key: "receipt",
      header: "Receipt",
      width: "15rem",
      render: (row) => (
        <span className={css.cellStack}>
          <Link
            href={`/sales/${row.id}`}
            className={css.receiptLink}
            onClick={(event) => event.stopPropagation()}
          >
            {row.invoiceNo}
          </Link>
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
    rowMenuColumn(rowActions, (row) => row.invoiceNo),
  ];

  // With the panel open the list folds to four columns, so both fit side by side.
  const narrowColumns: Column<SaleListRow>[] = [
    columns[0]!,
    {
      key: "where",
      header: "Time · where",
      width: "9.5rem",
      render: (row) => (
        <span className={css.cellStack}>
          <span>
            {formatTime(row.soldAt)}
            {preset === "today" || preset === "yesterday" ? "" : ` · ${formatDate(row.soldAt)}`}
          </span>
          <EllipsisTip
            text={`${allBranches ? `${row.branch.name} · ` : ""}${saleWhere(row).main} · ${row.sellerName}`}
            className={css.cellSub}
          />
        </span>
      ),
    },
    {
      key: "grandTotal",
      header: "Total",
      width: "8rem",
      align: "right",
      render: (row) => (
        <span className={css.cellStack}>
          <span className={`${css.amount}${rowDisplayStatus(row) === "voided" ? ` ${css.amountVoided}` : ""}`}>
            {formatMoney(row.grandTotal)}
          </span>
          <span className={css.cellSub}>{paymentMethodsLabel(row.paymentMethods)}</span>
        </span>
      ),
    },
    columns[5]!,
  ];

  const tabs = VIEW_TABS.filter((tab) => tab.id !== "needs-look" || showNeedsLook);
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
          <div className={css.dateControls}>
            <div className={css.dateSeg} role="group" aria-label="Dates">
              {DATE_PRESETS.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={preset === id} onClick={() => choosePreset(id)}>
                  {label}
                </button>
              ))}
              <button type="button" aria-pressed={preset === "custom"} onClick={() => setCustomDates(true)}>
                <IconCalendar size={14} aria-hidden />
                Pick dates
              </button>
            </div>
            {preset === "custom" ? (
              <DateRangeField
                label="Sale dates"
                size="sm"
                from={filters.from}
                to={filters.to}
                onFromChange={(from) => setFilters((f) => ({ ...f, from }))}
                onToChange={(to) => setFilters((f) => ({ ...f, to }))}
              />
            ) : null}
            {mayExport && !lookList ? (
              <button
                type="button"
                className={css.secondaryButton}
                onClick={() => void exportList()}
                disabled={exporting}
                title="Download these sales as a CSV file"
              >
                <IconDownload size={15} aria-hidden />
                {exporting ? "Exporting…" : "Export"}
              </button>
            ) : null}
          </div>
        }
      />

      <div className={css.historyWork}>
      <section className={css.historyCard} aria-label="Sales">
        <div className={css.viewTabs} role="tablist" aria-label="Views">
          {tabs.map((tab) => {
            const count = counts ? counts[tab.countKey] : null;
            const selected = filters.view === tab.id;
            const attention = tab.id === "needs-look" && (count ?? 0) > 0;
            const showCount = count !== null && (tab.id !== "needs-look" || count > 0);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`sales-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls="sales-view-panel"
                className={css.viewTab}
                onClick={() => changeView(tab.id)}
              >
                {tab.label}
                {showCount ? (
                  <span
                    className={`${css.viewCount}${attention ? ` ${css.viewCountAttention}` : ""}`}
                    aria-label={attention ? `${count} waiting` : `${count}`}
                  >
                    {count.toLocaleString(DISPLAY_LOCALE)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div id="sales-view-panel" role="tabpanel" aria-labelledby={`sales-tab-${filters.view}`}>
          {lookList ? (
            <NeedsLookTable
              items={needsLook.items}
              total={needsLook.total}
              loading={needsLook.loading}
              error={needsLook.error}
              selectedId={lookItemId}
              narrow={panelOpen}
              branchNames={allBranches ? branchNames : undefined}
              onSelect={selectLook}
            />
          ) : (
            <>
              <div className={css.listToolbar}>
                <div className={css.receiptSearch} role="search">
                  <div className={css.receiptSearchField}>
                    <IconSearch size={15} className={css.searchIcon} aria-hidden />
                    <input
                      type="search"
                      className={css.receiptSearchInput}
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Receipt, product, batch, phone or amount"
                      aria-label="Search sales"
                    />
                  </div>
                  {searchingAllDates ? (
                    <span className={css.searchScope} role="status">
                      Searching all dates
                    </span>
                  ) : null}
                </div>
                {branchCount > 1 ? (
                  <InventoryFilterSelect
                    label="Branch"
                    value={filters.branchScope}
                    defaultValue="current"
                    options={branchOptions}
                    className={css.quickFilter}
                    onChange={(v) =>
                      setFilters((f) => ({
                        ...f,
                        ...BRANCH_SCOPED_FILTER_DEFAULTS,
                        branchScope: v === "all" ? "all" : "current",
                      }))
                    }
                  />
                ) : null}
                {allBranches ? null : (
                  <InventoryFilterSelect
                    label="Counter"
                    value={filters.registerId}
                    options={counterOptions}
                    className={css.quickFilter}
                    onChange={(v) => setFilters((f) => ({ ...f, registerId: v || "all", tillId: "all" }))}
                  />
                )}
                <InventoryFilterSelect
                  label="Payment"
                  value={filters.paymentMethod}
                  options={paymentOptions}
                  className={css.quickFilter}
                  onChange={(v) =>
                    setFilters((f) => ({
                      ...f,
                      paymentMethod: (v || "all") as SalesFilters["paymentMethod"],
                    }))
                  }
                />
                <SalesFilterPanel
                  applied={salesPanelFiltersFrom(filters)}
                  options={options}
                  registerPicks={registerPicks}
                  branchId={branchId}
                  onApply={applyPanel}
                  onClear={clearPanel}
                  mayViewCustomers={mayViewCustomers}
                  allBranches={allBranches}
                />
              </div>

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

              {filtered ? (
                <div className={css.filterBanner}>
                  <ActiveFilterBanner
                    active
                    summary={`Filtered · ${history.total} sale${history.total === 1 ? "" : "s"}`}
                    pills={pills}
                    onClear={clearFilters}
                    clearTooltip="Clear all filters"
                  />
                </div>
              ) : null}

              {history.error ? <Alert variant="error">{history.error}</Alert> : null}

              <div className={css.tableStage}>
                {history.error ? null : (
                  <DataTable
                    variant="list"
                    minTableWidth={panelOpen ? "560px" : "860px"}
                    columns={panelOpen ? narrowColumns : columns}
                    data={history.items}
                    rowKey={(row) => row.id}
                    loading={history.loading}
                    page={page}
                    pageSize={PAGE_SIZE}
                    total={history.total}
                    onPageChange={setPage}
                    onRowClick={(row) => openSale(row.id)}
                    rowClassName={(row) => (row.id === selectedId ? css.rowSelected : undefined)}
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
        </div>
      </section>
      {lookList && lookItemId ? (
        <aside className={css.detailsAside} aria-label="Needs a look details">
          <NeedsLookDetails
            itemId={lookItemId}
            item={needsLook.items.find((item) => item.id === lookItemId)}
            branchId={branchId}
            onClose={() => selectLook(null)}
            onDecided={lookDecided}
          />
        </aside>
      ) : panelOpen ? (
        <aside className={css.detailsAside} aria-label="Sale details">
          {selected.data && selected.data.id === selectedId ? (
            <SaleDetails
              key={selectedId}
              sale={selected.data}
              mode="panel"
              onClose={() => setSelectedId(null)}
              onReceiptCopy={() => setReceiptOpen(true)}
              onChanged={() => {
                selected.reload();
                void history.reload();
                setCountsVersion((v) => v + 1);
              }}
            />
          ) : (
            <div className={css.panelPending}>
              <button
                type="button"
                className={css.iconButton}
                aria-label="Close details"
                onClick={() => setSelectedId(null)}
              >
                <IconX size={18} />
              </button>
              {selected.error ? (
                <Alert variant="error">{selected.error}</Alert>
              ) : (
                <p className={css.notice} role="status">
                  Loading sale…
                </p>
              )}
            </div>
          )}
        </aside>
      ) : null}
      </div>
      {selected.data && receiptOpen ? (
        <SaleReceiptCopy sale={selected.data} open={receiptOpen} onClose={() => setReceiptOpen(false)} />
      ) : null}
    </div>
  );
}
