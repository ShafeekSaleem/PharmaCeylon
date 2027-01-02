"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DISPLAY_LOCALE, formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconDownload, IconFileText, IconLock, IconSearch, IconUser } from "@/components/icons";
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
  usePracticeExampleTile,
  type Column,
  type FilterChip,
  type SortDir,
} from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { slmcLabel } from "@/lib/slmc";
import { useAuth } from "@/lib/use-auth";
import customersCss from "../customers/customers.module.css";
import { PrescriptionSheet } from "./components/prescription-sheet";
import { PrescriptionsFilterPanel, panelIsActive, panelPills } from "./components/prescriptions-filter-panel";
import { NOT_CHECKED_HINT, refundNote } from "./prescription-people";
import { downloadRegister, fetchRegister } from "./prescriptions-api";
import { calendarDate, dayCount, daysLate, runsOutLine, validityOf } from "./rx-row-display";
import {
  NO_PANEL_FILTERS,
  PAGE_SIZE,
  type PrescriptionRow,
  type RegisterPanelFilters,
  type RegisterResponse,
  type RegisterSort,
  type RegisterStatus,
} from "./types";
import css from "./prescriptions.module.css";

const STATUS_CHIPS: { id: RegisterStatus; label: string; hint?: string }[] = [
  { id: "all", label: "All" },
  { id: "not_checked", label: "Not checked", hint: "No registered pharmacist has checked it" },
  { id: "not_dispensed", label: "Not dispensed" },
  { id: "runs_out", label: "Runs out soon", hint: "Ends within two weeks" },
  { id: "valid", label: "Valid" },
  { id: "expired", label: "Expired" },
  { id: "cancelled", label: "Cancelled", hint: "Kept on record; can't be dispensed on" },
];

/** Columns the server can sort by, and what it calls them. */
const SORT_KEYS: Record<string, RegisterSort["key"]> = {
  rxNumber: "rxNumber",
  patientName: "patient",
  doctorName: "prescriber",
  validUntil: "validUntil",
};
const SEARCH_DELAY_MS = 250;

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
  const { permissionKeys } = usePermissions();
  const canExport = permissionKeys.includes("prescriptions.export");
  const canOpenSale = permissionKeys.includes("sales.view");
  const canOpenCustomer = permissionKeys.includes("customers.view");
  const exampleTile = usePracticeExampleTile();
  const router = useRouter();
  // `?q=` opens the register already searched; `?rx=` opens one prescription over it, from any
  // branch the person works at (`prescriptionHref`): how sales and customers link here.
  const searchParams = useSearchParams();
  const linkedRx = searchParams.get("rx");
  const [searchInput, setSearchInput] = useState(() => searchParams.get("q") ?? "");
  const [q, setQ] = useState(searchInput);
  const [status, setStatus] = useState<RegisterStatus>("all");
  const [panel, setPanel] = useState<RegisterPanelFilters>(NO_PANEL_FILTERS);
  /** The order staff picked, or null for newest issued first. */
  const [sort, setSort] = useState<RegisterSort | null>(null);
  const [page, setPage] = useState(1);

  const [register, setRegister] = useState<RegisterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(linkedRx);
  const shownBranch = useRef(branchId);
  /** Only the newest request may fill the list, whatever order the answers come back in. */
  const latest = useRef(0);

  // The search waits for a pause in typing, then starts again from the first page.
  useEffect(() => {
    if (searchInput === q) return;
    const timer = window.setTimeout(() => {
      setQ(searchInput);
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, q]);

  const reload = useCallback(async () => {
    if (!branchId) return;
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRegister({ q, status, panel, sort }, page, PAGE_SIZE);
      if (request === latest.current) setRegister(res);
    } catch (err) {
      if (request !== latest.current) return;
      setError(err instanceof Error ? err.message : "Failed to load prescriptions");
      setRegister(null);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [branchId, q, status, panel, sort, page]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Another branch has its own register: a prescription open over the last one isn't in it.
  useEffect(() => {
    // Not when the branch is only now known: a link may have opened one already.
    if (shownBranch.current && shownBranch.current !== branchId) select(null);
    shownBranch.current = branchId;
    setPage(1);
    // Runs on a branch switch only; the rest is read as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  // A link can name another prescription while this page is open.
  useEffect(() => {
    setSelectedId(linkedRx);
  }, [linkedRx]);

  /** Opens a prescription over the list, or closes it. In the address too, so a reload keeps it. */
  function select(id: string | null) {
    setSelectedId(id);
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("rx", id);
    else params.delete("rx");
    const query = params.toString();
    router.replace(query ? `/prescriptions?${query}` : "/prescriptions", { scroll: false });
  }

  const total = register?.total ?? 0;
  const panelActive = panelIsActive(panel);
  const filtered = q.trim() !== "" || panelActive || status !== "all";
  // An older API doesn't know these filters, and its list would come back unfiltered.
  const knowsStatuses = !register || register.views !== undefined;
  const chips: FilterChip<RegisterStatus>[] = STATUS_CHIPS.filter(
    (chip) =>
      chip.id === "all" ||
      // Cancelled only once there is one to show; an older API has none.
      (knowsStatuses && (chip.id !== "cancelled" || status === "cancelled" || Boolean(register?.views?.cancelled))),
  ).map(
    (chip) => ({ ...chip, count: register?.views?.[chip.id] }),
  );

  function clearFilters() {
    setSearchInput("");
    setQ("");
    setStatus("all");
    setPanel(NO_PANEL_FILTERS);
    setPage(1);
  }

  async function exportList() {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      await downloadRegister({ q, status, panel, sort });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Couldn't export the prescriptions");
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<PrescriptionRow>[] = [
    {
      key: "rxNumber",
      header: "Prescription",
      width: "12rem",
      sortable: true,
      render: (r) => (
        <div className={customersCss.nameCell}>
          <span className={customersCss.nameMain} title={r.rxNumber}>
            {r.rxNumber}
          </span>
          <span className={customersCss.nameSub}>Issued {calendarDate(r.issuedOn)}</span>
        </div>
      ),
    },
    {
      key: "patientName",
      header: "Patient",
      sortable: true,
      render: (r) => (
        <div className={customersCss.nameCell}>
          <span className={customersCss.cellOneLine} title={r.patientName}>{r.patientName}</span>
          <span className={customersCss.nameSub}>
            {!r.customer
              ? "Not linked to a customer"
              : r.customer.fullName === r.patientName
                ? (r.customer.phone ?? "No phone number")
                : `On ${r.customer.fullName}'s record`}
          </span>
        </div>
      ),
    },
    {
      key: "doctorName",
      header: "Doctor",
      sortable: true,
      render: (r) => (
        <div className={customersCss.nameCell}>
          <span className={customersCss.cellOneLine} title={`Dr ${r.doctorName}`}>Dr {r.doctorName}</span>
          {r.doctorRegNo ? <span className={customersCss.nameSub}>Reg {r.doctorRegNo}</span> : null}
        </div>
      ),
    },
    {
      key: "checkedBy",
      header: "Checked by",
      width: "10.5rem",
      render: (r) =>
        r.cancelled && !r.checkedBy ? (
          <span className={customersCss.muted}>Not checked</span>
        ) : r.checkedBy ? (
          <div className={customersCss.nameCell}>
            <span className={customersCss.cellOneLine} title={r.checkedBy.fullName}>{r.checkedBy.fullName}</span>
            <span className={customersCss.nameSub}>{slmcLabel(r.checkedBy.slmcNumber)}</span>
          </div>
        ) : (
          <span title={NOT_CHECKED_HINT}>
            <StatusBadge status="not_checked" label="Not checked" variant="warning" />
          </span>
        ),
    },
    {
      key: "dispensed",
      header: "Dispensed",
      width: "12rem",
      render: (r) => <DispensedCell row={r} />,
    },
    {
      key: "validUntil",
      header: "Valid until",
      width: "11rem",
      sortable: true,
      render: (r) => {
        if (r.cancelled)
          return (
            <span title={r.cancelled.reason}>
              <StatusBadge status="cancelled" label={`Cancelled ${formatDisplayDate(r.cancelled.at)}`} variant="muted" />
            </span>
          );
        const { state, date, detail } = validityOf(r.validUntil);
        if (!date) return <span className={customersCss.muted}>No end date</span>;
        if (state === "expired") return <StatusBadge status="expired" label={`Expired ${date}`} variant="danger" />;
        return (
          <div className={customersCss.nameCell}>
            <span>{date}</span>
            <span className={state === "soon" ? customersCss.runsOut : customersCss.nameSub}>{detail}</span>
          </div>
        );
      },
    },
  ];
  const sortColumn = sort ? Object.keys(SORT_KEYS).find((key) => SORT_KEYS[key] === sort.key) : undefined;

  return (
    <div className={customersCss.page}>
      <PageHeader
        title="Prescriptions"
        description={<HeaderLine summary={register?.summary} />}
        actions={
          <span className={css.viewOnly}>
            <IconLock size={14} aria-hidden />
            Recorded, checked and dispensed at the counter
          </span>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {exportError ? <Alert variant="error">{exportError}</Alert> : null}
      {!branchId ? <Alert variant="info">Select a branch to see its prescription register.</Alert> : null}

      <ListToolbar>
        <ListToolbarFilters>
          <PrescriptionsFilterPanel
            applied={panel}
            prescribers={register?.prescribers ?? []}
            validityMonths={register?.validityMonths}
            onApply={(next) => {
              setPanel(next);
              setPage(1);
            }}
          />
          <div className={`${customersCss.listSearch} ${css.search}`} role="search">
            <IconSearch size={15} className={customersCss.listSearchIcon} aria-hidden />
            <input
              type="search"
              className={customersCss.listSearchInput}
              placeholder="Rx, patient or doctor"
              aria-label="Search prescriptions"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <FilterChips
            label="Which prescriptions"
            chips={chips}
            active={status}
            onChange={(id) => {
              // Pressing the applied chip again goes back to all, as on Customers.
              setStatus(id === status ? "all" : id);
              setPage(1);
            }}
          />
        </ListToolbarFilters>
        {canExport ? (
          <ListToolbarActions>
            <ActionButton
              variant="secondary"
              icon={<IconDownload size={15} />}
              onClick={() => void exportList()}
              disabled={exporting || total === 0}
              title="Download every prescription in this list as a CSV file"
            >
              {exporting ? "Exporting…" : "Export"}
            </ActionButton>
          </ListToolbarActions>
        ) : null}
      </ListToolbar>

      <ActiveFilterBanner
        active={panelActive}
        summary={`Filtered · ${total.toLocaleString(DISPLAY_LOCALE)} prescription${total === 1 ? "" : "s"}`}
        pills={panelPills(panel)}
        onClear={() => {
          setPanel(NO_PANEL_FILTERS);
          setPage(1);
        }}
        clearTooltip="Clear the filters"
      />

      <DataTable
        variant="list"
        minTableWidth="960px"
        columns={columns}
        data={register?.items ?? []}
        rowKey={(r) => r.id}
        sortKey={sortColumn}
        sortDir={sort?.dir}
        onSort={(key: string, dir: SortDir | null) => {
          const column = SORT_KEYS[key];
          setSort(dir && column ? { key: column, dir } : null);
          setPage(1);
        }}
        loading={loading}
        onRowClick={(row) => select(row.id)}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        fixedLayout
        emptyIcon={filtered ? <IconSearch size={24} /> : <IconFileText size={24} />}
        emptyTitle={filtered ? "No prescription matches" : "No prescriptions yet"}
        emptyDescription={
          filtered
            ? "Check the Rx number, patient or doctor, or clear the filter."
            : "They appear here once a counter records one in PharmaCeylon POS."
        }
        emptyActions={
          filtered ? (
            <div className={customersCss.emptyActions}>
              <ActionButton variant="secondary" onClick={clearFilters}>
                Clear search and filter
              </ActionButton>
            </div>
          ) : (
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

      {selectedId ? (
        <PrescriptionSheet
          key={selectedId}
          id={selectedId}
          row={register?.items.find((row) => row.id === selectedId) ?? null}
          branchId={branchId}
          canOpenSale={canOpenSale}
          canOpenCustomer={canOpenCustomer}
          onChanged={() => void reload()}
          onClose={() => select(null)}
        />
      ) : null}
    </div>
  );
}

/** The branch's whole register in one line, whatever the filters below it. */
function HeaderLine({ summary }: { summary: RegisterResponse["summary"] }) {
  if (!summary) return <>Every prescription recorded at this branch.</>;
  const n = (value: number) => value.toLocaleString(DISPLAY_LOCALE);
  const alerts = [
    summary.notChecked > 0 ? `${n(summary.notChecked)} not checked by a pharmacist` : null,
    runsOutLine(summary.runsOut),
  ].filter(Boolean);
  return (
    <>
      <span>
        {n(summary.total)} at this branch · {n(summary.valid)} still valid
      </span>
      {alerts.length > 0 ? (
        <span>
          {" · "}
          <span className={customersCss.headerAlert}>{alerts.join(" · ")}</span>
        </span>
      ) : null}
    </>
  );
}

/** The latest sale against it, flagged when the prescription had already ended. */
function DispensedCell({ row }: { row: PrescriptionRow }) {
  const sale = row.dispensings?.[0];
  if (!sale) return <span className={customersCss.muted}>Not yet</span>;
  const late = daysLate(row, sale.dispensedAt);
  const count = row._count.sales;
  return (
    <div className={customersCss.nameCell}>
      <span>
        {formatDisplayDate(sale.dispensedAt)}
        {count > 1 ? ` · ${count} times` : ""}
      </span>
      {late ? (
        <span className={css.lateSub}>{dayCount(late)} after it ended</span>
      ) : (
        <span className={customersCss.nameSub} title={sale.invoiceNo}>
          {sale.invoiceNo}
          {refundNote(sale.status)}
        </span>
      )}
    </div>
  );
}
