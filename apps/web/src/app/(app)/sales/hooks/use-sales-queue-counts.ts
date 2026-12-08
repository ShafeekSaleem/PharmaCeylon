import { useEffect, useState } from "react";
import {
  fetchCollectedMoneyTotal,
  fetchIncidentNotesTotal,
  fetchPaymentRecoveryTotal,
  fetchRefundApprovalsTotal,
} from "../services/sales-api";

export type SalesQueueCounts = {
  refundApprovals: number | null;
  incidentNotes: number | null;
  paymentRecovery: number | null;
  collectedMoney: number | null;
};

const EMPTY: SalesQueueCounts = {
  refundApprovals: null,
  incidentNotes: null,
  paymentRecovery: null,
  collectedMoney: null,
};

/**
 * Counts for the Sales "Needs action" strip. Recovery queue totals require
 * `tenant.management` on the API (PR #247 review); refund approvals need `returns.approve`.
 */
export function useSalesQueueCounts(
  branchId: string | null,
  mayManage: boolean,
  mayApprove = false,
): SalesQueueCounts {
  const [counts, setCounts] = useState<SalesQueueCounts>(EMPTY);

  useEffect(() => {
    if (!branchId || (!mayManage && !mayApprove)) {
      setCounts(EMPTY);
      return;
    }
    let cancelled = false;
    void (async () => {
      const [refundApprovals, incidentNotes, paymentRecovery, collectedMoney] = await Promise.all([
        mayApprove ? fetchRefundApprovalsTotal(branchId).catch(() => null) : Promise.resolve(null),
        mayManage ? fetchIncidentNotesTotal().catch(() => null) : Promise.resolve(null),
        mayManage ? fetchPaymentRecoveryTotal().catch(() => null) : Promise.resolve(null),
        mayManage ? fetchCollectedMoneyTotal().catch(() => null) : Promise.resolve(null),
      ]);
      if (!cancelled) {
        setCounts({ refundApprovals, incidentNotes, paymentRecovery, collectedMoney });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [branchId, mayManage, mayApprove]);

  return counts;
}
