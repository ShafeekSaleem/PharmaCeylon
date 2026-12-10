"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconDownload,
  IconPlus,
  IconSearch,
  IconUsers,
} from "@/components/icons";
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
import { RowMenu } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { CustomerDetailModal } from "./components/customer-detail-modal";
import { CustomerFormModal } from "./components/customer-form-modal";
import { useCustomersList } from "./hooks/use-customers";
import css from "./customers.module.css";
import {
  PAGE_SIZE,
  type Customer,
  type CustomerListItem,
  type CustomerStatusFilter,
} from "./types";
import { exportCustomersCsv } from "./utils";
import { formatMoney } from "@/lib/money";
import { lastVisitLabel, owesLabel, prescriptionLine, visitsLine } from "./customer-row-display";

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

  const [q, setQ] = useState("");
  const [status, setStatus] = useState<CustomerStatusFilter>("all");
  const [page, setPage] = useState(1);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);

  const { rows, total, owing, loading, error, reload } = useCustomersList({
    q,
    status,
    page,
  });

  // Deep link from elsewhere in the app (a Prescriptions row naming its
  // customer). Consumed once, then stripped so a refresh doesn't reopen it.
  const openParam = searchParams.get("open");
  useEffect(() => {
    if (!openParam) return;
    setDetailId(openParam);
    router.replace("/customers");
  }, [openParam, router]);

  const filterActive = q.trim() !== "" || status !== "all";
  const pills = useMemo<FilterPill[]>(() => {
    const list: FilterPill[] = [];
    if (q.trim()) list.push({ key: "q", label: `Search: ${q.trim()}` });
    if (status !== "all") {
      list.push({ key: "status", label: STATUS_PILL[status] });
    }
    return list;
  }, [q, status]);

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
              label: "View record",
              onClick: () => setDetailId(r.id),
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
            <ActionButton
              variant="secondary"
              onClick={() => exportCustomersCsv(rows)}
              disabled={rows.length === 0}
            >
              <IconDownload size={15} /> Export CSV
            </ActionButton>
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
      </div>

      <ActiveFilterBanner
        active={filterActive}
        summary={`Filtered customers · ${total} ${total === 1 ? "result" : "results"}`}
        pills={pills}
        onClear={() => {
          setQ("");
          setStatus("all");
          setPage(1);
        }}
      />

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        loading={loading}
        onRowClick={(r) => setDetailId(r.id)}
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
            : "Customers registered at the counter appear here with their purchase and prescription history."
        }
      />

      <CustomerDetailModal
        customerId={detailId}
        onClose={() => setDetailId(null)}
        canManage={canManage}
        onEdit={() => {
          const row = rows.find((r) => r.id === detailId);
          if (row) {
            setDetailId(null);
            openEdit(row);
          }
        }}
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
