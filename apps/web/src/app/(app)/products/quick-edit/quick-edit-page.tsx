"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconArrowLeft, IconCheck, IconSearch, IconTag } from "@/components/icons";
import {
  ActionButton,
  FilterChips,
  ListToolbar,
  ListToolbarActions,
  ListToolbarFilters,
  Modal,
  ModalButton,
  ModalFooter,
  PageHeader,
} from "@/components/ui";
import { TablePager } from "@/components/ui/table-pager";
import { apiJson } from "@/lib/auth-client";
import { hasPermission, usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import customersCss from "../../customers/customers.module.css";
import { productsApi } from "../api/products-api";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Option } from "../components/product-edit-form";
import record from "../components/product-record.module.css";
import { buildProductFilterParams } from "../hooks/use-products-list";
import { useProductsUrlState } from "../hooks/use-products-url-state";
import { ProductsFilterPanel, productFiltersAreActive, type FilterFacets } from "../products-filter-panel";
import pageCss from "../products.module.css";
import type { QuickEditCounts, QuickEditRow, QuickEditView } from "../types";
import { genericAndMaker, marginOf, readPrice } from "../utils/product-words";
import {
  bringUpToDate,
  changeOf,
  isChanged,
  refusalField,
  review,
  rowProblems,
  savedText,
  typeInto,
  type Drafts,
  type Field,
  type RowDraft,
} from "../utils/quick-edit-model";
import { saveQuickEdit } from "../utils/save-quick-edit";
import { PercentDialog } from "./percent-dialog";
import css from "./quick-edit.module.css";

const PAGE_SIZE = 25;
const VIEWS: readonly QuickEditView[] = ["no_price", "over_max", "low_margin"];
const count = (n: number) => n.toLocaleString(DISPLAY_LOCALE);
const figure = (value: string) =>
  Number(value).toLocaleString(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Prices, reorder levels and barcodes of many products, typed like a spreadsheet (PD1 #559). What
 * is typed stays through a search or a page change, and nothing is saved until Save is pressed.
 */
export function QuickEditPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { branchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const can = (key: string) => hasPermission(permissionKeys, [key]);
  const canManage = can("products.manage");
  const canPrice = can("products.price");
  const canViewCost = can("costs.view");

  const url = useProductsUrlState();
  const shown = searchParams.get("show");
  const view = VIEWS.find((id) => id === shown) ?? null;

  const [search, setSearch] = useState(url.q);
  const [rows, setRows] = useState<QuickEditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState<QuickEditCounts | null>(null);
  const [facets, setFacets] = useState<FilterFacets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Drafts>(() => new Map());
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [applyTo, setApplyTo] = useState<"stock" | "deliveries">("stock");
  const [choosing, setChoosing] = useState(false);
  const [percentOpen, setPercentOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const turn = useRef(0);
  const gridRef = useRef<HTMLTableSectionElement>(null);

  const filterParams = (() => {
    const params = buildProductFilterParams({
      q: url.q, filters: url.appliedFilters, scope: "mine", sortBy: url.sortBy || "name", sortDir: url.sortDir,
    });
    if (view) params.set("view", view);
    return params.toString();
  })();

  const load = useCallback(() => {
    const mine = ++turn.current;
    setLoading(true);
    productsApi
      .quickEdit(`${filterParams}&skip=${(url.page - 1) * PAGE_SIZE}&take=${PAGE_SIZE}`)
      .then((data) => {
        if (mine !== turn.current) return;
        setRows(data.items);
        setTotal(data.total);
        // What is typed stays, and so does the price it was typed over.
        setDrafts((now) => {
          const next = new Map(now);
          for (const row of data.items) {
            const draft = next.get(row.id);
            if (draft) next.set(row.id, bringUpToDate(draft, row));
          }
          return next;
        });
      })
      .catch((err) => mine === turn.current && setError(err instanceof Error ? err.message : "Couldn't load the products"))
      .finally(() => mine === turn.current && setLoading(false));
  }, [filterParams, url.page]);
  const loadCounts = useCallback(() => {
    productsApi.quickEditCounts().then(setCounts, () => setCounts(null));
  }, []);

  useEffect(() => {
    load();
    return () => {
      turn.current += 1;
    };
  }, [load, branchId]);
  useEffect(() => loadCounts(), [loadCounts, branchId]);
  useEffect(() => {
    apiJson<FilterFacets>("/catalog/facets?status=all&rangeStatus=RANGED").then(setFacets, () => setFacets(null));
  }, []);

  const { q, setQ } = url;
  useEffect(() => setSearch(q), [q]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (search.trim() !== q) setQ(search);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [search, q, setQ]);

  const { twice, changed, ready, toFix } = useMemo(() => review(drafts), [drafts]);
  const dirty = changed.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const type = (row: QuickEditRow, field: Field, text: string) => {
    setNotice(null);
    setDrafts((now) => typeInto(now, row, field, text));
  };

  /** Enter and the arrows move down a column; a scanner's Enter does the same. */
  function move(e: KeyboardEvent<HTMLInputElement>, field: Field, at: number) {
    const by = e.key === "Enter" ? (e.shiftKey ? -1 : 1) : e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const next = gridRef.current?.querySelector<HTMLInputElement>(`[data-cell="${field}-${at + by}"]`);
    next?.focus();
    next?.select();
  }

  async function save() {
    if (saving || ready.length === 0) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const changes = ready.map(changeOf);
    const results = await saveQuickEdit(changes, { applyTo, source: "quick_edit" });
    const byId = new Map(results.map((result) => [result.productId, result]));
    const saved = results.filter((result) => result.ok).length;
    setDrafts((now) => {
      const next = new Map<string, RowDraft>();
      for (const [id, draft] of now) {
        const result = byId.get(id);
        if (!result) next.set(id, draft);
        else if (!result.ok) {
          const change = changes.find((row) => row.productId === id)!;
          const message = result.code === "BARCODE_TAKEN" ? result.message.split(". ")[0]! : result.message;
          next.set(id, { ...draft, refused: { field: refusalField(result.code, change), message, code: result.code } });
        }
      }
      return next;
    });
    if (saved) setNotice(`${count(saved)} product${saved === 1 ? "" : "s"} saved.`);
    if (saved < results.length) {
      setError(`${count(results.length - saved)} couldn't be saved. The reason is beside each one.`);
    }
    setSaving(false);
    load();
    loadCounts();
  }

  function leave(href: string) {
    if (dirty) setLeavingTo(href);
    else router.push(href);
  }

  const setView = (id: "all" | QuickEditView) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id === "all" || id === view) params.delete("show");
    else params.set("show", id);
    params.delete("page");
    const qs = params.toString();
    router.replace(qs ? `/products/quick-edit?${qs}` : "/products/quick-edit", { scroll: false });
  };
  const chips = [
    { id: "all" as const, label: "All", count: counts?.total ?? null },
    { id: "no_price" as const, label: "No price", count: counts?.noPrice ?? null },
    { id: "over_max" as const, label: "Over the maximum", count: counts?.overMaximum ?? null },
    ...(canViewCost
      ? [{ id: "low_margin" as const, label: "Low margin", count: counts?.lowMargin ?? null, hint: "Less than 15% of the price is left after cost" }]
      : []),
  ];

  const filtered = Boolean(view || url.q || productFiltersAreActive(url.appliedFilters));
  const everyRow = rows.length > 0 && rows.every((row) => selected.has(row.id));
  const toggle = (ids: string[], on: boolean) =>
    setSelected((now) => {
      const next = new Set(now);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <div className={pageCss.page}>
      <PageHeader
        title="Quick edit"
        description="Type down a column like a spreadsheet. Enter moves to the next product, Tab to the next box."
        actions={
          <ActionButton variant="secondary" icon={<IconArrowLeft size={15} />} onClick={() => leave("/products")}>
            Back to the list
          </ActionButton>
        }
      />

      <ListToolbar>
        <ListToolbarFilters>
          <ProductsFilterPanel
            facets={facets ? { ...facets, categories: facets.categories ?? [], tags: facets.tags ?? [] } : null}
            applied={url.appliedFilters}
            onApply={url.setFilters}
            hasBranch={Boolean(branchId)}
            scope="mine"
          />
          <div className={customersCss.listSearch} role="search">
            <IconSearch size={15} className={customersCss.listSearchIcon} aria-hidden />
            <input
              type="search"
              className={customersCss.listSearchInput}
              placeholder="Scan, name or generic"
              aria-label="Search products"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <FilterChips<"all" | QuickEditView> label="Which products" chips={chips} active={view ?? "all"} onChange={setView} />
        </ListToolbarFilters>
        <ListToolbarActions>
          {canPrice ? (
            <button type="button" className={css.toolButton} disabled={dirty} title={dirty ? "Save or undo what you typed first" : undefined} onClick={() => setPercentOpen(true)}>
              <IconTag size={15} aria-hidden />
              Change prices by %
            </button>
          ) : null}
        </ListToolbarActions>
      </ListToolbar>

      {error ? <Alert variant="error" onClose={() => setError(null)}>{error}</Alert> : null}

      <div className={record.card}>
        <div className={css.scroll}>
          <table className={css.grid} aria-busy={loading}>
            <thead>
              <tr>
                <th scope="col" className={css.pick}>
                  <input
                    type="checkbox"
                    aria-label="Select every product on this page"
                    checked={everyRow}
                    onChange={(e) => toggle(rows.map((row) => row.id), e.target.checked)}
                  />
                </th>
                <th scope="col">Product</th>
                {canViewCost ? (
                  <th scope="col" className={`${css.cost} ${css.end}`}>
                    Last cost
                  </th>
                ) : null}
                <th scope="col" className={css.priceCol}>
                  Price, LKR
                </th>
                {canViewCost ? (
                  <th scope="col" className={`${css.margin} ${css.end}`}>
                    Margin
                  </th>
                ) : null}
                <th scope="col" className={css.reorderCol}>
                  Reorder at
                </th>
                <th scope="col" className={css.codeCol}>
                  Barcode
                </th>
              </tr>
            </thead>
            <tbody ref={gridRef}>
              {rows.map((row, at) => {
                const draft = drafts.get(row.id) ?? { row };
                const problems = rowProblems(draft, twice);
                const cell = (field: Field, label: string, off: boolean, extra: { inputMode?: "decimal" | "numeric"; placeholder?: string } = {}) => {
                  const edited = isChanged(draft, field);
                  const text = draft[field] ?? savedText(row, field);
                  return (
                    <input
                      {...extra}
                      data-cell={`${field}-${at}`}
                      aria-label={`${label} of ${row.name}`}
                      aria-invalid={problems[field] ? true : undefined}
                      aria-describedby={problems[field] ? `${field}-${row.id}` : undefined}
                      autoComplete="off"
                      disabled={off || saving}
                      value={text}
                      className={`${css.cell} ${css[field]}${problems[field] ? ` ${css.wrong}` : edited ? ` ${css.edited}` : ""}${
                        field === "barcode" && !text ? ` ${css.missing}` : ""
                      }`}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => type(row, field, e.target.value)}
                      onKeyDown={(e) => move(e, field, at)}
                    />
                  );
                };
                const say = (field: Field) =>
                  problems[field] ? (
                    <span id={`${field}-${row.id}`} className={css.bad} role="alert">
                      {problems[field]}
                    </span>
                  ) : null;
                const price = isChanged(draft, "price") ? readPrice(draft.price!) : row.sellingPrice ? Number(row.sellingPrice) : null;
                const margin = marginOf(price, row.lastCost ? Number(row.lastCost) : null);
                return (
                  <tr key={row.id}>
                    <td className={css.pick}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        checked={selected.has(row.id)}
                        onChange={(e) => toggle([row.id], e.target.checked)}
                      />
                    </td>
                    <td>
                      <span className={css.name}>{row.name}</span>
                      <span className={css.sub}>
                        {[
                          genericAndMaker({ ...row, genericName: row.manufacturer || row.brandName ? null : row.genericName })[0] ?? row.categories?.[0]?.name,
                          row.qtyOnHand == null ? null : `${count(row.qtyOnHand)} in stock`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    {canViewCost ? <td className={`${css.end} ${css.quiet}`}>{row.lastCost ? figure(row.lastCost) : "None"}</td> : null}
                    <td>
                      <span className={css.priceCell}>
                        {cell("price", "Price", !canPrice, { inputMode: "decimal" })}
                        {say("price") ??
                          (isChanged(draft, "price") ? (
                            <span className={css.was}>{draft.row.sellingPrice ? `Was ${figure(draft.row.sellingPrice)}` : "Had no price"}</span>
                          ) : row.hasBranchPrice ? (
                            <span className={css.was}>{row.price ? `${figure(row.price)} at this branch` : null}</span>
                          ) : row.maxRetailPrice && row.sellingPrice && Number(row.sellingPrice) > Number(row.maxRetailPrice) ? (
                            <span className={css.bad}>Over the maximum, {figure(row.maxRetailPrice)}</span>
                          ) : null)}
                      </span>
                    </td>
                    {canViewCost ? <td className={css.end}>{margin === null ? <span className={css.quiet}>–</span> : `${margin}%`}</td> : null}
                    <td>
                      {cell("reorder", "Reorder level", !canManage, { inputMode: "numeric" })}
                      {say("reorder")}
                    </td>
                    <td>
                      {cell("barcode", "Barcode", !canManage, { placeholder: "Scan to fill" })}
                      {say("barcode")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <p className={record.empty} role="status">
            {loading ? "Loading the products…" : filtered ? "Nothing matches. Clear the search or the filters." : "Add a product first, then edit many here."}
          </p>
        ) : null}
        <TablePager page={url.page} pageSize={PAGE_SIZE} total={total} onPageChange={url.setPage} />
      </div>

      {/* In sight wherever the page is scrolled to: what was saved, and what is still to save. */}
      {dirty || notice ? (
        <div className={css.foot} data-sticky-foot>
          {notice ? <Alert variant="success" onClose={() => setNotice(null)}>{notice}</Alert> : null}
          {dirty ? (
            <div className={css.bar} role="region" aria-label="Changes to save">
              <div className={css.barText}>
                <p className={css.barTitle} aria-live="polite">
                  {count(changed.length)} product{changed.length === 1 ? "" : "s"} changed
                  {toFix ? <span className={css.barBad}> · {count(toFix)} need{toFix === 1 ? "s" : ""} fixing</span> : null}
                </p>
                {canPrice ? (
                  <p className={css.sub}>
                    {applyTo === "stock"
                      ? "New prices apply to all stock, at every branch without its own price."
                      : "New prices apply to new deliveries only. Stock on the shelf keeps its price."}{" "}
                    <button type="button" className={record.linkButton} onClick={() => setChoosing(true)}>
                      Change
                    </button>
                  </p>
                ) : null}
              </div>
              <ActionButton variant="secondary" disabled={saving} onClick={() => setDrafts(new Map())}>
                Undo all
              </ActionButton>
              <ActionButton icon={<IconCheck size={15} />} disabled={saving || ready.length === 0} onClick={() => void save()}>
                {saving ? "Saving…" : toFix ? `Save ${count(ready.length)} ready` : ready.length === 1 ? "Save" : `Save all ${count(ready.length)}`}
              </ActionButton>
            </div>
          ) : null}
        </div>
      ) : null}

      <Modal
        open={choosing}
        onClose={() => setChoosing(false)}
        title="Which stock gets the new prices"
        footer={
          <ModalFooter>
            <ModalButton variant="primary" onClick={() => setChoosing(false)}>
              Done
            </ModalButton>
          </ModalFooter>
        }
      >
        <div className={record.options} role="radiogroup" aria-label="Which stock gets the new prices">
          <Option name="grid-apply" checked={applyTo === "stock"} onPick={() => setApplyTo("stock")} title="All stock, from now" sub="Counters get it at their next sync." />
          <Option name="grid-apply" checked={applyTo === "deliveries"} onPick={() => setApplyTo("deliveries")} title="New deliveries only" sub="Stock on the shelf keeps the printed price" />
        </div>
      </Modal>

      {percentOpen ? (
        <PercentDialog
          listParams={filterParams}
          listWords={filtered ? `All ${count(total)} in this list` : "Every product you sell"}
          selected={selected}
          onClose={() => setPercentOpen(false)}
          onSaved={(message, failed) => {
            setPercentOpen(false);
            setSelected(new Set());
            if (failed) setError(message);
            else setNotice(message);
            load();
            loadCounts();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={leavingTo !== null}
        title="Leave without saving?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onCancel={() => setLeavingTo(null)}
        onConfirm={() => {
          const to = leavingTo!;
          setLeavingTo(null);
          setDrafts(new Map());
          router.push(to);
        }}
      >
        <p>
          {count(changed.length)} product{changed.length === 1 ? " is" : "s are"} changed and not saved yet.
        </p>
      </ConfirmDialog>
    </div>
  );
}
