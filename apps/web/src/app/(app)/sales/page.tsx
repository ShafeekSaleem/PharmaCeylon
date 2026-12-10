"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import SalesCollectedMoney from "./components/sales-collected-money";
import SalesIncidentNotes from "./components/sales-incident-notes";
import SalesPaymentRecovery from "./components/sales-payment-recovery";
import PendingRefundApprovals from "./components/pending-refund-approvals";
import { useSalesQueueCounts } from "./hooks/use-sales-queue-counts";
import { SalesNeedsAction } from "./components/sales-needs-action";
import {
  isSalesRecoveryQueueView,
  isSalesWorkspaceView,
  type SalesWorkspaceView,
} from "./sales-views";
import SalesHistory from "./sales-history";
import css from "./sales.module.css";

const VIEW_DESCRIPTIONS: Record<SalesWorkspaceView | "history", string> = {
  history: "Every sale at this branch, newest first. Open one for its items, payments and a receipt copy.",
  "pending-approvals":
    "Refunds over the counter limit wait here. Review the request; an approved refund is paid out at the counter.",
  "payment-recovery": "Card payments that did not go through at the counter. Read-only until manager actions ship.",
  "unresolved-money":
    "Card money collected at the counter that is not yet tied to a completed sale. Read-only until counter resolution ships.",
  "incident-notes":
    "Notes written at the counter that still need a back-office look. Read-only until recovery actions ship.",
};

export default function SalesPage() {
  return (
    <Suspense fallback={null}>
      <SalesWorkspace />
    </Suspense>
  );
}

function resolveView(
  raw: string | null,
  mayViewSales: boolean,
  mayApprove: boolean,
  mayManage: boolean,
): SalesWorkspaceView | "history" {
  if (raw === "pending-approvals") {
    return mayApprove ? "pending-approvals" : mayViewSales ? "history" : "pending-approvals";
  }
  if (isSalesWorkspaceView(raw)) {
    if (isSalesRecoveryQueueView(raw) && !mayManage) {
      return mayViewSales ? "history" : mayApprove ? "pending-approvals" : "history";
    }
    return raw;
  }
  if (!mayViewSales && mayApprove) return "pending-approvals";
  return "history";
}

function SalesWorkspace() {
  const params = useSearchParams();
  const { branchId } = useAuth();
  const { permissionKeys, loading, hasLoadedOnce } = usePermissions();
  const mayViewSales = permissionKeys.includes("sales.view");
  const mayApprove = permissionKeys.includes("returns.approve");
  const mayManage = permissionKeys.includes("tenant.management");
  const queueCounts = useSalesQueueCounts(branchId, mayManage, mayApprove);
  if (loading && !hasLoadedOnce) return null;

  const view = resolveView(params.get("view"), mayViewSales, mayApprove, mayManage);
  const dateParam = params.get("date");
  const parsedDate =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(dateParam) : null;
  const date =
    parsedDate && Number.isFinite(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === dateParam
      ? dateParam
      : undefined;

  return (
    <div className={css.page}>
      <PageHeader subtitleOnly description={VIEW_DESCRIPTIONS[view]} />
      <SalesNeedsAction counts={queueCounts} mayApprove={mayApprove} mayManage={mayManage} view={view} />
      {view !== "history" && mayViewSales ? (
        <Link href="/sales" className={css.backLink}>
          ← All sales
        </Link>
      ) : null}
      {view === "pending-approvals" ? (
        <PendingRefundApprovals />
      ) : view === "incident-notes" ? (
        <SalesIncidentNotes />
      ) : view === "payment-recovery" ? (
        <SalesPaymentRecovery />
      ) : view === "unresolved-money" ? (
        <SalesCollectedMoney />
      ) : mayViewSales ? (
        <SalesHistory key={date} initialDate={date} />
      ) : (
        <p>You don&apos;t have access to sales or refund approvals at this branch.</p>
      )}
    </div>
  );
}
