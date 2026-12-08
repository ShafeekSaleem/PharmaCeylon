"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import { DISPLAY_LOCALE, formatDayMonth, formatDisplayTime } from "@pharmaceylon/shared";
import { IconActivity, IconDownload, IconSearch } from "@/components/icons";
import {
  ActionButton,
  ActiveFilterBanner,
  DataTable,
  PageHeader,
  FilterChips,
  StatusBadge,
  type Column,
  type FilterPill,
} from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import layoutCss from "../purchasing/purchasing.module.css";
import scss from "./audit.module.css";
import {
  ACTION_OPTIONS,
  DATE_RANGE_OPTIONS,
  DEFAULT_FILTERS,
  MODULE_OPTIONS,
  PAGE_SIZE,
  QUICK_CAPSULES,
} from "./constants";
import { useAuditEvents } from "./hooks/use-audit-events";
import { useAuditSummary } from "./hooks/use-audit-summary";
import type { AuditEventRow, AuditFilters, AuditProvenanceFilter } from "./types";
import {
  auditEntityHref,
  auditEntityLabel,
  auditEventIcon,
  auditEventTone,
  exportAuditEventsCsv,
  formatAuditEventLabel,
  summarizeAuditPayload,
  type AuditTone,
} from "./utils";

const PROVENANCE_KIND_LABEL: Record<AuditProvenanceFilter["kind"], string> = {
  terminal: "Counter",
  shift: "Shift",
  command: "Command",
  person: "Person",
};

const TONE_CLASS: Record<AuditTone, string> = {
  teal: scss.evTeal,
  blue: scss.evBlue,
  amber: scss.evAmber,
  red: scss.evRed,
};

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString(DISPLAY_LOCALE)} ${n === 1 ? one : many}`;
}

export default function AuditPage() {
  return (
    <Suspense fallback={<div className={layoutCss.loading}>Loading audit log…</div>}>
      <AuditPageContent />
    </Suspense>
  );
}

function filtersFromSearchParams(searchParams: ReturnType<typeof useSearchParams>): AuditFilters {
  const entityName = searchParams.get("entityName");
  const entityId = searchParams.get("entityId");
  if (!entityName || !entityId) return DEFAULT_FILTERS;
  return {
    ...DEFAULT_FILTERS,
    entityName,
    entityId,
    entityLabel: searchParams.get("entityLabel"),
  };
}

function AuditPageContent() {
  const searchParams = useSearchParams();
  const { branchId } = useAuth();
  // Read the deep-link scope synchronously on first render (rather than via an effect
  // that fires after mount) so there is never an unfiltered fetch that a moment later
  // races the real, scoped one — see the requestId guard in useAuditEvents for the rest
  // of that fix.
  const [filters, setFilters] = useState<AuditFilters>(() => filtersFromSearchParams(searchParams));
  const [page, setPage] = useState(1);
  const effectiveBranchId = filters.branchScope === "branch" && branchId ? branchId : undefined;

  useEffect(() => {
    const entityName = searchParams.get("entityName");
    const entityId = searchParams.get("entityId");
    if (entityName && entityId) {
      setFilters((f) =>
        f.entityId === entityId
          ? f
          : { ...f, entityName, entityId, entityLabel: searchParams.get("entityLabel") },
      );
    }
    // Only reacts to a genuinely new deep link after mount (e.g. clicking another
    // entity's "view audit trail" link while already on this page) — the initial
    // value is handled by the lazy useState above, not here.
  }, [searchParams]);

  useEffect(() => {
    setPage(1);
  }, [
    filters.q,
    filters.module,
    filters.action,
    filters.severity,
    filters.dateRange,
    filters.branchScope,
    filters.entityName,
    filters.entityId,
    filters.provenance?.id,
    effectiveBranchId,
  ]);

  const events = useAuditEvents(filters, page, effectiveBranchId);
  const summary = useAuditSummary(effectiveBranchId);
  const totals = summary.data;

  const activeCapsuleKey = useMemo(() => {
    const match = QUICK_CAPSULES.find(
      (c) =>
        c.module === filters.module &&
        c.severity === filters.severity &&
        c.dateRange === filters.dateRange,
    );
    return match?.key ?? null;
  }, [filters.module, filters.severity, filters.dateRange]);

  function applyCapsule(capsule: (typeof QUICK_CAPSULES)[number]) {
    setFilters((f) => ({
      ...f,
      module: capsule.module,
      severity: capsule.severity,
      dateRange: capsule.dateRange,
    }));
  }

  const hasActiveFilters =
    !!filters.q ||
    filters.module !== "all" ||
    filters.action !== "all" ||
    filters.severity !== "all" ||
    filters.dateRange !== "all" ||
    filters.branchScope !== "all" ||
    filters.provenance !== null;

  const activeFilterPills: FilterPill[] = [
    ...(filters.branchScope === "branch" ? [{ key: "branch", label: "This branch only" }] : []),
    ...(filters.module !== "all"
      ? [{ key: "module", label: MODULE_OPTIONS.find((o) => o.value === filters.module)?.label ?? filters.module }]
      : []),
    ...(filters.action !== "all"
      ? [{ key: "action", label: ACTION_OPTIONS.find((o) => o.value === filters.action)?.label ?? filters.action }]
      : []),
    ...(filters.severity === "critical" ? [{ key: "severity", label: "Critical only" }] : []),
    ...(filters.dateRange !== "all"
      ? [
          {
            key: "date",
            label: DATE_RANGE_OPTIONS.find((o) => o.value === filters.dateRange)?.label ?? filters.dateRange,
          },
        ]
      : []),
    ...(filters.provenance
      ? [{ key: "provenance", label: `${PROVENANCE_KIND_LABEL[filters.provenance.kind]}: ${filters.provenance.label}` }]
      : []),
  ];

  function clearFilters() {
    setFilters((f) => ({
      ...DEFAULT_FILTERS,
      entityName: f.entityName,
      entityId: f.entityId,
      entityLabel: f.entityLabel,
    }));
  }

  function clearEntityScope() {
    setFilters((f) => ({ ...f, entityName: null, entityId: null, entityLabel: null }));
  }

  /** W10 #72: clicking a counter, shift, command or person narrows the log to it. */
  const filterBy = useCallback(
    (provenance: AuditProvenanceFilter) => setFilters((f) => ({ ...f, provenance })),
    [],
  );

  const columns: Column<AuditEventRow>[] = useMemo(
    () => [
      {
        key: "createdAt",
        header: "When",
        width: "6.5rem",
        render: (row) => (
          <span className={scss.stack}>
            <span>{formatDisplayTime(row.createdAt)}</span>
            <span className={scss.sub}>{formatDayMonth(row.createdAt)}</span>
          </span>
        ),
      },
      {
        key: "actor",
        header: "Who",
        width: "10rem",
        render: (row) => row.actor?.fullName ?? <span className={layoutCss.muted}>System</span>,
      },
      {
        key: "event",
        header: "What happened",
        render: (row) => {
          const tone = auditEventTone(row.eventName, row.critical);
          const Icon = auditEventIcon(row.eventName);
          const href = auditEntityHref(row.entityName, row.entityId);
          const display = row.entityLabel ?? `${row.entityId.slice(0, 8)}…`;
          const summary = summarizeAuditPayload(row.eventName, row.payload);
          return (
            <span className={scss.whatCell}>
              <span className={`${scss.evIcon} ${TONE_CLASS[tone]}`}>
                <Icon size={13} />
              </span>
              <span className={scss.stack}>
                <span>
                  {formatAuditEventLabel(row.eventName)}
                  <span className={scss.entityType}> · {auditEntityLabel(row.entityName)} </span>
                  {href ? (
                    <Link href={href} className={scss.entityLink}>
                      {display}
                    </Link>
                  ) : (
                    <span className={layoutCss.muted}>{display}</span>
                  )}
                </span>
                {summary ? (
                  <span className={scss.sub} title={summary}>
                    {summary}
                  </span>
                ) : null}
              </span>
            </span>
          );
        },
      },
      {
        key: "where",
        header: "Where",
        width: "11rem",
        render: (row) => {
          const p = row.provenance;
          const hasCounter = Boolean(p?.terminal || p?.shift || p?.commandId);
          return (
            <span className={scss.stack}>
              <span>{row.branch?.name ?? <span className={layoutCss.muted}>Every branch</span>}</span>
              {hasCounter && p ? (
                <span className={`${scss.provenanceCell} ${scss.sub}`}>
                  {p.terminal ? (
                    <button
                      type="button"
                      className={scss.provenanceLink}
                      title="Show this counter's events"
                      onClick={() => filterBy({ kind: "terminal", id: p.terminal!.id, label: p.terminal!.label ?? "Counter" })}
                    >
                      {p.terminal.label ?? "Counter"}
                    </button>
                  ) : null}
                  {p.shift ? (
                    <button
                      type="button"
                      className={scss.provenanceLink}
                      title="Show this shift's events"
                      onClick={() => filterBy({ kind: "shift", id: p.shift!.id, label: p.shift!.number ?? "Shift" })}
                    >
                      {p.shift.number ?? "Shift"}
                    </button>
                  ) : null}
                  {p.commandId ? (
                    <button
                      type="button"
                      className={scss.provenanceLink}
                      title={`Command ${p.commandId}: show every event for it`}
                      onClick={() => filterBy({ kind: "command", id: p.commandId!, label: `${p.commandId!.slice(0, 8)}…` })}
                    >
                      Cmd {p.commandId.slice(0, 8)}
                    </button>
                  ) : null}
                </span>
              ) : null}
            </span>
          );
        },
      },
      {
        key: "people",
        header: "Asked, approved, done",
        width: "12rem",
        render: (row) => {
          const p = row.provenance;
          const people = (
            [
              ["Asked", p?.requestedBy],
              ["Approved", p?.approvedBy],
              ["Done", p?.executedBy],
            ] as const
          ).filter(([, who]) => who);
          if (people.length === 0) return <span className={layoutCss.muted}>—</span>;
          return (
            <span className={scss.stack}>
              {people.map(([role, who]) => (
                <span key={role}>
                  <span className={layoutCss.muted}>{role}: </span>
                  <button
                    type="button"
                    className={scss.provenanceLink}
                    title="Show everything this person asked for, approved or did"
                    onClick={() => filterBy({ kind: "person", id: who!.id, label: who!.name ?? "Unknown" })}
                  >
                    {who!.name ?? "Unknown"}
                  </button>
                </span>
              ))}
            </span>
          );
        },
      },
      {
        key: "critical",
        header: <span className={scss.srOnly}>Critical</span>,
        width: "6rem",
        align: "right",
        render: (row) =>
          row.critical ? (
            <StatusBadge
              status="critical"
              variant="danger"
              label={row.eventName.startsWith("auth.") ? "Security" : "Critical"}
            />
          ) : null,
      },
    ],
    [filterBy],
  );

  return (
    <div className={layoutCss.page}>
      <PageHeader
        subtitleOnly
        floatingActions
        description={
          totals
            ? `Today ${plural(totals.eventsToday, "event")} by ${plural(totals.activeActors, "person", "people")} · every change, sale and sign-in, with who did it and where · cannot be edited`
            : "Every change, sale and sign-in, with who did it and where · cannot be edited"
        }
        actions={
          <ActionButton
            variant="secondary"
            icon={<IconDownload size={16} />}
            tooltip="Export the current page of results as CSV"
            onClick={() => exportAuditEventsCsv(events.items)}
            disabled={events.items.length === 0}
          >
            Export CSV
          </ActionButton>
        }
      />

      {(events.error || summary.error) && <Alert variant="error">{events.error ?? summary.error}</Alert>}

      {filters.entityName && filters.entityId ? (
        <ActiveFilterBanner
          active
          summary={`Filtered to ${auditEntityLabel(filters.entityName)}`}
          pills={[
            { key: "entity", label: filters.entityLabel ?? `${filters.entityId.slice(0, 8)}…` },
          ]}
          onClear={clearEntityScope}
          clearTooltip="Show audit events for all entities"
        />
      ) : null}

      {totals && (totals.criticalActions > 0 || totals.failedLogins > 0) ? (
        <section className={scss.attention} aria-label="Needs a look">
          {totals.criticalActions > 0 ? (
            <button
              type="button"
              className={scss.attentionItem}
              aria-pressed={filters.severity === "critical" && filters.dateRange === "today"}
              onClick={() => setFilters((f) => ({ ...f, severity: "critical", dateRange: "today", module: "all" }))}
            >
              {plural(totals.criticalActions, "critical action")} today
            </button>
          ) : null}
          {totals.failedLogins > 0 ? (
            <button
              type="button"
              className={scss.attentionItem}
              aria-pressed={filters.action === "login_failed" && filters.dateRange === "today"}
              onClick={() => setFilters((f) => ({ ...f, action: "login_failed", dateRange: "today" }))}
            >
              {plural(totals.failedLogins, "failed sign-in")} today
            </button>
          ) : null}
        </section>
      ) : null}

      <FilterChips
        label="Quick filters"
        chips={QUICK_CAPSULES.map((c) => ({ id: c.key, label: c.label }))}
        active={activeCapsuleKey}
        onChange={(key) => {
          const capsule = QUICK_CAPSULES.find((c) => c.key === key);
          if (capsule) applyCapsule(capsule);
        }}
      />

      <div className={layoutCss.toolbar}>
        <div className={scss.scopeToggle} role="tablist" aria-label="Branch scope">
          <button
            type="button"
            role="tab"
            aria-selected={filters.branchScope === "all"}
            className={`${scss.scopeBtn} ${filters.branchScope === "all" ? scss.scopeBtnActive : ""}`}
            onClick={() => setFilters((f) => ({ ...f, branchScope: "all" }))}
          >
            All branches
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filters.branchScope === "branch"}
            className={`${scss.scopeBtn} ${filters.branchScope === "branch" ? scss.scopeBtnActive : ""}`}
            onClick={() => setFilters((f) => ({ ...f, branchScope: "branch" }))}
            disabled={!branchId}
            data-tooltip={branchId ? undefined : "Select a branch first"}
          >
            This branch
          </button>
        </div>
        <div className={layoutCss.searchWrap}>
          <IconSearch size={15} className={layoutCss.searchIcon} />
          <input
            type="search"
            className={layoutCss.searchInput}
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder="Search by event, entity, or actor…"
            aria-label="Search audit events"
          />
        </div>
        <InventoryFilterSelect
          label="Module"
          value={filters.module}
          options={MODULE_OPTIONS}
          onChange={(v) => setFilters((f) => ({ ...f, module: v as AuditFilters["module"] }))}
        />
        <InventoryFilterSelect
          label="Action"
          value={filters.action}
          options={ACTION_OPTIONS}
          onChange={(v) => setFilters((f) => ({ ...f, action: v }))}
        />
        <InventoryFilterSelect
          label="Date range"
          value={filters.dateRange}
          options={DATE_RANGE_OPTIONS}
          onChange={(v) => setFilters((f) => ({ ...f, dateRange: v as AuditFilters["dateRange"] }))}
        />
        <span className={layoutCss.toolbarSpacer} />
      </div>

      <ActiveFilterBanner
        active={hasActiveFilters}
        summary={`Filtered · ${events.total} event${events.total === 1 ? "" : "s"}`}
        pills={activeFilterPills}
        onClear={clearFilters}
        clearTooltip="Reset all audit filters"
      />

      <DataTable
        columns={columns}
        data={events.items}
        rowKey={(r) => r.id}
        rowClassName={(r) => (r.critical ? scss.rowCritical : undefined)}
        loading={events.loading}
        page={page}
        pageSize={PAGE_SIZE}
        total={events.total}
        onPageChange={setPage}
        emptyTitle={hasActiveFilters ? "No events match your filters" : "No audit events yet"}
        emptyDescription={
          hasActiveFilters
            ? "Try clearing filters or adjusting your search"
            : "Activity across the tenant will appear here as it happens"
        }
        emptyIcon={<IconActivity size={48} />}
        compact
      />
    </div>
  );
}
