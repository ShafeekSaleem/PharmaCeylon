"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DISPLAY_LOCALE,
  LOYALTY_DIRECTORY_CLOSE,
  LOYALTY_DIRECTORY_EXPIRING,
  LOYALTY_DIRECTORY_LAPSING,
  LOYALTY_DIRECTORY_MEMBERS,
  LOYALTY_EXPIRING_DAYS,
  LOYALTY_LAPSING_DAYS,
  formatDayMonth,
  type LoyaltyMemberBadge,
  type LoyaltyMemberCounts,
  type LoyaltyTierView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconDownload, IconPlus, IconSearch, IconUpload, IconUsers } from "@/components/icons";
import {
  ActionButton,
  ActiveFilterBanner,
  DataTable,
  FilterChips,
  ListToolbar,
  ListToolbarActions,
  ListToolbarFilters,
  PageHeader,
  StartTiles,
  StatusBadge,
  rowMenuColumn,
  usePracticeExampleTile,
  type Column,
  type FilterChip,
  type SortDir,
} from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { formatMoney } from "@/lib/money";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import { CustomerFormModal } from "./components/customer-form-modal";
import { CustomerPaymentDialog } from "./components/customer-payment-dialog";
import { CustomerSheet } from "./components/customer-sheet";
import { CustomerStatusDialog } from "./components/customer-status-dialog";
import {
  CustomersFilterPanel,
  panelFilterPills,
  panelFiltersAreActive,
} from "./components/customers-filter-panel";
import {
  boughtLabel,
  lastVisitLabel,
  owesLabel,
  prescriptionLine,
  visitsLabel,
} from "./customer-row-display";
import { exportAllCustomers } from "./export-customers";
import { useCustomersList } from "./hooks/use-customers";
import { loyaltyApi } from "./loyalty/loyalty-api";
import { formatPoints } from "./loyalty/loyalty-display";
import { TierBadge } from "./loyalty/tier-badge";
import { paymentNotice } from "./payments/payment-notice";
import {
  NO_PANEL_FILTERS,
  PAGE_SIZE,
  type Customer,
  type CustomerListItem,
  type CustomerPanelFilters,
  type CustomerSort,
  type CustomerStatusFilter,
} from "./types";
import css from "./customers.module.css";

const STATUS_CHIPS: { id: CustomerStatusFilter; label: string; hint?: string }[] = [
  { id: "all", label: "All" },
  { id: "owes", label: "Owes money" },
  { id: "refill", label: "Refill due", hint: "A prescription runs out within two weeks" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
];

/** Columns the server can sort by, and what it calls them. */
const SORT_KEYS: Record<string, CustomerSort["key"]> = {
  fullName: "name",
  lastVisit: "lastVisit",
  bought: "bought",
  owes: "owes",
};
const SEARCH_DELAY_MS = 250;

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
    return STATUS_CHIPS.find((chip) => chip.id === linked)?.id ?? "all";
  });
  const [page, setPage] = useState(1);
  // The rewards report and the dashboard card link to a follow-up list, e.g. `?loyalty=lapsing`.
  const [panel, setPanel] = useState<CustomerPanelFilters>(() => {
    const linked = searchParams.get("loyalty") ?? "";
    return LINKED_LISTS.has(linked) ? { ...NO_PANEL_FILTERS, loyalty: linked } : NO_PANEL_FILTERS;
  });
  const [tiers, setTiers] = useState<LoyaltyTierView[]>([]);
  const [memberCounts, setMemberCounts] = useState<LoyaltyMemberCounts | null>(null);
  const [programOn, setProgramOn] = useState(false);
  const [badges, setBadges] = useState<Map<string, LoyaltyMemberBadge>>(new Map());

  /** The order staff picked, or null for the list's own. */
  const [sort, setSort] = useState<CustomerSort | null>(null);
  /** The customer open over the list, kept as they were clicked: paying may take them off this list. */
  const [selected, setSelected] = useState<CustomerListItem | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** The customer being deactivated or reactivated, while it is confirmed. */
  const [changingStatus, setChangingStatus] = useState<CustomerListItem | null>(null);

  const { rows, total, owing, views, refillDue, everyone, loading, error, reload, refresh } = useCustomersList({
    q,
    status,
    page,
    panel,
    sort,
  });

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
        if (live)
          setBadges(new Map(res.items.filter((b) => b.status === "active").map((b) => [b.customerId, b])));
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
      {
        value: LOYALTY_DIRECTORY_LAPSING,
        label: `No visit in ${LOYALTY_LAPSING_DAYS} days`,
        group: "To follow up",
      },
      {
        value: LOYALTY_DIRECTORY_EXPIRING,
        label: `Points expiring in ${LOYALTY_EXPIRING_DAYS} days`,
        group: "To follow up",
      },
    ];
  }, [tiers, memberCounts]);
  const showRewards = canSeeRewards && (programOn || badges.size > 0);

  const panelActive = panelFiltersAreActive(panel);
  const narrowed = q.trim() !== "" || panelActive;
  const filtered = narrowed || status !== "all";
  // An older API doesn't know refills, and its list would come back unfiltered.
  const knowsRefills = views?.refill !== undefined;
  const chips: FilterChip<CustomerStatusFilter>[] = STATUS_CHIPS.filter(
    (chip) => chip.id !== "refill" || knowsRefills || status === "refill",
  ).map((chip) => ({ ...chip, count: views?.[chip.id] }));

  const exampleTile = usePracticeExampleTile();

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
    setPanel(NO_PANEL_FILTERS);
    setPage(1);
  }

  async function exportList() {
    if (exporting) return;
    setExporting(true);
    setActionError(null);
    try {
      await exportAllCustomers({ q, status, panel, sort }, showRewards);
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
          {[r.phone, r.email].filter(Boolean).join(" · ") || "No contact details"}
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
    sortable: true,
    width: "8.5rem",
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
    sortable: true,
    width: "9rem",
    align: "right",
    render: (r) => {
      const owed = owesLabel(r);
      return owed ? <span className={`${css.amount} ${css.owed}`}>{owed}</span> : <Dash />;
    },
  };

  const columns: Column<CustomerListItem>[] = [
    nameColumn,
    ...(showRewards ? [rewardsColumn] : []),
    visitColumn,
    {
      key: "bought",
      header: "Bought",
      sortable: true,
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
        ...(canCollect && owesLabel(r)
          ? [{ label: "Take a payment", onClick: () => setPayingId(r.id) }]
          : []),
        ...(canManage
          ? [
              {
                label: r.isActive ? "Deactivate" : "Reactivate",
                onClick: () => setChangingStatus(r),
                separated: true,
                hint: r.isActive ? "Keeps their history; hides them from the counter picker." : undefined,
              },
            ]
          : []),
      ],
      (r) => r.fullName,
    ),
  ];
  const count = everyone ?? 0;
  const countLine =
    everyone === null
      ? "What they bought, their prescriptions and what they owe."
      : `${count.toLocaleString(DISPLAY_LOCALE)} customer${count === 1 ? "" : "s"}${
          owing && owing.count > 0
            ? ` · ${owing.count.toLocaleString(DISPLAY_LOCALE)} of them ${
                owing.count === 1 ? "owes" : "owe"
              } ${formatMoney(owing.total)} on credit`
            : ""
        }`;
  const sortColumn = sort ? Object.keys(SORT_KEYS).find((key) => SORT_KEYS[key] === sort.key) : undefined;

  return (
    <div className={css.page}>
      <PageHeader
        title="Customers"
        description={
          <>
            <span>{countLine}</span>
            {refillDue && refillDue.count > 0 ? (
              // On the same line, so the toolbar below starts where it does on every other page.
              <span>
                {" · "}
                <span className={css.headerAlert}>
                  {refillDue.count.toLocaleString(DISPLAY_LOCALE)}{" "}
                  {refillDue.count === 1 ? "has" : "have"} a prescription running out by{" "}
                  {formatDayMonth(refillDue.by, { timeZone: "UTC" })}
                </span>
              </span>
            ) : null}
          </>
        }
        actions={
          canCreate ? (
            <ActionButton icon={<IconPlus size={15} />} onClick={openCreate}>
              Add customer
            </ActionButton>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {actionError ? <Alert variant="error">{actionError}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <ListToolbar>
        <ListToolbarFilters>
          <CustomersFilterPanel
            applied={panel}
            rewardsOptions={showRewards || panel.loyalty ? rewardsOptions : null}
            onApply={(next) => {
              setPanel(next);
              setPage(1);
            }}
          />
          <div className={css.listSearch} role="search">
            <IconSearch size={15} className={css.listSearchIcon} aria-hidden />
            <input
              type="search"
              className={css.listSearchInput}
              placeholder="Name, phone or email"
              aria-label="Search customers"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <FilterChips
            label="Which customers"
            chips={chips}
            active={status}
            onChange={(id) => {
              // Pressing the applied chip again goes back to everyone, as on Sales history.
              setStatus(id === status ? "all" : id);
              setPage(1);
            }}
          />
        </ListToolbarFilters>
        {managesCustomers ? (
          <ListToolbarActions>
            <ActionButton
              variant="secondary"
              icon={<IconUpload size={15} />}
              onClick={() => router.push("/customers/import")}
            >
              Import
            </ActionButton>
            <ActionButton
              variant="secondary"
              icon={<IconDownload size={15} />}
              onClick={() => void exportList()}
              disabled={exporting || total === 0}
              title="Download every customer in this list as a CSV file"
            >
              {exporting ? "Exporting…" : "Export"}
            </ActionButton>
          </ListToolbarActions>
        ) : null}
      </ListToolbar>

      <ActiveFilterBanner
        active={panelActive}
        summary={`Filtered · ${total.toLocaleString(DISPLAY_LOCALE)} customer${total === 1 ? "" : "s"}`}
        pills={panelFilterPills(panel, rewardsOptions)}
        onClear={() => {
          setPanel(NO_PANEL_FILTERS);
          setPage(1);
        }}
        clearTooltip="Clear the filters"
      />

      <DataTable
        variant="list"
        minTableWidth="920px"
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        sortKey={sortColumn}
        sortDir={sort?.dir}
        onSort={(key: string, dir: SortDir | null) => {
          const column = SORT_KEYS[key];
          setSort(dir && column ? { key: column, dir } : null);
          setPage(1);
        }}
        loading={loading}
        onRowClick={(r) => {
          setSelected(r);
          void refresh();
        }}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        fixedLayout
        emptyIcon={filtered ? <IconSearch size={24} /> : <IconUsers size={24} />}
        emptyTitle={
          !filtered ? "No customers yet" : q.trim() ? `No customer matches ${q.trim()}` : "No customers here"
        }
        emptyDescription={
          !filtered
            ? "They appear here when a seller names one at the counter, or when you bring your list across."
            : q.trim()
              ? "Check the spelling or number, or add them as a new customer."
              : "Try another filter, or show everyone."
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

      {selected ? (
        <CustomerSheet
          key={selected.id}
          row={selected}
          canSeeRewards={canSeeRewards}
          seesSpend={managesCustomers}
          canCollect={canCollect}
          onClose={() => setSelected(null)}
          onPaid={(result) => {
            setNotice(paymentNotice(result));
            void reload();
          }}
        />
      ) : null}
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
            void reload();
          }}
        />
      ) : null}
      <CustomerStatusDialog
        customer={changingStatus}
        onClose={() => setChangingStatus(null)}
        onDone={() => {
          setChangingStatus(null);
          void reload();
        }}
      />
      <CustomerFormModal
        open={formOpen}
        customer={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => void reload()}
      />
    </div>
  );
}

function Dash() {
  return <span className={css.nameSub}>—</span>;
}
