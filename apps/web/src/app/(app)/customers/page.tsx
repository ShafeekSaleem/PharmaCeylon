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
  type LoyaltyMemberBadge,
  type LoyaltyTierView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconDownload, IconPlus, IconSearch, IconUpload, IconUsers } from "@/components/icons";
import {
  ActionButton,
  ActiveFilterBanner,
  DataTable,
  FilterChips,
  PageHeader,
  StatusBadge,
  type Column,
  type FilterPill,
} from "@/components/ui";
import { RowMenu, StartTiles, usePracticeExampleTile } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import { CustomerFormModal } from "./components/customer-form-modal";
import { useCustomersList } from "./hooks/use-customers";
import css from "./customers.module.css";
import {
  PAGE_SIZE,
  type Customer,
  type CustomerListItem,
  type CustomerStatusFilter,
} from "./types";
import { exportCustomersCsv, type CsvLoyalty } from "./utils";
import { formatMoney } from "@/lib/money";
import { lastVisitLabel, owesLabel, prescriptionLine, visitsLine } from "./customer-row-display";
import { loyaltyApi } from "./loyalty/loyalty-api";
import { formatPoints } from "./loyalty/loyalty-display";
import { TierBadge } from "./loyalty/tier-badge";

const STATUS_CHIPS: { id: CustomerStatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "owes", label: "Owes money" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
];

const STATUS_PILL: Record<Exclude<CustomerStatusFilter, "all">, string> = {
  owes: "Owes money",
  active: "Active only",
  inactive: "Inactive only",
};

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
  const canSeeLoyalty = permissionKeys.includes("loyalty.view");
  // C1 #397: the export and the spend behind a tier are for the owner and managers.
  const { canAccess } = useRoleAccess();
  const managesCustomers = canAccess(["owner", "manager"]);

  const [q, setQ] = useState("");
  // Dec 21: a dashboard link can open the list already narrowed, e.g. `?status=owes`.
  const [status, setStatus] = useState<CustomerStatusFilter>(() => {
    const linked = searchParams.get("status");
    return linked === "owes" || linked === "active" || linked === "inactive" ? linked : "all";
  });
  const [page, setPage] = useState(1);
  const [loyalty, setLoyalty] = useState("");
  const [tiers, setTiers] = useState<LoyaltyTierView[]>([]);
  const [programOn, setProgramOn] = useState(false);
  const [badges, setBadges] = useState<Map<string, LoyaltyMemberBadge>>(new Map());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);

  const { rows, total, owing, loading, error, reload } = useCustomersList({
    q,
    status,
    page,
    loyalty,
  });

  // An older deep link (`/customers?open=<id>`) now goes to the customer's own page.
  const openParam = searchParams.get("open");
  useEffect(() => {
    if (openParam) router.replace(`/customers/${openParam}`);
  }, [openParam, router]);

  // C1 #397: the tier chips come from the pharmacy's own tiers.
  useEffect(() => {
    if (!canSeeLoyalty) return;
    loyaltyApi
      .settings()
      .then((s) => {
        setTiers(s.tiers);
        setProgramOn(s.enabled);
      })
      .catch(() => setTiers([]));
  }, [canSeeLoyalty]);

  // Tier and points for the rows on screen, in one call per page.
  useEffect(() => {
    if (!canSeeLoyalty || rows.length === 0) {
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
  }, [canSeeLoyalty, rows]);

  const loyaltyChips = useMemo(
    () => [
      { id: "", label: "Everyone" },
      { id: LOYALTY_DIRECTORY_MEMBERS, label: "Members" },
      ...tiers.map((t) => ({ id: t.id, label: t.name })),
      { id: LOYALTY_DIRECTORY_CLOSE, label: "Close to next tier" },
      { id: LOYALTY_DIRECTORY_LAPSING, label: `Lapsing (no visit ${LOYALTY_LAPSING_DAYS} days)` },
      { id: LOYALTY_DIRECTORY_EXPIRING, label: `Points expiring in ${LOYALTY_EXPIRING_DAYS} days` },
    ],
    [tiers],
  );
  const showLoyalty = canSeeLoyalty && (programOn || badges.size > 0);

  const filterActive = q.trim() !== "" || status !== "all" || loyalty !== "";
  const pills = useMemo<FilterPill[]>(() => {
    const list: FilterPill[] = [];
    if (q.trim()) list.push({ key: "q", label: `Search: ${q.trim()}` });
    if (status !== "all") {
      list.push({ key: "status", label: STATUS_PILL[status] });
    }
    if (loyalty) {
      list.push({ key: "loyalty", label: loyaltyChips.find((c) => c.id === loyalty)?.label ?? "Loyalty" });
    }
    return list;
  }, [q, status, loyalty, loyaltyChips]);

  const exampleTile = usePracticeExampleTile();

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(row: Customer) {
    setEditing(row);
    setFormOpen(true);
  }

  async function toggleActive(row: CustomerListItem) {
    const { apiJson } = await import("@/lib/auth-client");
    await apiJson(`/customers/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !row.isActive }),
    });
    void reload();
  }

  const columns: Column<CustomerListItem>[] = [
    {
      key: "fullName",
      header: "Customer",
      sortable: true,
      getValue: (r) => r.fullName,
      render: (r) => (
        <div className={css.nameCell}>
          <span className={css.nameMain}>
            {r.fullName}
            {badges.get(r.id)?.tier ? (
              <>
                {" "}
                <TierBadge tier={badges.get(r.id)?.tier} />
              </>
            ) : null}
            {r.isActive ? null : (
              <>
                {" "}
                <StatusBadge status="inactive" label="Inactive" />
              </>
            )}
          </span>
          <span className={css.nameSub}>
            {[r.phone, r.email].filter(Boolean).join(" · ") || "No contact details"}
          </span>
        </div>
      ),
    },
    {
      key: "lastVisit",
      header: "Last visit",
      width: "8rem",
      render: (r) => <span>{lastVisitLabel(r)}</span>,
    },
    {
      key: "sales",
      header: "Bought",
      width: "11rem",
      render: (r) => {
        const line = visitsLine(r);
        return (
          <div className={css.nameCell}>
            <span>{line.main}</span>
            {line.sub ? <span className={css.nameSub}>{line.sub}</span> : null}
          </div>
        );
      },
    },
    {
      key: "prescriptions",
      header: "Prescriptions",
      width: "10rem",
      render: (r) => {
        const line = prescriptionLine(r);
        return (
          <div className={css.nameCell}>
            <span>{line.main}</span>
            {line.runsOut ? <span className={css.runsOut}>{line.runsOut}</span> : null}
          </div>
        );
      },
    },
    ...(showLoyalty
      ? [
          {
            key: "points",
            header: "Points",
            width: "7rem",
            align: "right" as const,
            render: (r: CustomerListItem) => {
              const badge = badges.get(r.id);
              return badge ? <span>{formatPoints(badge.pointsBalance)}</span> : <span className={css.nameSub}>—</span>;
            },
          },
          ...(managesCustomers
            ? [
                {
                  key: "spend12",
                  header: "12-month spend",
                  width: "9rem",
                  align: "right" as const,
                  render: (r: CustomerListItem) => {
                    const badge = badges.get(r.id);
                    return badge ? <span>{formatMoney(badge.qualifyingSpend)}</span> : <span className={css.nameSub}>—</span>;
                  },
                },
              ]
            : []),
        ]
      : []),
    {
      key: "owes",
      header: "Owes",
      width: "9rem",
      align: "right",
      render: (r) => {
        const owed = owesLabel(r);
        return owed ? <span className={css.owes}>{owed}</span> : <span className={css.nameSub}>—</span>;
      },
    },
    {
      key: "actions",
      header: "",
      width: "3rem",
      align: "right",
      render: (r) => (
        <RowMenu
          label={`Actions for ${r.fullName}`}
          actions={[
            {
              label: "Open customer",
              onClick: () => router.push(`/customers/${r.id}`),
            },
            ...(canManage
              ? [
                  { label: "Edit", onClick: () => openEdit(r) },
                  {
                    label: r.isActive ? "Deactivate" : "Reactivate",
                    onClick: () => void toggleActive(r),
                    separated: true,
                    hint: r.isActive
                      ? "Keeps their history; hides them from the counter picker."
                      : undefined,
                  },
                ]
              : []),
          ]}
        />
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Customers"
        description={
          loading && total === 0
            ? "The people you dispense to: what they bought, their prescriptions and how to reach them."
            : `${total.toLocaleString(DISPLAY_LOCALE)} ${status === "inactive" ? "inactive " : status === "active" ? "active " : ""}customer${total === 1 ? "" : "s"}${status === "owes" ? " owing money" : ""} · ${
                owing && owing.count > 0
                  ? `${formatMoney(owing.total)} owed on credit by ${owing.count.toLocaleString(DISPLAY_LOCALE)} customer${owing.count === 1 ? "" : "s"}`
                  : "what they bought, their prescriptions and how to reach them"
              }`
        }
        actions={
          <>
            {managesCustomers ? (
              <ActionButton
                variant="secondary"
                onClick={() => exportCustomersCsv(rows, showLoyalty ? csvLoyalty(badges) : undefined)}
                disabled={rows.length === 0}
              >
                <IconDownload size={15} /> Export CSV
              </ActionButton>
            ) : null}
            {managesCustomers ? (
              <ActionButton variant="secondary" onClick={() => router.push("/customers/import")}>
                <IconUpload size={15} /> Import
              </ActionButton>
            ) : null}
            {canCreate ? (
              <ActionButton onClick={openCreate}>
                <IconPlus size={15} /> Add customer
              </ActionButton>
            ) : null}
          </>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      <div className={css.toolbar}>
        <div className={css.searchWrap}>
          <span className={css.searchIcon}>
            <IconSearch size={15} />
          </span>
          <input
            className={css.searchInput}
            placeholder="Search by name, phone or email"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <FilterChips<CustomerStatusFilter>
          label="Customer status"
          chips={STATUS_CHIPS.map((c) =>
            c.id === "owes" && owing ? { ...c, count: owing.count } : c,
          )}
          active={status}
          onChange={(id) => {
            setStatus(id);
            setPage(1);
          }}
        />
        {showLoyalty ? (
          <FilterChips<string>
            label="Loyalty"
            chips={loyaltyChips}
            active={loyalty}
            onChange={(id) => {
              setLoyalty(id);
              setPage(1);
            }}
          />
        ) : null}
      </div>

      <ActiveFilterBanner
        active={filterActive}
        summary={`Filtered customers · ${total} ${total === 1 ? "result" : "results"}`}
        pills={pills}
        onClear={() => {
          setQ("");
          setStatus("all");
          setLoyalty("");
          setPage(1);
        }}
      />

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        loading={loading}
        onRowClick={(r) => router.push(`/customers/${r.id}`)}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        fixedLayout
        emptyIcon={<IconUsers size={22} />}
        emptyTitle={filterActive ? "No matching customers" : "No customers yet"}
        emptyDescription={
          filterActive
            ? "Try a different search, or clear the filter."
            : "Customers appear here when a seller names one at the counter, or when you bring your list across. You need them for credit, loyalty and prescriptions."
        }
        emptyActions={
          filterActive ? undefined : (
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
                        description: "Name and phone is enough",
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


      <CustomerFormModal
        open={formOpen}
        customer={editing}
        onClose={() => setFormOpen(false)}
        onSaved={reload}
      />
    </div>
  );
}

/** The members on the page, as the export's loyalty columns want them. */
function csvLoyalty(badges: Map<string, LoyaltyMemberBadge>): Map<string, CsvLoyalty> {
  return new Map(
    [...badges].map(([id, b]) => [id, { tier: b.tier?.name ?? null, pointsBalance: b.pointsBalance, qualifyingSpend: b.qualifyingSpend }]),
  );
}
