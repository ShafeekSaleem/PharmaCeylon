"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconArchive,
  IconBarcodeScan,
  IconCheck,
  IconClipboardList,
  IconGrid,
  IconPause,
  IconPlus,
  IconPrinter,
  IconSearch,
  IconTable,
  IconTag,
  IconUpload,
} from "@/components/icons";
import {
  ActionButton,
  ActiveFilterBanner,
  FilterChips,
  ListToolbar,
  ListToolbarActions,
  ListToolbarFilters,
  PageHeader,
  RowMenu,
  StartTiles,
  flattenCategoryTree,
  usePracticeExampleTile,
  type RowMenuAction,
  type SortDir,
} from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { hasPermission, usePermissions } from "@/lib/permissions";
import customersCss from "../../customers/customers.module.css";
import profileCss from "../../customers/[id]/profile.module.css";
import { addReferenceProducts, exitRange, previewReferenceAdd, type ReferenceAddPreview } from "../api/catalog-tasks";
import { productsApi } from "../api/products-api";
import { PRODUCT_VIEWS, defaultColumns } from "../constants";
import { useCatalogTaskSummary } from "../hooks/use-catalog-task-summary";
import { useProductBulkActions, type BulkExtras, type BulkTarget } from "../hooks/use-product-bulk-actions";
import { useProductDelete } from "../hooks/use-product-delete";
import { useProductMeta } from "../hooks/use-product-meta";
import { buildProductFilterParams, useProductsList } from "../hooks/use-products-list";
import { useProductsUrlState } from "../hooks/use-products-url-state";
import { CONTROLLED_LABELS, productFiltersAreActive, ProductsFilterPanel, STATUS_LABELS } from "../products-filter-panel";
import css from "../products.module.css";
import gridCss from "../quick-edit/quick-edit.module.css";
import type { BulkProductAction, ColumnKey, Product, ProductScope, ProductView } from "../types";
import {
  downloadProductsCsv,
  downloadProductsExportCsv,
  hasWriteAccess,
  loadVisibleColumns,
  saveVisibleColumns,
} from "../utils";
import { looksLikeBarcode } from "../utils/product-words";
import { productDetailPath } from "../utils/product-routes";
import { AddProductSheet } from "./add-product-sheet";
import { BulkOrganiseModal, type BulkOrganiseMode } from "./bulk-organise-modal";
import { CatalogTabs } from "./catalog-tabs";
import { ColumnPicker } from "./column-picker";
import { NmraImportModal, type ImportMode } from "./nmra-import-modal";
import { PrintLabelsDialog } from "./print-labels-dialog";
import { ProductDeleteDialog } from "./product-delete-dialog";
import { ProductSheet } from "./product-sheet";
import { ProductTable } from "./product-table";
import { ReferenceAddReviewModal } from "./reference-add-review-modal";

type Opened = { row: Pick<Product, "id" | "name"> & Partial<Product>; edit: boolean };
type Chip = "all" | ProductView;

export function ProductsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, branchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const can = (key: string) => hasPermission(permissionKeys, [key]);
  const canWrite = hasWriteAccess(user, branchId) || can("products.manage");
  const canManage = can("products.manage");
  const canPrice = can("products.price");
  const hasBranch = Boolean(branchId);

  /*
   * The two tabs sit behind two permissions: someone with only `catalog.view` sees the register
   * and not what the shop sells. The layout guard admits either key.
   */
  const canViewMine = can("products.view");
  const canViewReference = hasPermission(permissionKeys, ["catalog.view", "products.view"]);
  const canManageCatalog = hasPermission(permissionKeys, ["products.view", "product_meta.view"]);

  const {
    q,
    page,
    sortBy,
    sortDir,
    scope,
    view,
    appliedFilters,
    setQ,
    setPage,
    setSort,
    setScope,
    setView,
    setFilters,
    clearFilters,
    listQueryString,
  } = useProductsUrlState();

  const [search, setSearch] = useState(q);
  const [debouncedSearch, setDebouncedSearch] = useState(q);
  const [visibleColumns, setVisibleColumns] = useState<Set<ColumnKey>>(() => defaultColumns(scope));
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importModal, setImportModal] = useState<ImportMode | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [opened, setOpened] = useState<Opened | null>(null);
  /** The add panel: empty, or already on a register row. */
  const [adding, setAdding] = useState<{ reference: Product | null; startWith?: string } | null>(null);
  const openAdd = (reference: Product | null = null) => setAdding({ reference });
  const [printing, setPrinting] = useState<string[] | null>(null);

  const { categories, tags, refresh: refreshMeta } = useProductMeta();
  /* Set by the import's last screen. Not a panel filter: it narrows the list to one upload. */
  const importScopeId = searchParams.get("importId");
  const query = { q: debouncedSearch, filters: appliedFilters, scope, view, importId: importScopeId, sortBy, sortDir };
  const list = useProductsList(query, page);
  const remove = useProductDelete(list.reload);
  const [organiseMode, setOrganiseMode] = useState<BulkOrganiseMode | null>(null);
  const bulk = useProductBulkActions(() => {
    setSelectedIds(new Set());
    list.reload();
  });

  const { summary: taskSummary, reload: reloadTaskSummary } = useCatalogTaskSummary(canManageCatalog);
  const openTaskCount = (taskSummary?.open ?? 0) + (list.summary?.unknownBarcodes ?? 0);

  /* Several register rows at once: look for problems first, add second. */
  const [addPreview, setAddPreview] = useState<ReferenceAddPreview | null>(null);
  const [addPending, setAddPending] = useState<string[]>([]);
  const [applyingAdd, setApplyingAdd] = useState(false);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const [referenceNotice, setReferenceNotice] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState<string | null>(null);

  /* ?import=nmra opens the register import: the Get started journey links straight here. */
  useEffect(() => {
    if (searchParams.get("import") !== "nmra") return;
    setImportModal("nmra");
    const params = new URLSearchParams(searchParams.toString());
    params.delete("import");
    const qs = params.toString();
    router.replace(qs ? `/products?${qs}` : "/products", { scroll: false });
  }, [searchParams, router]);

  /* ?add=<code> opens the add panel on a code: the work queue links here for one a counter scanned. */
  useEffect(() => {
    const code = searchParams.get("add");
    if (!code) return;
    setAdding({ reference: null, startWith: code });
    const params = new URLSearchParams(searchParams.toString());
    params.delete("add");
    const qs = params.toString();
    router.replace(qs ? `/products?${qs}` : "/products", { scroll: false });
  }, [searchParams, router]);

  /* An old ?view=<id> link opens that product's page. */
  useEffect(() => {
    const legacyView = searchParams.get("view");
    if (!legacyView) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("view");
    const returnQs = params.toString();
    router.replace(productDetailPath(legacyView, returnQs ? { return: `/products?${returnQs}` } : undefined));
  }, [searchParams, router]);

  useEffect(() => {
    setSearch(q);
    setDebouncedSearch(q);
  }, [q]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      if (search !== q) setQ(search);
    }, 400);
    return () => clearTimeout(t);
  }, [search, q, setQ]);

  useEffect(() => {
    setVisibleColumns(loadVisibleColumns(scope));
  }, [scope]);

  /* A selection belongs to the rows it was made on, so it never acts on ones out of sight. */
  useEffect(() => {
    setSelectedIds(new Set());
  }, [scope, view, page, debouncedSearch, appliedFilters, sortBy, sortDir]);

  const runBulk = (action: BulkProductAction) => {
    void bulk.run(action, { kind: "ids", productIds: [...selectedIds] });
  };

  /**
   * The selection as the bulk endpoints understand it. Category/tag actions reuse the same
   * two shapes as range/activate, so "everything matching these filters" works for them too.
   */
  const bulkTarget: BulkTarget = { kind: "ids", productIds: [...selectedIds] };

  const applyOrganise = (action: BulkProductAction, extras: BulkExtras) => {
    void bulk.run(action, bulkTarget, extras).then((result) => {
      if (result) {
        setOrganiseMode(null);
        setSelectedIds(new Set());
      }
    });
  };

  const runBulkOnAllMatching = (action: BulkProductAction) => {
    void bulk.run(action, {
      kind: "filter",
      params: buildProductFilterParams({ ...query, sortBy: undefined }),
    });
  };

  /**
   * Add register rows to the pharmacy's range.
   *
   * Always previews first. When the server flags nothing, the add goes straight through — the
   * common case must stay one click. When it flags a duplicate identifier or a compliance
   * difference, the review modal opens instead, because those create a second record for one
   * real medicine and split its stock from then on.
   */
  async function startReferenceAdd(referenceProductIds: string[]) {
    if (referenceProductIds.length === 0) return;
    setReferenceError(null);
    setReferenceNotice(null);
    try {
      const preview = await previewReferenceAdd(referenceProductIds);
      if (preview.needsReview > 0 || preview.blocked > 0) {
        setAddPending(referenceProductIds);
        setAddPreview(preview);
        return;
      }
      await applyReferenceAdd(referenceProductIds, false);
    } catch (err) {
      setReferenceError(
        err instanceof Error ? err.message : "Couldn't add those products",
      );
    }
  }

  async function applyReferenceAdd(
    referenceProductIds: string[],
    acknowledge: boolean,
  ) {
    setApplyingAdd(true);
    setReferenceError(null);
    try {
      const result = await addReferenceProducts(
        referenceProductIds,
        acknowledge,
      );
      setAddedIds((prev) => new Set([...prev, ...result.added]));
      const parts = [
        `${result.added.length.toLocaleString(DISPLAY_LOCALE)} product${result.added.length === 1 ? "" : "s"} added to your range`,
      ];
      if (result.held.length > 0) {
        parts.push(
          `${result.held.length.toLocaleString(DISPLAY_LOCALE)} skipped — ${result.held[0].reason}`,
        );
      }
      setReferenceNotice(parts.join(". "));
      setAddPreview(null);
      setAddPending([]);
      setSelectedIds(new Set());
      list.reload();
      reloadTaskSummary();
    } catch (err) {
      setReferenceError(
        err instanceof Error ? err.message : "Couldn't add those products",
      );
    } finally {
      setApplyingAdd(false);
    }
  }

  /**
   * Take products out of the range. Goes through the policy endpoint rather than the plain
   * bulk `unrange`, so a locally created product is deactivated instead of being filed into
   * the NMRA reference catalog, and anything still holding stock is refused with a reason.
   */
  async function runRangeExit(productIds: string[]) {
    if (productIds.length === 0) return;
    setReferenceError(null);
    setReferenceNotice(null);
    try {
      const result = await exitRange(productIds);
      const parts: string[] = [];
      if (result.unranged.length > 0) {
        parts.push(
          `${result.unranged.length.toLocaleString(DISPLAY_LOCALE)} moved back to the reference catalog`,
        );
      }
      if (result.deactivated.length > 0) {
        parts.push(`${result.deactivated.length.toLocaleString(DISPLAY_LOCALE)} deactivated`);
      }
      if (result.blocked.length > 0) {
        parts.push(`${result.blocked.length.toLocaleString(DISPLAY_LOCALE)} left alone`);
      }
      setReferenceNotice(
        [
          parts.join(", ") || "Nothing changed",
          ...result.notes,
          result.blocked[0]?.reason,
        ]
          .filter(Boolean)
          .join(". "),
      );
      setSelectedIds(new Set());
      list.reload();
    } catch (err) {
      setReferenceError(
        err instanceof Error ? err.message : "Couldn't update those products",
      );
    }
  }

  const exampleTile = usePracticeExampleTile();

  const changeScope = (next: ProductScope) => {
    if (next === scope) return;
    setSelectedIds(new Set());
    setScope(next);
  };

  async function exportAll() {
    if (exportingAll || list.total === 0) return;
    setExportingAll(true);
    setExportError(null);
    try {
      await downloadProductsExportCsv(buildProductFilterParams(query).toString());
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Failed to export products");
    } finally {
      setExportingAll(false);
    }
  }

  const filtersActive = productFiltersAreActive(appliedFilters);
  /* Quick edit opens on what is filtered here. It has no chip for the others, so they don't go along. */
  const quickEditHref = (() => {
    const params = new URLSearchParams(listQueryString);
    for (const key of ["page", "scope", "importId"]) params.delete(key);
    if (view !== "no_price") params.delete("show");
    const qs = params.toString();
    return qs ? `/products/quick-edit?${qs}` : "/products/quick-edit";
  })();

  const openProduct = useCallback(
    (row: Product) => {
      if (row.rangeStatus === "RANGED") setOpened({ row, edit: false });
      // A register row has no price, stock or barcode to work on, so it opens as a page to read.
      else router.push(productDetailPath(row.id, { return: listQueryString ? `/products?${listQueryString}` : "/products" }));
    },
    [listQueryString, router],
  );

  /** A scan is a whole code and Enter: open the product it belongs to. */
  async function openScanned(text: string) {
    if (scope !== "mine" || !looksLikeBarcode(text)) return;
    try {
      const { match } = await productsApi.lookup(text.trim());
      if (match?.product.rangeStatus === "RANGED") setOpened({ row: match.product, edit: false });
    } catch {
      /* The list still searches for it. */
    }
  }

  const count = (n: number | null | undefined) => (n ?? 0).toLocaleString(DISPLAY_LOCALE);
  const summary = list.summary;
  const chips: Array<{ id: Chip; label: string; count: number | null; disabled?: boolean; hint?: string }> = [
    { id: "all", label: "All", count: summary?.total ?? null },
    ...PRODUCT_VIEWS.filter((v) => v.id !== "no_price").map((v) => ({
      ...v,
      count: !summary
        ? null
        : { medicine: summary.medicines, other: summary.otherItems, low: hasBranch ? summary.lowOrOut : null, no_barcode: summary.noBarcode, no_price: summary.noPrice }[v.id],
      disabled: v.id === "low" && !hasBranch,
      hint: v.id === "low" ? (hasBranch ? "Out of stock, or at the level to reorder" : "Pick a branch to see its stock") : undefined,
    })),
  ];
  const toFix: Array<{ view: ProductView; text: string }> = summary
    ? [
        ...(hasBranch && summary.lowOrOut > 0 ? [{ view: "low" as const, text: `${count(summary.lowOrOut)} low or out of stock` }] : []),
        ...(summary.noBarcode > 0 ? [{ view: "no_barcode" as const, text: `${count(summary.noBarcode)} without a barcode` }] : []),
        ...(summary.noPrice > 0 ? [{ view: "no_price" as const, text: `${count(summary.noPrice)} without a price` }] : []),
      ]
    : [];

  const menu: RowMenuAction[] = [
    ...(can("products.import")
      ? [{ label: "Import my product list", hint: "A spreadsheet, with stock if you have it", onClick: () => router.push("/products/import") }]
      : []),
    ...(canWrite
      ? [
          { label: "Import barcodes", hint: "For products you already have", onClick: () => setImportModal("barcodes") },
          { label: "Import the NMRA register", hint: "The official medicines list", onClick: () => setImportModal("nmra") },
        ]
      : []),
    {
      label: "Export this page",
      hint: `${count(list.products.length)} product${list.products.length === 1 ? "" : "s"}, as CSV`,
      separated: canWrite,
      disabled: list.products.length === 0,
      onClick: () => downloadProductsCsv(list.products),
    },
    {
      label: exportingAll ? "Exporting…" : "Export everything in this list",
      hint: `${count(list.total)} product${list.total === 1 ? "" : "s"}, as CSV`,
      disabled: exportingAll || list.total === 0,
      onClick: () => void exportAll(),
    },
    { label: "Choose columns", separated: true, onClick: () => setColumnsOpen(true) },
  ];

  const filterFacets = useMemo(
    () =>
      list.filterFacets
        ? { ...list.filterFacets, categories: list.filterFacets.categories ?? [], tags: list.filterFacets.tags ?? [] }
        : null,
    [list.filterFacets],
  );

  const activeFilterPills = useMemo(() => {
    const f = appliedFilters;
    const facetsData = list.filterFacets;
    const pills: { key: string; label: string }[] = [];

    if (f.commercialCategories.length) {
      const categoryOptions = flattenCategoryTree(
        facetsData?.commercialDepartments,
      );
      for (const id of f.commercialCategories) {
        const label = categoryOptions.find((o) => o.value === id)?.label ?? id;
        pills.push({ key: `cat-${id}`, label: `Category: ${label}` });
      }
    }
    for (const code of f.schedules) {
      const label =
        facetsData?.schedules?.find((s) => s.value === code)?.label ?? code;
      pills.push({ key: `sch-${code}`, label: `Schedule: ${label}` });
    }
    for (const id of f.formGroups) {
      const label =
        facetsData?.formGroups?.find((g) => g.value === id)?.label ?? id;
      pills.push({ key: `fg-${id}`, label: `Form group: ${label}` });
    }
    for (const id of f.registrationTypes) {
      const label =
        facetsData?.registrationTypes?.find((r) => r.value === id)?.label ?? id;
      pills.push({ key: `rt-${id}`, label: `Registration type: ${label}` });
    }
    for (const brand of f.brands) {
      pills.push({ key: `brand-${brand}`, label: `Brand: ${brand}` });
    }
    for (const id of f.tags) {
      const label = facetsData?.tags?.find((t) => t.value === id)?.label ?? id;
      pills.push({ key: `tag-${id}`, label: `Tag: ${label}` });
    }
    for (const status of f.status) {
      pills.push({
        key: `status-${status}`,
        label: STATUS_LABELS[status] ?? status,
      });
    }
    for (const c of f.controlled) {
      pills.push({ key: `ctrl-${c}`, label: CONTROLLED_LABELS[c] ?? c });
    }
    if (f.lowStock) pills.push({ key: "lowStock", label: "Low stock" });
    if (f.requiresPrescription) {
      pills.push({ key: "rx", label: "Prescription required" });
    }

    // Said here because no chip does.
    if (view === "no_price") pills.push({ key: "no_price", label: "No price" });

    return pills;
  }, [appliedFilters, list.filterFacets, view]);

  return (
    <div className={css.page}>
      <PageHeader
        title="Products"
        description={
          scope === "reference" ? (
            "Every medicine on the NMRA register. Add the ones you sell."
          ) : summary ? (
            <>
              <span>
                {count(summary.total)} product{summary.total === 1 ? "" : "s"} you sell
              </span>
              {toFix.map((part) => (
                <span key={part.view}>
                  {" · "}
                  <button type="button" className={css.headerFix} onClick={() => setView(part.view)}>
                    {part.text}
                  </button>
                </span>
              ))}
            </>
          ) : (
            "The products your pharmacy sells"
          )
        }
        actions={
          <>
            {canManageCatalog ? (
              <Link
                href="/products/manage"
                className={css.manageCatalogBtn}
                aria-label={openTaskCount > 0 ? `Manage catalog, ${count(openTaskCount)} tasks need review` : "Manage catalog"}
              >
                <IconClipboardList size={15} aria-hidden />
                Manage catalog
                {openTaskCount > 0 ? (
                  <span className={css.manageCatalogBadge} aria-hidden>
                    {count(openTaskCount)}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {canManage ? (
              <Link href="/products/scan" className={css.manageCatalogBtn}>
                <IconBarcodeScan size={15} aria-hidden />
                Scan barcodes
              </Link>
            ) : null}
            {canManage ? (
              <ActionButton icon={<IconPlus size={15} />} onClick={() => openAdd()}>
                Add product
              </ActionButton>
            ) : null}
          </>
        }
      />

      <div className={css.mainCol}>
        <CatalogTabs
          active={scope === "reference" ? "reference" : "mine"}
          onScopeChange={changeScope}
          rangedCount={summary?.total}
          referenceCount={summary?.reference}
          canViewMine={canViewMine}
          canViewReference={canViewReference}
        />

        <ListToolbar>
          <ListToolbarFilters>
            <ProductsFilterPanel
              facets={filterFacets}
              applied={appliedFilters}
              onApply={setFilters}
              hasBranch={hasBranch}
              scope={scope === "reference" ? "reference" : "mine"}
            />
            <div className={customersCss.listSearch} role="search">
              <IconSearch size={15} className={customersCss.listSearchIcon} aria-hidden />
              <input
                type="search"
                className={`${customersCss.listSearchInput} ${css.scanInput}`}
                placeholder={scope === "reference" ? "Name, generic or registration" : "Scan, name or generic"}
                aria-label="Search products"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void openScanned(search);
                }}
              />
              {scope === "reference" ? null : <IconBarcodeScan size={16} className={css.scanIcon} aria-hidden />}
            </div>
            {scope === "reference" ? null : (
              <FilterChips<Chip>
                label="Which products"
                chips={chips}
                active={view === "no_price" ? null : (view ?? "all")}
                onChange={(id) => setView(id === "all" || id === view ? null : id)}
              />
            )}
          </ListToolbarFilters>
          <ListToolbarActions>
            {scope === "mine" && (canManage || canPrice) ? (
              <Link href={quickEditHref} className={gridCss.toolButton}>
                <IconTable size={15} aria-hidden />
                Quick edit
              </Link>
            ) : null}
            <div className={profileCss.more}>
              <RowMenu label="the product list" actions={menu} />
            </div>
          </ListToolbarActions>
        </ListToolbar>

        {(
          [
            ["error", list.listError, undefined],
            ["warning", list.secondaryError, undefined],
            ["error", exportError, () => setExportError(null)],
            ["error", referenceError, () => setReferenceError(null)],
            ["success", referenceNotice, () => setReferenceNotice(null)],
            ["error", bulk.error, bulk.dismissError],
            ["success", bulk.notice, bulk.dismissNotice],
          ] as const
        ).map(([variant, text, dismiss], i) =>
          text ? (
            <Alert key={i} variant={variant} className={css.listAlert} onClose={dismiss}>
              {text}
            </Alert>
          ) : null,
        )}

        {/* Same shell as the filter banner above: both say "a subset of this page is in
            play, here is how to drop it". They used to look like two unrelated systems. */}
        {canWrite && selectedIds.size > 0 && (
          <div
            className={css.selectionBar}
            role="region"
            aria-label="Selected products"
          >
            <div className={css.selectionMain}>
              <span className={css.selectionSummary}>
                {selectedIds.size.toLocaleString(DISPLAY_LOCALE)} product
                {selectedIds.size === 1 ? "" : "s"} selected
              </span>
              {/* Only offered for the register tab. "Deactivate all 4,000 matching" is not an
                  action anyone means to take, and the range-exit policy is per-product by
                  design — it needs each product's stock and history to decide. */}
              {scope === "reference" && list.total > list.products.length && (
                <button
                  type="button"
                  className={css.selectionLink}
                  disabled={bulk.running !== null}
                  onClick={() => runBulkOnAllMatching("range")}
                >
                  Add all {list.total.toLocaleString(DISPLAY_LOCALE)} matching instead
                </button>
              )}
            </div>

            <div className={css.selectionActions}>
              {scope === "reference" ? (
                <button
                  type="button"
                  className={css.selectionBtnPrimary}
                  disabled={applyingAdd}
                  onClick={() => void startReferenceAdd([...selectedIds])}
                >
                  <IconPlus size={14} />
                  {applyingAdd ? "Adding…" : "Add to my products"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={css.selectionBtn}
                    disabled={bulk.running !== null}
                    onClick={() => runBulk("activate")}
                  >
                    <IconCheck size={14} />
                    {bulk.running === "activate" ? "Activating…" : "Activate"}
                  </button>
                  <button
                    type="button"
                    className={css.selectionBtn}
                    disabled={bulk.running !== null}
                    onClick={() => runBulk("deactivate")}
                  >
                    <IconPause size={14} />
                    {bulk.running === "deactivate"
                      ? "Deactivating…"
                      : "Deactivate"}
                  </button>
                  <button
                    type="button"
                    className={css.selectionBtn}
                    disabled={bulk.running !== null}
                    onClick={() => setOrganiseMode("category")}
                  >
                    <IconGrid size={14} />
                    Category
                  </button>
                  <button
                    type="button"
                    className={css.selectionBtn}
                    disabled={bulk.running !== null}
                    onClick={() => setOrganiseMode("tags")}
                  >
                    <IconTag size={14} />
                    Tags
                  </button>
                  <button type="button" className={css.selectionBtn} onClick={() => setPrinting([...selectedIds])}>
                    <IconPrinter size={14} />
                    Print labels
                  </button>
                  <button
                    type="button"
                    className={css.selectionBtn}
                    disabled={bulk.running !== null}
                    onClick={() => void runRangeExit([...selectedIds])}
                    data-tooltip="Register medicines go back to the reference catalog; your own products are deactivated instead"
                  >
                    <IconArchive size={14} />
                    Stop selling
                  </button>
                </>
              )}
              <button
                type="button"
                className={css.selectionClear}
                onClick={() => setSelectedIds(new Set())}
              >
                Clear selection
              </button>
            </div>
          </div>
        )}

        <ActiveFilterBanner
          active={filtersActive || Boolean(importScopeId) || view === "no_price"}
          summary={`${importScopeId ? "From one import" : "Filtered"} · ${count(list.total)} product${list.total === 1 ? "" : "s"}`}
          pills={activeFilterPills}
          onClear={() => {
            if (importScopeId) router.replace(scope === "reference" ? "/products?scope=reference" : "/products", { scroll: false });
            else clearFilters();
          }}
          clearTooltip="Clear the filters"
        />

        <ProductTable
          products={list.products}
          total={list.total}
          loading={list.loading}
          page={page}
          sortBy={sortBy}
          sortDir={sortDir}
          visibleColumns={visibleColumns}
          categories={categories}
          canWrite={canManage || canPrice}
          canDelete={can("products.delete")}
          scope={scope}
          selectedIds={canWrite ? selectedIds : undefined}
          onSelectionChange={canWrite ? setSelectedIds : undefined}
          onPageChange={setPage}
          onSort={(key: string, dir: SortDir | null) => setSort(key, dir)}
          onRowClick={openProduct}
          onEdit={(row) => setOpened({ row, edit: true })}
          onDelete={remove.ask}
          onAddReference={scope === "reference" && canManage ? openAdd : undefined}
          addedReferenceIds={addedIds}
          emptyActions={
            !debouncedSearch && !view && activeFilterPills.length === 0 ? (
              <StartTiles
                label="Ways to add products"
                tiles={[
                  ...(can("products.import")
                    ? [
                        {
                          key: "import",
                          icon: <IconUpload size={20} />,
                          title: "Import your product list",
                          description: "A spreadsheet from your old system, with stock",
                          href: "/products/import",
                        },
                      ]
                    : []),
                  {
                    key: "register",
                    icon: <IconSearch size={20} />,
                    title: "Pick from the NMRA register",
                    description: "Every medicine registered in Sri Lanka",
                    onClick: () => changeScope("reference"),
                  },
                  ...(canWrite
                    ? [
                        {
                          key: "add",
                          icon: <IconPlus size={20} />,
                          title: "Add one by hand",
                          description: "For items not on the register",
                          onClick: () => openAdd(),
                        },
                      ]
                    : []),
                  ...exampleTile,
                ]}
              />
            ) : undefined
          }
        />
      </div>

      {opened ? (
        <ProductSheet
          key={opened.row.id}
          row={opened.row}
          startEditing={opened.edit}
          canManage={canManage}
          canPrice={canPrice}
          orderHref={can("purchasing.manage") ? `/purchasing?productId=${opened.row.id}&action=create-po` : null}
          pageHref={productDetailPath(opened.row.id, {
            return: listQueryString ? `/products?${listQueryString}` : "/products",
          })}
          onClose={() => setOpened(null)}
          onChanged={list.reload}
        />
      ) : null}

      {adding ? (
        <AddProductSheet
          reference={adding.reference}
          startWith={adding.startWith}
          may={{
            canPrice,
            canStock: can("inventory.manage"),
            canDraftStock: can("products.import") && can("costs.view"),
            canImport: can("products.import"),
            canUpload: can("uploads.image"),
          }}
          onClose={() => setAdding(null)}
          onAdded={(product) => {
            setAddedIds((prev) => new Set([...prev, product.id]));
            list.reload();
            reloadTaskSummary();
          }}
          onOpen={(product) => {
            setAdding(null);
            setOpened({ row: product, edit: false });
          }}
          onSeeRegister={(text) => {
            setAdding(null);
            router.push(`/products?${new URLSearchParams({ scope: "reference", q: text })}`);
          }}
        />
      ) : null}

      {printing ? (
        <PrintLabelsDialog
          productIds={printing}
          canMake={canManage}
          onClose={() => setPrinting(null)}
          onMade={list.reload}
        />
      ) : null}

      <ColumnPicker
        open={columnsOpen}
        scope={scope}
        visible={visibleColumns}
        onChange={(next) => {
          setVisibleColumns(next);
          saveVisibleColumns(scope, next);
        }}
        onClose={() => setColumnsOpen(false)}
      />

      <ReferenceAddReviewModal
        open={addPreview !== null}
        preview={addPreview}
        applying={applyingAdd}
        onCancel={() => {
          setAddPreview(null);
          setAddPending([]);
        }}
        onConfirm={() => void applyReferenceAdd(addPending, true)}
      />

      <NmraImportModal
        open={importModal !== null}
        mode={importModal ?? "nmra"}
        onClose={() => setImportModal(null)}
        onImported={() => {
          list.reload();
          refreshMeta();
        }}
      />

      <BulkOrganiseModal
        mode={organiseMode}
        target={bulkTarget}
        selectionCount={selectedIds.size}
        categories={categories}
        tags={tags}
        running={bulk.running !== null}
        onPreview={bulk.preview}
        onApply={applyOrganise}
        onClose={() => setOrganiseMode(null)}
      />

      <ProductDeleteDialog remove={remove} />
    </div>
  );
}
