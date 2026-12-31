"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { DISPLAY_LOCALE, formatDayMonth } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconFileText, IconSearch, IconUser } from "@/components/icons";
import {
  ActiveFilterBanner,
  DataTable,
  FilterChips,
  PageHeader,
  StartTiles,
  StatusBadge,
  usePracticeExampleTile,
  type Column,
  type FilterPill,
} from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import { useAuth } from "@/lib/use-auth";
import { saleHref } from "@/lib/sale-href";
import { validityLabel } from "./rx-row-display";
import css from "../customers/customers.module.css";
import {
  checkedByLabel,
  dispensedLabel,
  type PrescriptionDispensing,
  type PrescriptionPeople,
} from "./prescription-people";

const PAGE_SIZE = 25;

/** One chip at a time: "Not checked" (#365) narrows by the check, the others by validity. */
type RegisterChip = "all" | "not_checked" | "valid" | "expired";

const CHIP_LABELS: Record<RegisterChip, string> = {
  all: "All",
  not_checked: "Not checked",
  valid: "Still valid",
  expired: "Expired",
};

type RegisterResponse = {
  items: PrescriptionRow[];
  total: number;
  /** #365: branch-wide, whatever the filters; absent from an older API. */
  notCheckedCount?: number;
  prescribers?: { name: string; count: number }[];
};

type PrescriptionRow = PrescriptionPeople & {
  id: string;
  rxNumber: string;
  patientName: string;
  doctorName: string;
  doctorRegNo: string | null;
  issuedOn: string;
  validUntil: string | null;
  notes: string | null;
  customer: { id: string; fullName: string; phone: string | null } | null;
  _count: { sales: number };
  /** The latest few sales dispensed against it; `_count.sales` has them all. */
  dispensings?: PrescriptionDispensing[];
};

/**
 * The dispensing register for the active branch.
 *
 * Prescriptions are branch-scoped by the schema (rxNumber is unique per
 * branch), so unlike the customer record — which deliberately spans branches —
 * this list follows whichever branch is selected in the header.
 */
export default function PrescriptionsPage() {
  // `useSearchParams` needs a Suspense boundary for this route to stay static.
  return (
    <Suspense fallback={null}>
      <PrescriptionsPageContent />
    </Suspense>
  );
}

function PrescriptionsPageContent() {
  const { branchId } = useAuth();
  const exampleTile = usePracticeExampleTile();
  // `?q=` opens the register already searched — how a sale links to its prescription.
  const searchParams = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get("q") ?? "");
  const [chip, setChip] = useState<RegisterChip>("all");
  const [prescriber, setPrescriber] = useState("");
  const validity = chip === "valid" || chip === "expired" ? chip : "all";
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<PrescriptionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [notCheckedCount, setNotCheckedCount] = useState<number | null>(null);
  const [prescribers, setPrescribers] = useState<{ name: string; count: number }[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!branchId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (validity !== "all") params.set("validity", validity);
      if (chip === "not_checked") params.set("checked", "no");
      if (prescriber) params.set("prescriber", prescriber);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await apiJson<RegisterResponse>(
        `/prescriptions/register?${params.toString()}`,
      );
      setRows(res.items);
      setTotal(res.total);
      setNotCheckedCount(res.notCheckedCount ?? null);
      setPrescribers(res.prescribers ?? null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load prescriptions",
      );
      setRows([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [branchId, q, validity, chip, prescriber, page]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const filterActive = q.trim() !== "" || chip !== "all" || prescriber !== "";
  const pills = useMemo<FilterPill[]>(() => {
    const list: FilterPill[] = [];
    if (q.trim()) list.push({ key: "q", label: `Search: ${q.trim()}` });
    if (chip !== "all") list.push({ key: "chip", label: CHIP_LABELS[chip] });
    if (prescriber) list.push({ key: "prescriber", label: `Prescriber: Dr ${prescriber}` });
    return list;
  }, [q, chip, prescriber]);

  const chips = (Object.keys(CHIP_LABELS) as RegisterChip[])
    // An older API can't filter by the check, so the chip only appears once it can.
    .filter((id) => id !== "not_checked" || notCheckedCount !== null)
    .map((id) => ({
      id,
      label: CHIP_LABELS[id],
      ...(id === "not_checked" && notCheckedCount !== null ? { count: notCheckedCount } : {}),
    }));
  const prescriberOptions = [
    { value: "", label: "Any prescriber" },
    ...(prescribers ?? []).map((p) => ({ value: p.name, label: `Dr ${p.name}`, count: p.count })),
  ];

  const columns: Column<PrescriptionRow>[] = [
    {
      key: "rxNumber",
      header: "Prescription",
      width: "12rem",
      sortable: true,
      getValue: (r) => r.rxNumber,
      render: (r) => (
        <div className={css.nameCell}>
          <span className={css.nameMain}>{r.rxNumber}</span>
          <span className={css.nameSub}>Issued {formatDayMonth(r.issuedOn, { timeZone: "UTC" })}</span>
          <span className={css.nameSub} title={`Recorded by ${r.recordedBy.fullName}`}>
            Recorded by <span>{r.recordedBy.fullName}</span>
          </span>
        </div>
      ),
    },
    {
      key: "patientName",
      header: "Patient",
      sortable: true,
      getValue: (r) => r.patientName,
      render: (r) => (
        <div className={css.nameCell}>
          <span className={css.nameMain}>{r.patientName}</span>
          {/* The linked customer is what turns a one-off slip into a history,
              so it's worth surfacing on the row rather than in the detail. */}
          <span className={css.nameSub}>
            {r.customer ? (
              <Link href={`/customers/${r.customer.id}`}>
                {r.customer.fullName}
              </Link>
            ) : (
              "Not linked to a customer"
            )}
          </span>
        </div>
      ),
    },
    {
      key: "doctorName",
      header: "Prescriber",
      sortable: true,
      getValue: (r) => r.doctorName,
      render: (r) => (
        <div className={css.nameCell}>
          <span className={css.nameMain}>Dr {r.doctorName}</span>
          {r.doctorRegNo ? (
            <span className={css.nameSub}>Reg {r.doctorRegNo}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "checkedBy",
      header: "Checked by",
      sortable: true,
      getValue: (r) => r.checkedBy?.fullName ?? "",
      render: (r) => {
        const checked = checkedByLabel(r.checkedBy);
        return (
          <div className={css.nameCell}>
            {r.checkedBy ? (
              <span className={css.nameMain}>{checked.name}</span>
            ) : (
              <span>
                <StatusBadge status="not_checked" label={checked.name} variant="warning" />
              </span>
            )}
            <span className={css.nameSub} title={checked.detail}>{checked.detail}</span>
          </div>
        );
      },
    },
    {
      key: "sales",
      header: "Dispensed",
      width: "13rem",
      getValue: (r) => r._count.sales,
      render: (r) => {
        const latest = r.dispensings?.[0];
        const label = dispensedLabel(r._count.sales, latest);
        return (
          <div className={css.nameCell}>
            <span className={r._count.sales ? css.nameMain : css.muted}>{label.main}</span>
            {label.detail && latest ? (
              <span className={css.nameSub}>
                <Link href={saleHref(latest.saleId)} title={label.detail} aria-label={label.detail}>
                  {formatDayMonth(latest.dispensedAt)} · {latest.invoiceNo}
                </Link>
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "validUntil",
      header: "Valid",
      width: "10rem",
      render: (r) => {
        const v = validityLabel(r.validUntil);
        return v.tone === "plain" ? (
          <span className={css.muted}>{v.label}</span>
        ) : (
          <StatusBadge
            status={v.tone === "late" ? "expired" : "expiring"}
            label={v.label}
            variant={v.tone === "late" ? "danger" : "warning"}
          />
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Prescriptions"
        description={
          <>
            Dispensing register for this branch
            {!loading ? ` · ${total.toLocaleString(DISPLAY_LOCALE)} ${chip === "valid" ? "still valid" : chip === "expired" ? "expired" : chip === "not_checked" ? "not checked yet" : "recorded"}` : ""}
            {" · "}read-only here. Prescriptions are recorded, checked by a registered pharmacist and dispensed at the
            counter in PharmaCeylon POS, where the pharmacist&apos;s SLMC registration is checked.
          </>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {!branchId ? (
        <Alert variant="info">
          Select a branch to see its prescription register.
        </Alert>
      ) : null}

      <div className={css.toolbar}>
        <div className={css.searchWrap}>
          <span className={css.searchIcon}>
            <IconSearch size={15} />
          </span>
          <input
            className={css.searchInput}
            placeholder="Search by Rx number, patient or prescriber"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <FilterChips<RegisterChip>
          label="Register filter"
          chips={chips}
          active={chip}
          onChange={(id) => {
            setChip(id);
            setPage(1);
          }}
        />
        {prescribers && prescribers.length > 0 ? (
          <InventoryFilterSelect
            label="Prescriber"
            value={prescriber}
            options={prescriberOptions}
            searchable={prescribers.length > 8}
            searchPlaceholder="Find a prescriber"
            onChange={(v) => {
              setPrescriber(v);
              setPage(1);
            }}
          />
        ) : null}
      </div>

      <ActiveFilterBanner
        active={filterActive}
        summary={`Filtered prescriptions · ${total} ${total === 1 ? "result" : "results"}`}
        pills={pills}
        onClear={() => {
          setQ("");
          setChip("all");
          setPrescriber("");
          setPage(1);
        }}
      />

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        loading={loading}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        fixedLayout
        emptyIcon={<IconFileText size={22} />}
        emptyTitle={
          filterActive ? "No matching prescriptions" : "No prescriptions yet"
        }
        emptyDescription={
          filterActive
            ? "Try a different search, or clear the filter."
            : "Prescriptions recorded at the counter appear here."
        }
        emptyActions={
          filterActive ? undefined : (
            <StartTiles
              label="Ways to add prescriptions"
              tiles={[
                {
                  key: "customer",
                  icon: <IconUser size={20} />,
                  title: "Open a customer",
                  description: "Each customer's prescriptions are on their page",
                  href: "/customers",
                },
                ...exampleTile,
              ]}
            />
          )
        }
      />
    </div>
  );
}
