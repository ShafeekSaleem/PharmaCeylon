"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueueDeepLink } from "../lib/use-queue-deep-link";
import { useSalesRecoveryDeepLink } from "../lib/sales-recovery-deep-link";
import { Alert } from "@/components/alert";
import { ActionButton, DataTable, PageHeader, type Column } from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { isSalesQueueForbidden, SalesQueueAccessDenied } from "./sales-queue-access";
import {
  fetchCollectedMoney,
  fetchCollectedMoneyByPaymentId,
} from "../services/sales-api";
import { unresolvedMoneyStatusBadge } from "../sync-badges";
import type { CollectedMoneyRow } from "../types";
import { paymentMethodLabel } from "../support-labels";
import { formatDateTime, minorToMoney } from "../utils";
import { SalesQueueDeepLinkNotice } from "./sales-queue-deep-link-notice";
import { SalesReadOnlyDrawer } from "./sales-read-only-drawer";
import css from "../sales.module.css";

const PAGE_SIZE = 25;

const COLLECTED_MONEY_DEEP_LINK_KEYS = ["paymentId"] as const;

export default function SalesCollectedMoney() {
  const { branchId } = useAuth();
  const { read, clearIds } = useSalesRecoveryDeepLink(COLLECTED_MONEY_DEEP_LINK_KEYS);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({
    items: [] as CollectedMoneyRow[],
    total: 0,
    loadedPage: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const loadGen = useRef(0);
  const prevBranchId = useRef<string | null>(branchId);

  const reload = useCallback(async () => {
    if (!branchId) return;
    const generation = ++loadGen.current;
    setLoading(true);
    setError(null);
    setPermissionDenied(false);
    try {
      const next = await fetchCollectedMoney(page, PAGE_SIZE);
      if (generation !== loadGen.current) return;
      setData({ items: next.items, total: next.total, loadedPage: next.page });
    } catch (err) {
      if (generation !== loadGen.current) return;
      if (isSalesQueueForbidden(err)) {
        setPermissionDenied(true);
        return;
      }
      setError(err instanceof Error ? err.message : "Couldn't load unresolved money");
    } finally {
      if (generation === loadGen.current) setLoading(false);
    }
  }, [branchId, page]);

  const matchRow = useCallback(
    (row: CollectedMoneyRow, id: string) => row.id === id,
    [],
  );
  const fetchById = useCallback(
    (id: string) => fetchCollectedMoneyByPaymentId(id),
    [],
  );
  const onFetchForbidden = useCallback(() => setPermissionDenied(true), []);
  const onFetchError = useCallback(
    (message: string) => setError(message),
    [],
  );

  const deepPaymentId = read("paymentId");
  const { selected, setSelected, notice, closeDrawer, dismissNotice } = useQueueDeepLink({
    deepId: deepPaymentId,
    clearIds,
    items: data.items,
    total: data.total,
    page,
    setPage,
    itemsPage: data.loadedPage,
    pageSize: PAGE_SIZE,
    loading,
    matchRow,
    noticeScopeKey: branchId ?? "",
    fetchById,
    onFetchForbidden,
    onFetchError,
  });

  useEffect(() => {
    if (prevBranchId.current === branchId) return;
    prevBranchId.current = branchId;
    loadGen.current += 1;
    setPage(1);
    setData({ items: [], total: 0, loadedPage: 0 });
    setError(null);
    setPermissionDenied(false);
    setSelected(null);
    clearIds();
  }, [branchId, clearIds, setSelected]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const columns: Column<CollectedMoneyRow>[] = [
    {
      key: "amount",
      header: "Amount",
      width: "8rem",
      align: "right",
      render: (row) => <span className={css.amount}>{minorToMoney(row.amountMinor)}</span>,
    },
    {
      key: "method",
      header: "Method",
      width: "7rem",
      render: (row) => paymentMethodLabel(row.method),
    },
    {
      key: "status",
      header: "Status",
      width: "8rem",
      render: () => unresolvedMoneyStatusBadge(),
    },
    {
      key: "shift",
      header: "Shift",
      width: "7rem",
      render: (row) => row.shiftNumber ?? "—",
    },
    { key: "staff", header: "Staff", width: "9rem", render: (row) => row.staffName },
    {
      key: "collected",
      header: "Collected",
      width: "10rem",
      render: (row) => formatDateTime(row.collectedAt),
    },
    {
      key: "receipt",
      header: "Receipt",
      width: "9rem",
      render: (row) => row.receiptNumber ?? "—",
    },
  ];

  if (!branchId) return <p>Select a branch to review unresolved collected money.</p>;
  if (permissionDenied) {
    return (
      <div className={css.page}>
        <PageHeader
          subtitleOnly
          description="Card money collected at the counter that is not yet tied to a completed sale."
        />
        <SalesQueueAccessDenied />
      </div>
    );
  }

  return (
    <div className={css.page}>
      <PageHeader
        subtitleOnly
        description="Card money collected at the counter that is not yet tied to a completed sale. Read-only until counter resolution ships."
      />
      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? (
        <SalesQueueDeepLinkNotice message={notice} onDismiss={dismissNotice} />
      ) : null}
      <div className={css.toolbar}>
        <ActionButton variant="secondary" onClick={() => void reload()} disabled={loading}>
          Refresh
        </ActionButton>
        <span role="status">
          {loading ? "Loading unresolved money…" : `${data.total} unresolved`}
        </span>
      </div>
      <DataTable
        variant="list"
        columns={columns}
        data={data.items}
        rowKey={(row) => row.id}
        loading={loading}
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        onPageChange={setPage}
        onRowClick={setSelected}
        emptyTitle="No unresolved collected money"
        emptyDescription="When the counter collects payment without a matching sale, it appears here."
      />
      <SalesReadOnlyDrawer
        open={!!selected}
        title="Unresolved collected money"
        onClose={closeDrawer}
      >
        {selected ? (
          <dl className={css.facts}>
            <div className={css.fact}>
              <dt>Amount</dt>
              <dd className={css.amount}>{minorToMoney(selected.amountMinor)}</dd>
            </div>
            <div className={css.fact}>
              <dt>Method</dt>
              <dd>{paymentMethodLabel(selected.method)}</dd>
            </div>
            <div className={css.fact}>
              <dt>Status</dt>
              <dd>{unresolvedMoneyStatusBadge()}</dd>
            </div>
            <div className={css.fact}>
              <dt>Provider ref</dt>
              <dd>{selected.providerReference || "—"}</dd>
            </div>
            <div className={css.fact}>
              <dt>Approval code</dt>
              <dd>{selected.approvalCode || "—"}</dd>
            </div>
            <div className={css.fact}>
              <dt>Approved</dt>
              <dd>{selected.approvedAt ? formatDateTime(selected.approvedAt) : "—"}</dd>
            </div>
            <div className={css.fact}>
              <dt>Collected</dt>
              <dd>{formatDateTime(selected.collectedAt)}</dd>
            </div>
            <div className={css.fact}>
              <dt>Shift</dt>
              <dd>{selected.shiftNumber ?? "—"}</dd>
            </div>
            <div className={css.fact}>
              <dt>Staff</dt>
              <dd>{selected.staffName}</dd>
            </div>
            <div className={css.fact}>
              <dt>Receipt number</dt>
              <dd>{selected.receiptNumber ?? "—"}</dd>
            </div>
          </dl>
        ) : null}
      </SalesReadOnlyDrawer>
    </div>
  );
}
