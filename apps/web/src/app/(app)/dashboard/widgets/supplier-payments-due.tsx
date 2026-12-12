"use client";

import { usePermissions } from "@/lib/permissions";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { DashboardPanel } from "../components/dashboard-panel";
import type { DashboardData } from "../hooks/use-dashboard-data";
import css from "../components/branch-overview.module.css";

export function SupplierPaymentsDueWidget({ data }: { data: DashboardData }) {
  const { permissionKeys } = usePermissions();
  const canViewInvoices =
    permissionKeys.includes("purchasing.invoice") ||
    permissionKeys.includes("suppliers.pay");
  if (!data.canViewReports) return null;
  const due = data.financial?.payablesDue;
  return (
    <DashboardPanel
      title="Supplier payments due"
      subtitle="Company-wide outstanding invoice balances"
      footerHref={canViewInvoices ? "/purchasing/invoices" : undefined}
      footerLabel="Open supplier invoices"
      compact
    >
      {due ? (
        <dl className={css.financial}>
          {(
            [
              ["Overdue", due.overdue],
              ["Due in 7 days", due.nextSevenDays],
              ["Later", due.later],
            ] as const
          ).map(([label, amount]) => (
            <div className={css.financeMetric} key={label}>
              <dt>{label}</dt>
              <dd>{formatMoney(amount)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>
          {data.loading
            ? "Loading supplier payments…"
            : "Supplier payments unavailable."}
        </p>
      )}
    </DashboardPanel>
  );
}
