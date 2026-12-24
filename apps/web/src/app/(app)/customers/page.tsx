"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DISPLAY_LOCALE,
  LOYALTY_DIRECTORY_CLOSE,
  LOYALTY_DIRECTORY_EXPIRING,
  LOYALTY_DIRECTORY_LAPSING,
  LOYALTY_DIRECTORY_MEMBERS,
  LOYALTY_EXPIRING_DAYS,
  LOYALTY_LAPSING_DAYS,
  type LoyaltyMemberBadge,
  type LoyaltyMemberCounts,
  type LoyaltyTierView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconDownload, IconPlus, IconSearch, IconUpload, IconUsers } from "@/components/icons";
import {
  ActionButton,
  DataTable,
  PageHeader,
  StartTiles,
  StatusBadge,
  rowMenuColumn,
  usePracticeExampleTile,
  type Column,
  type SortDir,
} from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import { CustomerFormModal } from "./components/customer-form-modal";
import { CustomerPanel } from "./components/customer-panel";
import { CustomerPaymentDialog } from "./components/customer-payment-dialog";
import { RecordTabs, type RecordTab } from "./components/record-tabs";
import { boughtLabel, lastVisitLabel, owesLabel, prescriptionLine, visitsLabel } from "./customer-row-display";
import { exportAllCustomers } from "./export-customers";
import { useCustomersList } from "./hooks/use-customers";
import { loyaltyApi } from "./loyalty/loyalty-api";
import { formatPoints } from "./loyalty/loyalty-display";
import { TierBadge } from "./loyalty/tier-badge";
import { paymentNotice } from "./payments/payment-notice";
import {
  PAGE_SIZE,
  type Customer,
  type CustomerListItem,
  type CustomerStatusFilter,
} from "./types";
import css from "./customers.module.css";

const STATUS_TABS: { id: CustomerStatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "owes", label: "Owes money" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
];

/** Below this the panel would land under the whole list, so a row opens the full page instead. */
const NARROW_SCREEN = "(max-width: 1100px)";
const SEARCH_DELAY_MS = 250;

function isNarrow(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.(NARROW_SCREEN).matches);
}

const LINKED_LISTS = new Set<string>([
  LOYALTY_DIRECTORY_MEMBERS,
  LOYALTY_DIRECTORY_CLOSE,
  LOYALTY_DIRECTORY_LAPSING,
  LOYALTY_DIRECTORY_EXPIRING,
]);

/** `useSearchParams` needs a Suspense boundary for this route to stay static. */
export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersPageContent />
    </Suspense>
  );
}

function CustomersPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { permissionKeys } = usePermissions();
  const canCreate = permissionKeys.includes("customers.create");
  const canManage = permissionKeys.includes("customers.manage");
  const canCollect = permissionKeys.includes("customers.collect_payment");
  const canSeeRewards = permissionKeys.includes("loyalty.view");
  // C1 #397: the export and the spend behind a tier are for the owner and managers.
  const { canAccess } = useRoleAccess();
  const managesCustomers = canAccess(["owner", "manager"]);

  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  // Dec 21: a dashboard link can open the list already narrowed, e.g. `?status=owes`.
  const [status, setStatus] = useState<CustomerStatusFilter>(() => {
    const linked = searchParams.get("status");
    return linked === "owes" || linked === "active" || linked === "inactive" ? linked : "all";
  });
  const [page, setPage] = useState(1);
  // The rewards report and the dashboard card link to a follow-up list, e.g. `?loyalty=lapsing`.
  const [rewardsFilter, setRewardsFilter] = useState(() => {
    const linked = searchParams.get("loyalty") ?? "";
    return LINKED_LISTS.has(linked) ? linked : "";
  });
  const [tiers, setTiers] = useState<LoyaltyTierView[]>([]);
  const [memberCounts, setMemberCounts] = useState<LoyaltyMemberCounts | null>(null);
  const [programOn, setProgramOn] = useState(false);
  const [badges, setBadges] = useState<Map<string, LoyaltyMemberBadge>>(new Map());

  /** The name order staff picked for the rows on screen, or null for the list's own order. */
  const [nameOrder, setNameOrder] = useState<SortDir | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  /** Remounts the panel, so it re-reads a customer changed from the list. */
  const [panelVersion, setPanelVersion] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { rows, total, owing, views, everyone, loading, error, reload } = useCustomersList({
    q,
    status,
    page,
    loyalty: rewardsFilter,
  });
  // Sorted here, not in the table, so the arrow keys move through the rows in the order shown.
  const shownRows = useMemo(() => {
    if (!nameOrder) return rows;
    const sorted = [...rows].sort((a, b) => a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" }));
    return nameOrder === "desc" ? sorted.reverse() : sorted;
  }, [rows, nameOrder]);

  // An older deep link (`/customers?open=<id>`) now goes to the customer's own page.
  const openParam = searchParams.get("open");
  useEffect(() => {
    if (openParam) router.replace(`/customers/${openParam}`);
  }, [openParam, router]);

  // The search waits for a pause in typing, then starts again from the first page.
  useEffect(() => {
    if (searchInput === q) return;
    const timer = window.setTimeout(() => {
      setQ(searchInput);
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, q]);

  // C1 #397: the rewards filter lists the pharmacy's own tiers, with how many are in each.
  useEffect(() => {
    if (!canSeeRewards) return;
    let live = true;
    loyaltyApi
      .settings()
      .then((s) => {
        if (!live) return;
        setTiers(s.tiers);
        setProgramOn(s.enabled);
      })
      .catch(() => live && setTiers([]));
    // The counts only add to the filter, so an API without them leaves it as it was.
    loyaltyApi
      .memberCounts()
      .then((counts) => live && setMemberCounts(counts))
      .catch(() => live && setMemberCounts(null));
    return () => {
      live = false;
    };
  }, [canSeeRewards]);

  // Tier and points for the rows on screen, in one call per page.
  useEffect(() => {
    if (!canSeeRewards || rows.length === 0) {
      setBadges(new Map());
      return;
    }
    let live = true;
    loyaltyApi
      .badges(rows.map((r) => r.id))
      .then((res) => {
        if (live) setBadges(new Map(res.items.filter((b) => b.status === "active").map((b) => [b.customerId, b])));
      })
      .catch(() => live && setBadges(new Map()));
    return () => {
      live = false;
    };
  }, [canSeeRewards, rows]);

  const rewardsOptions = useMemo(() => {
    const inTier = new Map(memberCounts?.byTier.map((t) => [t.tierId, t.members]));
    return [
      { value: "", label: "Everyone" },
      { value: LOYALTY_DIRECTORY_MEMBERS, label: "All members", count: memberCounts?.members },
      ...tiers.map((t) => ({
        value: t.id,
        label: t.name,
        group: "By tier",
        count: memberCounts ? (inTier.get(t.id) ?? 0) : undefined,
      })),
      { value: LOYALTY_DIRECTORY_CLOSE, label: "Close to next tier", group: "To follow up" },
      { value: LOYALTY_DIRECTORY_LAPSING, label: `No visit in ${LOYALTY_LAPSING_DAYS} days`, group: "To follow up" },
      {
        value: LOYALTY_DIRECTORY_EXPIRING,
        label: `Points expiring in ${LOYALTY_EXPIRING_DAYS} days`,
        group: "To follow up",
      },
    ];
  }, [tiers, memberCounts]);
  const showRewards = canSeeRewards && (programOn || badges.size > 0);

  const narrowed = q.trim() !== "" || rewardsFilter !== "";
  const filtered = narrowed || status !== "all";
  const tabs: RecordTab<CustomerStatusFilter>[] = STATUS_TABS.map((tab) => ({ ...tab, count: views?.[tab.id] }));

  const closePanel = useCallback(() => setSelectedId(null), []);

  // A customer that left the list (another page, tab or search) closes their panel.
  useEffect(() => {
    if (!loading && selectedId && !rows.some((row) => row.id === selectedId)) setSelectedId(null);
  }, [loading, rows, selectedId]);

  // Esc closes the panel; up and down move to the next customer while it stays open.
  useEffect(() => {
    if (!selectedId) return;
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      // Leave keys to fields, open menus and dialogs.
      if (
        target?.closest(
          "input, textarea, select, [role='dialog'], [role='listbox'], [role='menu'], [aria-expanded='true']",
        ) ||
        document.querySelector("[role='dialog']")
      ) {
        return;
      }
      if (event.key === "Escape") {
        setSelectedId(null);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (target?.closest("aside")) return;
      const at = shownRows.findIndex((row) => row.id === selectedId);
      const next = shownRows[at + (event.key === "ArrowDown" ? 1 : -1)];
      if (!next) return;
      event.preventDefault();
      setSelectedId(next.id);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shownRows, selectedId]);

  const exampleTile = usePracticeExampleTile();

  function openCustomer(id: string) {
    if (isNarrow()) router.push(`/customers/${id}`);
    else setSelectedId(id);
  }

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(row: Customer) {
    setEditing(row);
    setFormOpen(true);
  }

  function clearFilters() {
    setSearchInput("");
    setQ("");
    setRewardsFilter("");
    setPage(1);
  }

  /** Something about a customer changed: re-read the list and an open panel. */
  function customerChanged() {
    void reload();
    setPanelVersion((v) => v + 1);
  }

  async function toggleActive(row: CustomerListItem) {
    setActionError(null);
    try {
      await apiJson(`/customers/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      customerChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Couldn't change the customer");
    }
  }

  async function exportList() {
    if (exporting) return;
    setExporting(true);
    setActionError(null);
    try {
      await exportAllCustomers({ q, status, loyalty: rewardsFilter }, showRewards);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Couldn't export the customers");
    } finally {
      setExporting(false);
    }
  }

  const nameColumn: Column<CustomerListItem> = {
    key: "fullName",
    header: "Customer",
    sortable: true,
    getValue: (r) => r.fullName,
    render: (r) => (
      <div className={css.nameCell}>
        <span className={css.nameRow}>
          <span className={css.nameMain} title={r.fullName}>
            {r.fullName}
          </span>
          {r.isActive ? null : <StatusBadge status="inactive" label="Inactive" />}
        </span>
        <span className={css.nameSub}>
          {(selectedId ? [r.phone ?? r.email] : [r.phone, r.email]).filter(Boolean).join(" · ") ||
            "No contact details"}
        </span>
      </div>
    ),
  };
  const rewardsColumn: Column<CustomerListItem> = {
    key: "rewards",
    header: "Rewards",
    width: "12rem",
    render: (r) => {
      const badge = badges.get(r.id);
      return badge ? (
        <span className={css.rewardsCell}>
          <TierBadge tier={badge.tier} />
          <span className={css.amount}>{formatPoints(badge.pointsBalance)}</span>
        </span>
      ) : (
        <Dash />
      );
    },
  };
  const visitColumn: Column<CustomerListItem> = {
    key: "lastVisit",
    header: "Last visit",
    width: "7rem",
    render: (r) => (
      <div className={css.nameCell}>
        <span className={r.lastVisitAt ? undefined : css.nameSub}>{lastVisitLabel(r)}</span>
        {visitsLabel(r) ? <span className={css.nameSub}>{visitsLabel(r)}</span> : null}
      </div>
    ),
  };
  const owesColumn: Column<CustomerListItem> = {
    key: "owes",
    header: "Owes",
    width: "9rem",
    align: "right",
    render: (r) => {
      const owed = owesLabel(r);
      return owed ? <span className={css.amount}>{owed}</span> : <Dash />;
    },
  };

  const columns: Column<CustomerListItem>[] = [
    nameColumn,
    ...(showRewards ? [rewardsColumn] : []),
    visitColumn,
    {
      key: "bought",
      header: "Bought",
      width: "12rem",
      align: "right",
      render: (r) => {
        const bought = boughtLabel(r);
        const badge = managesCustomers ? badges.get(r.id) : undefined;
        if (!bought) return <Dash />;
        return (
          <div className={css.nameCell}>
            <span className={css.amount}>{bought}</span>
            {badge ? (
              <span className={css.nameSub}>{formatMoney(badge.qualifyingSpend)} in 12 months</span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "prescriptions",
      header: "Prescriptions",
      width: "9rem",
      render: (r) => {
        const line = prescriptionLine(r);
        if (line.main === "None") return <Dash />;
        return (
          <div className={css.nameCell}>
            <span>{line.main}</span>
            {line.runsOut ? <span className={css.runsOut}>{line.runsOut}</span> : null}
          </div>
        );
      },
    },
    owesColumn,
    rowMenuColumn<CustomerListItem>(
      (r) => [
        { label: "Open full page", onClick: () => router.push(`/customers/${r.id}`) },
        ...(canManage ? [{ label: "Edit", onClick: () => openEdit(r) }] : []),
        ...(canCollect && owesLabel(r) ? [{ label: "Take a payment", onClick: () => setPayingId(r.id) }] : []),
        ...(canManage
          ? [
              {
                label: r.isActive ? "Deactivate" : "Reactivate",
                onClick: () => void toggleActive(r),
                separated: true,
                hint: r.isActive ? "Keeps their history; hides them from the counter picker." : undefined,
              },
            ]
          : []),
      ],
      (r) => r.fullName,
    ),
  ];
  // With the panel open the list folds to what identifies a customer, so both fit side by side.
  const narrowColumns: Column<CustomerListItem>[] = [
    nameColumn,
    ...(showRewards ? [rewardsColumn] : []),
    visitColumn,
    owesColumn,
  ];

  const count = everyone ?? 0;
  const description =
    everyone === null
      ? "What they bought, their prescriptions and what they owe."
      : `${count.toLocaleString(DISPLAY_LOCALE)} customer${count === 1 ? "" : "s"}${
          owing && owing.count > 0
            ? ` · ${formatMoney(owing.total)} owed on credit by ${owing.count.toLocaleString(DISPLAY_LOCALE)} of them`
            : ""
        }`;

  return (
    <div>
      <PageHeader
        title="Customers"
        description={description}
        actions={
          <>
            {managesCustomers ? (
              <ActionButton
                variant="secondary"
                icon={<IconDownload size={15} />}
                onClick={() => void exportList()}
                disabled={exporting || total === 0}
                title="Download every customer in this list as a CSV file"
              >
                {exporting ? "Exporting…" : "Export"}
              </ActionButton>
            ) : null}
            {managesCustomers ? (
              <ActionButton
                variant="secondary"
                icon={<IconUpload size={15} />}
                onClick={() => router.push("/customers/import")}
              >
                Import
              </ActionButton>
            ) : null}
            {canCreate ? (
              <ActionButton icon={<IconPlus size={15} />} onClick={openCreate}>
                Add customer
              </ActionButton>
            ) : null}
          </>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {actionError ? <Alert variant="error">{actionError}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className={css.work}>
        <section className={css.card} aria-label="Customers">
          <RecordTabs
            label="Customer status"
            tabs={tabs}
            active={status}
            panelId="customers-list"
            onChange={(id) => {
              setStatus(id);
              setPage(1);
            }}
          />
          <div id="customers-list" role="tabpanel" aria-labelledby={`customers-list-${status}`}>
            <div className={css.listToolbar}>
              <div className={css.listSearch} role="search">
                <span className={css.searchIcon}>
                  <IconSearch size={15} />
                </span>
                <input
                  type="search"
                  className={css.searchInput}
                  placeholder="Name, phone or email"
                  aria-label="Search customers"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
              {showRewards || rewardsFilter ? (
                <InventoryFilterSelect
                  label="Rewards"
                  value={rewardsFilter}
                  options={rewardsOptions}
                  className={css.rewardsFilter}
                  onChange={(value) => {
                    setRewardsFilter(value);
                    setPage(1);
                  }}
                />
              ) : null}
              {narrowed ? (
                <button type="button" className={css.clearButton} onClick={clearFilters}>
                  Clear
                </button>
              ) : null}
            </div>

            <div className={css.flushTable}>
              <DataTable
                variant="list"
                minTableWidth={selectedId ? "560px" : "920px"}
                columns={selectedId ? narrowColumns : columns}
                data={shownRows}
                rowKey={(r) => r.id}
                sortKey={nameOrder ? "fullName" : undefined}
                sortDir={nameOrder ?? undefined}
                onSort={(_key, dir) => setNameOrder(dir)}
                loading={loading}
                onRowClick={(r) => openCustomer(r.id)}
                rowClassName={(r) => (r.id === selectedId ? css.rowSelected : undefined)}
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                onPageChange={setPage}
                fixedLayout
                emptyIcon={filtered ? <IconSearch size={24} /> : <IconUsers size={24} />}
                emptyTitle={
                  !filtered
                    ? "No customers yet"
                    : q.trim()
                      ? `No customer matches ${q.trim()}`
                      : "No customers here"
                }
                emptyDescription={
                  !filtered
                    ? "They appear here when a seller names one at the counter, or when you bring your list across."
                    : q.trim()
                      ? "Check the spelling or number, or add them as a new customer."
                      : "Try another tab, or show everyone."
                }
                emptyActions={
                  filtered ? (
                    <div className={css.emptyActions}>
                      <ActionButton
                        variant="secondary"
                        onClick={() => {
                          clearFilters();
                          setStatus("all");
                        }}
                      >
                        {q.trim() ? "Clear search" : "Show everyone"}
                      </ActionButton>
                      {q.trim() && canCreate ? (
                        <ActionButton icon={<IconPlus size={15} />} onClick={openCreate}>
                          Add customer
                        </ActionButton>
                      ) : null}
                    </div>
                  ) : (
                    <StartTiles
                      label="Ways to add customers"
                      tiles={[
                        ...(managesCustomers
                          ? [
                              {
                                key: "import",
                                icon: <IconUpload size={20} />,
                                title: "Import customers",
                                description: "From an Excel or CSV file, with what they owe",
                                href: "/customers/import",
                              },
                            ]
                          : []),
                        ...(canCreate
                          ? [
                              {
                                key: "add",
                                icon: <IconPlus size={20} />,
                                title: "Add one by hand",
                                description: "A name and phone number is enough",
                                onClick: openCreate,
                              },
                            ]
                          : []),
                        ...exampleTile,
                      ]}
                    />
                  )
                }
              />
            </div>
          </div>
        </section>

        {selectedId ? (
          <aside className={css.panel} aria-label="Customer details">
            <CustomerPanel
              key={`${selectedId}-${panelVersion}`}
              customerId={selectedId}
              canSeeRewards={canSeeRewards}
              seesSpend={managesCustomers}
              canCollect={canCollect}
              onClose={closePanel}
              onPaid={(result) => {
                setNotice(paymentNotice(result));
                void reload();
              }}
            />
          </aside>
        ) : null}
      </div>

      {payingId ? (
        <CustomerPaymentDialog
          key={payingId}
          customerId={payingId}
          onClose={() => setPayingId(null)}
          onError={(message) => {
            setPayingId(null);
            setActionError(message);
          }}
          onDone={(result) => {
            setPayingId(null);
            setNotice(paymentNotice(result));
            customerChanged();
          }}
        />
      ) : null}
      <CustomerFormModal
        open={formOpen}
        customer={editing}
        onClose={() => setFormOpen(false)}
        onSaved={customerChanged}
      />
    </div>
  );
}

function Dash() {
  return <span className={css.nameSub}>—</span>;
}
