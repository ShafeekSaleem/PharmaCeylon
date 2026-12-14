"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import { IconBox, IconDownload, IconPlus, IconSearch, IconUpload } from "@/components/icons";
import { ActionButton, DataTable, PageHeader, StartTiles, usePracticeExampleTile, type Column } from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import { usePurchasingAccess } from "../purchasing/hooks/use-purchasing-access";
import layoutCss from "../purchasing/purchasing.module.css";
import { CreateSupplierModal } from "./components/create-supplier-modal";
import { SupplierDetailModal, type SupplierTab } from "./components/supplier-detail-modal";
import { PAYMENT_TERMS_OPTIONS, TYPE_OPTIONS } from "./constants";
import { useSupplierSummary } from "./hooks/use-supplier-summary";
import { useSuppliersList } from "./hooks/use-suppliers";
import {
  SUPPLIER_CHIPS,
  chipCounts,
  chipFromParams,
  lastOrderLines,
  matchesChip,
  owedNote,
  supplierAlertLine,
  supplierNextStep,
  supplierSubLine,
  type SupplierChip,
} from "./supplier-rows";
import scss from "./suppliers.module.css";
import { PAGE_SIZE, type PaymentTermsFilter, type SupplierListItem, type SupplierTypeFilter } from "./types";
import { exportSuppliersCsv, formatMoney, formatTerms, hasSupplierWriteAccess } from "./utils";

export default function SuppliersPage() {
  return (
    <Suspense fallback={<div className={layoutCss.loading}>Loading suppliers…</div>}>
      <SuppliersContent />
    </Suspense>
  );
}

function SuppliersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, branchId } = useAuth();
  const canWrite = hasSupplierWriteAccess(user, branchId);
  const purchasing = usePurchasingAccess();
  // Ordering commits the pharmacy to a price, so it takes the cost permission as Purchasing does.
  const canOrder = purchasing.canManage && purchasing.canViewCost;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [chip, setChip] = useState<SupplierChip>("all");
  const [typeFilter, setTypeFilter] = useState<SupplierTypeFilter>("all");
  const [termsFilter, setTermsFilter] = useState<PaymentTermsFilter>("all");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const exampleTile = usePracticeExampleTile();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<SupplierTab>("overview");
  const [detailStartInEdit, setDetailStartInEdit] = useState(false);

  useEffect(() => {
    const supplierParam = searchParams.get("supplier");
    if (supplierParam) {
      setDetailStartInEdit(false);
      setDetailTab("overview");
      setDetailId(supplierParam);
    }
    const fromLink = chipFromParams(new URLSearchParams(searchParams.toString()));
    if (fromLink) setChip(fromLink);
  }, [searchParams]);

  function clearSupplierParam() {
    if (!searchParams.get("supplier")) return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("supplier");
    const qs = next.toString();
    router.replace(qs ? `/suppliers?${qs}` : "/suppliers");
  }

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, chip, typeFilter, termsFilter]);

  // Status is a chip, filtered here, so every chip can show its count.
  const suppliers = useSuppliersList({
    q: debouncedSearch,
    status: "all",
    type: typeFilter,
    paymentTermsDays: termsFilter,
  });
  const summary = useSupplierSummary("this_month");

  const counts = useMemo(() => chipCounts(suppliers.rows), [suppliers.rows]);
  const filteredRows = useMemo(() => suppliers.rows.filter((r) => matchesChip(r, chip)), [suppliers.rows, chip]);
  const alertLine = useMemo(() => supplierAlertLine(suppliers.rows), [suppliers.rows]);

  const hasActiveFilters = !!debouncedSearch || chip !== "all" || typeFilter !== "all" || termsFilter !== "all";

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [page, filteredRows]);

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setChip("all");
    setTypeFilter("all");
    setTermsFilter("all");
  }

  function reloadAll() {
    void suppliers.reload();
    void summary.reload();
  }

  function openSupplier(id: string, tab: SupplierTab = "overview") {
    setDetailStartInEdit(false);
    setDetailTab(tab);
    setDetailId(id);
  }

  const columns: Column<SupplierListItem>[] = useMemo(
    () => [
      {
        key: "supplier",
        header: "Supplier",
        render: (row) => (
          <div className={layoutCss.cellStack}>
            <span className={scss.nameRow}>
              <button type="button" className={scss.supplierName} onClick={() => openSupplier(row.id)}>
                {row.name}
              </button>
              {row.status === "on_hold" ? <span className={scss.holdFlag}>On hold</span> : null}
              {row.status === "inactive" ? <span className={scss.inactiveFlag}>Inactive</span> : null}
            </span>
            <span className={layoutCss.cellSub}>{supplierSubLine(row)}</span>
          </div>
        ),
      },
      {
        key: "contact",
        header: "Contact",
        render: (row) => (
          <div className={layoutCss.cellStack}>
            <span>{row.phone || row.contactName || "—"}</span>
            {row.email ? <span className={layoutCss.cellSub}>{row.email}</span> : null}
          </div>
        ),
      },
      {
        key: "terms",
        header: "Terms",
        render: (row) => formatTerms(row.paymentTermsDays),
      },
      {
        key: "owed",
        header: "We owe",
        align: "right",
        render: (row) => {
          const note = owedNote(row);
          return (
            <div className={scss.owedCell}>
              <span className={layoutCss.cellValue}>{formatMoney(row.outstanding)}</span>
              <span className={note.late ? layoutCss.cellLate : layoutCss.cellSub}>{note.text}</span>
            </div>
          );
        },
      },
      {
        key: "lastOrder",
        header: "Last order",
        render: (row) => {
          const lines = lastOrderLines(row);
          return (
            <div className={layoutCss.cellStack}>
              <span>{lines.date}</span>
              {lines.month ? <span className={layoutCss.cellSub}>{lines.month}</span> : null}
            </div>
          );
        },
      },
      {
        key: "next",
        header: "Next step",
        align: "right",
        render: (row) => {
          const step = supplierNextStep(row, { canPay: purchasing.canPay, canOrder });
          if (step.kind === "order") {
            return (
              <Link href={step.href} className={layoutCss.nextLink}>
                {step.label}
              </Link>
            );
          }
          return (
            <button
              type="button"
              className={layoutCss.nextLink}
              onClick={() => openSupplier(row.id, step.kind === "pay" ? "money" : "overview")}
            >
              {step.label}
            </button>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [purchasing.canPay, canOrder],
  );

  const totals = summary.data?.totals;
  const period = summary.data?.period;
  const headerLead = totals
    ? [
        `We owe ${formatMoney(totals.totalPayable)}`,
        totals.overduePayable > 0 ? `${formatMoney(totals.overduePayable)} of it overdue` : "nothing overdue",
        `${totals.ordersThisMonth} order${totals.ordersThisMonth === 1 ? "" : "s"} this month${
          period ? ` for ${formatMoney(Math.round(period.purchaseValue)).replace(/\.00$/, "")}` : ""
        }`,
      ].join(" · ")
    : "Who the pharmacy buys from, what it owes them, and when it last ordered.";
  const showInvoicesLink = purchasing.canInvoice || purchasing.canPay;

  return (
    <div className={layoutCss.page}>
      <PageHeader
        subtitleOnly
        floatingActions
        description={
          <>
            {headerLead}
            {totals && showInvoicesLink ? (
              <>
                {" · "}
                <Link href="/purchasing/invoices">Supplier invoices</Link>
              </>
            ) : null}
            {alertLine ? <span className={layoutCss.headerAlert}>{alertLine}</span> : null}
          </>
        }
        actions={
          <>
            <ActionButton
              variant="secondary"
              icon={<IconDownload size={15} />}
              onClick={() => exportSuppliersCsv(filteredRows)}
              disabled={filteredRows.length === 0}
            >
              Export
            </ActionButton>
            {canWrite ? (
              <ActionButton
                variant="secondary"
                icon={<IconUpload size={15} />}
                onClick={() => router.push("/suppliers/import")}
              >
                Import
              </ActionButton>
            ) : null}
            {canWrite ? (
              <ActionButton icon={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
                New supplier
              </ActionButton>
            ) : null}
          </>
        }
      />

      {(suppliers.error || summary.error) && <Alert variant="error">{suppliers.error ?? summary.error}</Alert>}

      <section aria-label="Suppliers" className={layoutCss.ordersCard}>
        <div className={layoutCss.ordersToolbar}>
          <div className={layoutCss.searchWrap}>
            <IconSearch size={15} className={layoutCss.searchIcon} />
            <input
              type="search"
              className={layoutCss.searchInput}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, code, phone or email"
              aria-label="Search suppliers"
            />
          </div>
          <div role="group" aria-label="Supplier status" className={scss.chipRow}>
            {SUPPLIER_CHIPS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={chip === c.value}
                className={`${scss.statusChip}${chip === c.value ? ` ${scss.statusChipActive}` : ""}`}
                onClick={() => setChip((cur) => (cur === c.value && c.value !== "all" ? "all" : c.value))}
              >
                {c.label} <span className={scss.statusChipCount}>{counts[c.value]}</span>
              </button>
            ))}
          </div>
          <InventoryFilterSelect
            label="Type"
            value={typeFilter}
            options={TYPE_OPTIONS}
            onChange={(v) => setTypeFilter(v as SupplierTypeFilter)}
          />
          <InventoryFilterSelect
            label="Payment terms"
            value={termsFilter}
            options={PAYMENT_TERMS_OPTIONS}
            onChange={(v) => setTermsFilter(v as PaymentTermsFilter)}
          />
          {hasActiveFilters ? (
            <>
              <div className={layoutCss.toolbarSpacer} />
              <button type="button" className={layoutCss.clearLink} onClick={clearFilters}>
                Clear filters
              </button>
            </>
          ) : null}
        </div>

        <DataTable
          columns={columns}
          data={paged}
          rowKey={(r) => r.id}
          loading={suppliers.loading}
          page={page}
          pageSize={PAGE_SIZE}
          total={filteredRows.length}
          onPageChange={setPage}
          emptyTitle={hasActiveFilters ? "No suppliers match" : "No suppliers yet"}
          emptyDescription={
            hasActiveFilters
              ? "Try another status, type or terms, or clear the filters."
              : canWrite
                ? "Add a supplier to start ordering and tracking what you owe."
                : "Suppliers for this pharmacy will appear here."
          }
          emptyActions={
            hasActiveFilters ? undefined : (
              <StartTiles
                label="Ways to add suppliers"
                tiles={[
                  ...(canWrite
                    ? [
                        {
                          key: "import",
                          icon: <IconUpload size={20} />,
                          title: "Import suppliers",
                          description: "From an Excel or CSV file from your old system",
                          href: "/suppliers/import",
                        },
                        {
                          key: "add",
                          icon: <IconPlus size={20} />,
                          title: "Add one by hand",
                          description: "A name is enough to start ordering",
                          onClick: () => setCreateOpen(true),
                        },
                      ]
                    : []),
                  ...exampleTile,
                ]}
              />
            )
          }
          emptyIcon={<IconBox size={48} />}
          compact
        />
      </section>

      <CreateSupplierModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => {
          reloadAll();
          openSupplier(id);
        }}
      />

      <SupplierDetailModal
        open={!!detailId}
        supplierId={detailId}
        canWrite={canWrite}
        startInEdit={detailStartInEdit}
        startTab={detailTab}
        onStartInEditConsumed={() => setDetailStartInEdit(false)}
        onClose={() => {
          setDetailId(null);
          setDetailStartInEdit(false);
          clearSupplierParam();
        }}
        onChanged={reloadAll}
      />
    </div>
  );
}
