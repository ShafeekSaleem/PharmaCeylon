"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import { IconDownload, IconPlus, IconSearch, IconTruck, IconUpload } from "@/components/icons";
import { ProductContextBanner } from "@/components/product-context-banner";
import {
  ActionButton,
  ActiveFilterBanner,
  FilterChips,
  PageHeader,
  StartTiles,
  usePracticeExampleTile,
  type FilterChip,
  type FilterPill,
  type SortDir,
} from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import { useProductMeta } from "../products/hooks/use-product-meta";
import { hasStocktakeWriteAccess } from "../stocktakes/utils";
import { AdjustmentModal } from "./components/adjustment-modal";
import { WriteOffPanel } from "./components/write-off-panel";
import {
  EMPTY_INVENTORY_CATALOG_FILTERS,
  InventoryFilterPanel,
  inventoryCatalogFiltersAreActive,
  type InventoryCatalogFilters,
} from "./components/inventory-filter-panel";
import { InventorySubnav } from "./components/inventory-subnav";
import { PendingOfflineSummary } from "./components/pending-offline";
import { ProductStockSheet } from "./components/product-stock-sheet";
import { RequestTransferModal } from "./components/request-transfer-modal";
import { StockTable, type StockSortKey } from "./components/stock-table";
import { PAGE_SIZE } from "./constants";
import { useInventoryAccess } from "./hooks/use-inventory-access";
import { useInventoryStock, useInventorySummary } from "./hooks/use-inventory-stock";
import css from "./inventory.module.css";
import type { StockAttention, StockRow, StockView } from "./types";
import { formatCompactMoney, stockStatusLabel } from "./utils";
import { stockChipFor, type StockChipId } from "./stock-chips";
import { DISPLAY_LOCALE, type StockRequestView } from "@pharmaceylon/shared";

/** "Show" filter: the attention buckets plus products with no batches at this branch. */
type ShowFilter = "all" | StockAttention | "no_batches";

const SHOW_OPTIONS: { value: ShowFilter; label: string }[] = [
  { value: "all", label: "All products" },
  { value: "expired", label: "Expired stock" },
  { value: "near_expiry", label: "Expiring soon" },
  { value: "quarantined", label: "Quarantined stock" },
  { value: "reserved", label: "Reserved for transfers" },
  { value: "expiry_review", label: "Expiry date to confirm" },
  { value: "no_batches", label: "No batches here" },
];

const VIEW_LABELS: Record<string, string> = { ok: "Healthy", low: "Low stock", out: "Out of stock" };
const PRODUCT_TYPE_LABELS: Record<string, string> = {
  controlled: "Controlled",
  regular: "Non-controlled",
};

function parseShow(value: string | null): ShowFilter {
  return SHOW_OPTIONS.some((option) => option.value === value) ? (value as ShowFilter) : "all";
}

type WriteOffSummary = {
  rows: Array<{ kind: string; label: string; units: number; value: string | null }>;
};

function StockOverviewContent() {
  const router = useRouter();
  const { user, branchId } = useAuth();
  const searchParams = useSearchParams();
  const access = useInventoryAccess();
  const { permissionKeys } = usePermissions();
  const exampleTile = usePracticeExampleTile();
  const canResolveStockCases = permissionKeys.includes("inventory.resolve_stock_cases");
  const canAdjust = access.canAdjustIn || access.canWriteOff;
  const canOrder = permissionKeys.includes("purchasing.manage") && access.canViewCost;
  // "Request transfer" (#205 Phase 4): ask another branch for stock; the API checks the same key.
  const canRequest = permissionKeys.includes("transfers.manage");
  const canStocktake = hasStocktakeWriteAccess(user, branchId);
  // Other branches are worth a column only when the user can see one: an owner, or someone
  // who works at more than one branch.
  const seesOtherBranches =
    !!user &&
    (user.branchRoles.some((role) => role.role === "owner") ||
      new Set(user.branchRoles.map((role) => role.branchId)).size > 1);
  const productMeta = useProductMeta();

  // Requests this branch has open with other branches: the row says who was asked instead of
  // offering "Request transfer" twice.
  const [requestRow, setRequestRow] = useState<StockRow | null>(null);
  const [openRequests, setOpenRequests] = useState<StockRequestView[]>([]);
  const loadOpenRequests = useCallback(() => {
    if (!branchId || !seesOtherBranches) {
      setOpenRequests([]);
      return;
    }
    apiJson<StockRequestView[]>("/stock-requests?direction=in")
      .then(setOpenRequests)
      .catch(() => setOpenRequests([]));
  }, [branchId, seesOtherBranches]);
  useEffect(() => {
    loadOpenRequests();
  }, [loadOpenRequests]);
  const askedByProduct = useMemo(
    () => new Map(openRequests.filter((r) => r.status === "open").map((r) => [r.product.id, r.fromBranch.name])),
    [openRequests],
  );

  const productIdFilter = searchParams.get("productId");
  const initialView = searchParams.get("view");
  const [view, setView] = useState<Exclude<StockView, "expiring">>(
    initialView === "ok" || initialView === "low" || initialView === "out" ? initialView : "all",
  );
  const [show, setShow] = useState<ShowFilter>(() =>
    initialView === "expiring" ? "near_expiry" : parseShow(searchParams.get("show")),
  );
  const [search, setSearch] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ key: StockSortKey; dir: SortDir }>({ key: "name", dir: "asc" });
  const initialControlled = searchParams.get("controlled");
  const [productFilter, setProductFilter] = useState(
    initialControlled === "controlled" || initialControlled === "regular" ? initialControlled : "all",
  );
  const [catalogFilters, setCatalogFilters] = useState<InventoryCatalogFilters>(
    EMPTY_INVENTORY_CATALOG_FILTERS,
  );
  const [facetBrands, setFacetBrands] = useState<{ value: string; label: string; count: number }[]>([]);
  const [facetForms, setFacetForms] = useState<{ value: string; label: string; count: number }[]>([]);
  const [adjustmentOpen, setAdjustmentOpen] = useState(searchParams.get("openAdjustment") === "1");
  const [adjustmentContext, setAdjustmentContext] = useState<{ productId: string; batchId: string }>({
    productId: searchParams.get("productId") ?? "",
    batchId: searchParams.get("batchId") ?? "",
  });
  const [sheetProductId, setSheetProductId] = useState<string | null>(searchParams.get("stock"));
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get("openAdjustment") !== "1") return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("openAdjustment");
    next.delete("batchId");
    const qs = next.toString();
    router.replace(qs ? `/inventory?${qs}` : "/inventory");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    apiJson<{
      brands: { value: string; count: number }[];
      dosageForms: { value: string; count: number }[];
    }>("/catalog/facets")
      .then((facets) => {
        setFacetBrands((facets.brands ?? []).map((b) => ({ value: b.value, label: b.value, count: b.count })));
        setFacetForms(
          (facets.dosageForms ?? []).map((f) => ({ value: f.value, label: f.value, count: f.count })),
        );
      })
      .catch(() => {
        setFacetBrands([]);
        setFacetForms([]);
      });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [view, show, debouncedQ, productIdFilter, productFilter, catalogFilters, sort]);

  const stock = useInventoryStock({
    status: view,
    q: debouncedQ,
    page,
    pageSize: PAGE_SIZE,
    productId: productIdFilter,
    controlled: productFilter === "controlled" || productFilter === "regular" ? productFilter : "all",
    batchFilter: show === "no_batches" ? "no_batches" : "all",
    attention: show !== "all" && show !== "no_batches" ? show : null,
    sort: sort.key,
    dir: sort.dir,
    catalogFilters,
  });
  const { summary, reload: reloadSummary } = useInventorySummary("this_month");
  const [writtenOff, setWrittenOff] = useState<WriteOffSummary["rows"]>([]);

  // Bumped after any adjustment, so the write-off panel re-reads what's waiting.
  const [writeOffKey, setWriteOffKey] = useState(0);
  useEffect(() => {
    if (!stock.hasBranch) return;
    let cancelled = false;
    apiJson<WriteOffSummary>("/inventory/write-offs/summary")
      .then((result) => {
        if (!cancelled) setWrittenOff(result.rows ?? []);
      })
      .catch(() => {
        if (!cancelled) setWrittenOff([]);
      });
    return () => {
      cancelled = true;
    };
  }, [stock.hasBranch, branchId, writeOffKey]);

  const refresh = useCallback(
    (message?: string) => {
      setWriteOffKey((n) => n + 1);
      if (message) setNotice(message);
      void stock.reload();
      void reloadSummary();
    },
    [stock, reloadSummary],
  );

  const openAdjustment = useCallback((productId = "", batchId = "") => {
    setAdjustmentContext({ productId, batchId });
    setAdjustmentOpen(true);
  }, []);

  const openSheet = useCallback((row: StockRow) => setSheetProductId(row.productId), []);
  const adjustRow = useCallback((row: StockRow) => openAdjustment(row.productId), [openAdjustment]);

  const catalogFilterOptions = useMemo(() => {
    const byLabel = (left: { label: string }, right: { label: string }) =>
      left.label.localeCompare(right.label);
    return {
      categories: productMeta.categories,
      tags: productMeta.tags
        .map((tag) => ({ value: tag.id, label: tag.name, count: tag.productCount ?? 0 }))
        .sort(byLabel),
      brands: [...facetBrands].sort(byLabel),
      dosageForms: [...facetForms].sort(byLabel),
    };
  }, [productMeta.categories, productMeta.tags, facetBrands, facetForms]);

  const clearFilters = () => {
    setView("all");
    setShow("all");
    setProductFilter("all");
    setCatalogFilters(EMPTY_INVENTORY_CATALOG_FILTERS);
    setSearch("");
    if (productIdFilter) {
      const next = new URLSearchParams(searchParams.toString());
      next.delete("productId");
      const qs = next.toString();
      router.replace(qs ? `/inventory?${qs}` : "/inventory");
    }
  };

  const activeChip = stockChipFor(view, show);
  const chooseChip = (id: StockChipId) => {
    // Pressing the applied chip again goes back to every product.
    const next = id === activeChip ? "all" : id;
    if (next === "low" || next === "out") {
      setView(next);
      setShow("all");
    } else if (next === "all") {
      setView("all");
      setShow("all");
    } else {
      setView("all");
      setShow(next);
    }
  };
  const chips: FilterChip<StockChipId>[] = [
    { id: "all", label: "All", count: summary?.skuCount },
    { id: "low", label: "Low stock", count: summary?.lowStock },
    { id: "out", label: "Out of stock", count: summary?.outOfStock },
    {
      id: "near_expiry",
      label: "Expiring soon",
      count: summary?.nearExpiryProducts,
      hint: summary ? `A batch expires within ${summary.expiryWarningDays} days` : undefined,
    },
    { id: "expired", label: "Expired", count: summary?.expiredProducts },
    { id: "quarantined", label: "Quarantined", count: summary?.quarantinedProducts },
    { id: "reserved", label: "Reserved", count: summary?.reservedProducts },
    { id: "no_batches", label: "No batches here", count: summary?.noBatchProducts },
  ];

  const exportRows = () => {
    const escapeCsv = (value: string | number | null) => {
      const text = String(value ?? "");
      return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const header = [
      "Product",
      "SKU",
      "Barcode",
      "Available",
      "On hand",
      "Quarantined",
      "Reserved",
      "Expired (not yet quarantined)",
      "Stock status",
      "Reorder level",
      "Batches",
      "Last movement",
    ];
    const csv = [
      header,
      ...stock.rows.map((row) => [
        row.product.name,
        row.product.sku,
        row.product.barcode,
        row.availableQty,
        row.qtyOnHand,
        row.quarantinedQty,
        row.reservedQty,
        row.expiredQty,
        stockStatusLabel(row.stockStatus),
        row.product.reorderLevel,
        row.batchCount,
        row.lastMovementAt,
      ]),
    ]
      .map((line) => line.map(escapeCsv).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const filtersActive =
    view !== "all" ||
    show !== "all" ||
    productFilter !== "all" ||
    !!productIdFilter ||
    debouncedQ.trim().length > 0 ||
    inventoryCatalogFiltersAreActive(catalogFilters);

  // Filters the chips don't show: the banner names them, so a narrowed list never looks complete.
  const otherFiltersActive =
    productFilter !== "all" ||
    !!productIdFilter ||
    debouncedQ.trim().length > 0 ||
    inventoryCatalogFiltersAreActive(catalogFilters);

  const activeFilterPills: FilterPill[] = [
    ...(view !== "all" ? [{ key: "view", label: `Stock: ${VIEW_LABELS[view] ?? view}` }] : []),
    ...(show !== "all"
      ? [{ key: "show", label: SHOW_OPTIONS.find((option) => option.value === show)?.label ?? show }]
      : []),
    ...(productFilter !== "all"
      ? [{ key: "productType", label: PRODUCT_TYPE_LABELS[productFilter] ?? productFilter }]
      : []),
    ...(debouncedQ.trim() ? [{ key: "q", label: `Search: ${debouncedQ.trim()}` }] : []),
    ...catalogFilters.categories.map((id) => ({
      key: `cat-${id}`,
      label: `Category: ${productMeta.categories.find((c) => c.id === id)?.name ?? "Selected"}`,
    })),
    ...catalogFilters.brands.map((brand) => ({ key: `brand-${brand}`, label: `Brand: ${brand}` })),
    ...catalogFilters.tags.map((id) => ({
      key: `tag-${id}`,
      label: `Tag: ${productMeta.tags.find((t) => t.id === id)?.name ?? "Selected"}`,
    })),
    ...catalogFilters.dosageForms.map((form) => ({ key: `form-${form}`, label: `Form: ${form}` })),
  ];

  const headerLead = summary
    ? [
        `${summary.totalUnits.toLocaleString(DISPLAY_LOCALE)} units on hand`,
        `${summary.availableUnits.toLocaleString(DISPLAY_LOCALE)} can be sold`,
        ...(summary.stockValue != null ? [`value ${formatCompactMoney(summary.stockValue)} at cost`] : []),
      ].join(" · ")
    : "What you can sell or move right now at the selected branch, and what is held back.";
  const writtenOffLine = writtenOff
    .map(
      (row) =>
        `${row.label.toLowerCase()} ${row.units.toLocaleString(DISPLAY_LOCALE)} unit${row.units === 1 ? "" : "s"}${
          row.value != null ? ` (${formatMoney(Number(row.value))})` : ""
        }`,
    )
    .join(" · ");

  return (
    <>
      <ProductContextBanner />
      <PageHeader
        subtitleOnly
        description={
          stock.hasBranch ? (
            <>
              {headerLead}
              {writtenOffLine ? (
                <span className={css.overviewSub}>Written off this month: {writtenOffLine}</span>
              ) : null}
            </>
          ) : undefined
        }
        actions={
          <>
            <ActionButton
              variant="secondary"
              icon={<IconDownload size={15} />}
              onClick={exportRows}
              disabled={stock.rows.length === 0}
              tooltip={
                stock.rows.length === 0
                  ? "Nothing to export for the current filters"
                  : "Download this page of stock as CSV"
              }
            >
              Export
            </ActionButton>
            {canStocktake ? (
              <ActionButton variant="secondary" onClick={() => router.push("/stocktakes?action=create")}>
                Start a stocktake
              </ActionButton>
            ) : null}
            {canAdjust ? (
              <ActionButton
                icon={<IconPlus size={16} />}
                tooltip="Add stock or write stock off on a batch"
                onClick={() => openAdjustment()}
              >
                New adjustment
              </ActionButton>
            ) : null}
          </>
        }
      />

      <InventorySubnav />

      {notice && <Alert variant="success">{notice}</Alert>}

      {stock.hasBranch ? (
        <WriteOffPanel
          key={writeOffKey}
          focusId={searchParams.get("heldAdjustment")}
          showMonthSummary={false}
          onChanged={(message) => refresh(message)}
          onError={(message) => setNotice(message)}
        />
      ) : null}

      {!stock.hasBranch && (
        <div className={css.branchNotice}>
          Select a branch in the header to view inventory for that location.
        </div>
      )}

      {stock.hasBranch && summary && (summary.expired > 0 || summary.expiryReview > 0) ? (
        <section className={css.needsAction} aria-label="Needs action">
          {summary.expired > 0 ? (
            <Link href="/inventory/batches?expired=1" className={`${css.needsCard} ${css.needsCardLate}`}>
              <span className={css.needsCount}>{summary.expired.toLocaleString(DISPLAY_LOCALE)}</span>
              <span className={css.needsText}>
                <span className={css.needsTitle}>
                  {summary.expired === 1 ? "Expired batch" : "Expired batches"} still on the shelf
                </span>
                <span className={css.needsHint}>
                  {summary.expiredUnits.toLocaleString(DISPLAY_LOCALE)} units still counted. Quarantine them
                  before they can be written off.
                </span>
              </span>
              <span className={css.needsGo}>Review</span>
            </Link>
          ) : null}
          {summary.expiryReview > 0 ? (
            <Link href="/inventory/batches?needsExpiryReview=true" className={css.needsCard}>
              <span className={css.needsCount}>{summary.expiryReview.toLocaleString(DISPLAY_LOCALE)}</span>
              <span className={css.needsText}>
                <span className={css.needsTitle}>
                  {summary.expiryReview === 1 ? "Batch" : "Batches"} with an expiry date to confirm
                </span>
                <span className={css.needsHint}>Imported with a placeholder date; not sold until confirmed</span>
              </span>
              <span className={css.needsGo}>Confirm dates</span>
            </Link>
          ) : null}
        </section>
      ) : null}
      {stock.hasBranch && summary ? (
        <PendingOfflineSummary units={summary.pendingOfflineUnits} sales={summary.pendingOfflineSales}
          canReview={canResolveStockCases} />
      ) : null}

      {stock.error && (
        <Alert variant="error">
          {stock.error}{" "}
          <button type="button" className={css.rowTitleButton} onClick={() => void stock.reload()}>
            Try again
          </button>
        </Alert>
      )}

      <section className={css.stockList} aria-label="Stock list">
      <div className={css.toolbar}>
        <InventoryFilterPanel value={catalogFilters} options={catalogFilterOptions} onChange={setCatalogFilters} />
        <div className={css.searchWrap}>
          <IconSearch size={15} className={css.searchIcon} />
          <input
            type="search"
            className={css.searchInput}
            placeholder="Product, SKU or barcode"
            aria-label="Search stock"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <FilterChips label="Stock status" chips={chips} active={activeChip} onChange={chooseChip} />
        <select
          aria-label="Product type"
          className={css.typeSelect}
          value={productFilter}
          onChange={(event) => setProductFilter(event.target.value)}
        >
          <option value="all">All types</option>
          <option value="controlled">Controlled</option>
          <option value="regular">Non-controlled</option>
        </select>
      </div>

      <ActiveFilterBanner
        active={(filtersActive && activeChip === null) || otherFiltersActive}
        summary={`Filtered inventory · ${stock.total} product${stock.total === 1 ? "" : "s"}`}
        pills={activeFilterPills}
        onClear={clearFilters}
        clearTooltip="Reset all inventory filters"
      />

      <StockTable
        rows={stock.rows}
        loading={stock.loading}
        page={page}
        total={stock.total}
        sortKey={sort.key}
        sortDir={sort.dir}
        canAdjust={canAdjust}
        canOrder={canOrder}
        showOtherBranches={seesOtherBranches}
        canRequest={canRequest}
        askedByProduct={askedByProduct}
        onRequest={setRequestRow}
        onSort={(key, dir) => setSort(dir ? { key, dir } : { key: "name", dir: "asc" })}
        onPageChange={setPage}
        onOpen={openSheet}
        onAdjust={adjustRow}
        emptyTitle={filtersActive ? "No products match these filters" : "No stock at this branch yet"}
        emptyDescription={
          filtersActive
            ? "Try another filter, or clear them to see everything"
            : "Receive a purchase order or import opening stock to get started"
        }
        emptyActions={
          filtersActive ? undefined : (
            <StartTiles
              label="Ways to add stock"
              tiles={[
                ...(permissionKeys.includes("products.import")
                  ? [
                      {
                        key: "import",
                        icon: <IconUpload size={20} />,
                        title: "Import opening stock",
                        description: "Your product list with quantities, batches and expiry",
                        href: "/products/import",
                      },
                    ]
                  : []),
                ...(permissionKeys.includes("purchasing.receive")
                  ? [
                      {
                        key: "receive",
                        icon: <IconTruck size={20} />,
                        title: "Book in a delivery",
                        description: "Receive what a supplier sent",
                        href: "/purchasing/deliveries",
                      },
                    ]
                  : []),
                ...exampleTile,
              ]}
            />
          )
        }
      />
      </section>

      <ProductStockSheet
        productId={sheetProductId}
        access={access}
        onClose={() => setSheetProductId(null)}
        onAdjust={(productId, batchId) => openAdjustment(productId, batchId ?? "")}
      />

      <RequestTransferModal
        row={requestRow}
        onClose={() => setRequestRow(null)}
        onRequested={(made) => {
          setRequestRow(null);
          setOpenRequests((prev) => [made, ...prev]);
          refresh(`Asked ${made.fromBranch.name} for ${made.qty} × ${made.product.name}. You'll be told when they answer.`);
        }}
      />

      <AdjustmentModal
        open={adjustmentOpen}
        onClose={() => setAdjustmentOpen(false)}
        initialProductId={adjustmentContext.productId}
        initialBatchId={adjustmentContext.batchId}
        onSuccess={(message) => refresh(message)}
      />
    </>
  );
}

export default function InventoryPage() {
  return (
    <Suspense fallback={<div className={css.loading}>Loading inventory…</div>}>
      <StockOverviewContent />
    </Suspense>
  );
}
