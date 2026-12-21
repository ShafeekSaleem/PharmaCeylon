"use client";

import { usePermissions } from "@/lib/permissions";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { DashboardPanel } from "../components/dashboard-panel";
import { supplierPaymentInsights } from "../lib/card-insights";
import type { DashboardData } from "../hooks/use-dashboard-data";
import list from "../components/widget-list.module.css";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What is owed to suppliers. On a branch it covers that branch's own invoices, and says how much
 * more is owed by the business as a whole (invoices not tied to a branch). */
export function SupplierPaymentsDueWidget({ data }: { data: DashboardData }) {
  const { permissionKeys } = usePermissions();
  const canViewInvoices =
    permissionKeys.includes("purchasing.invoice") ||
    permissionKeys.includes("suppliers.pay");
  if (!data.canViewReports) return null;
  const financial = data.failedSections.has("Financial Snapshot") ? null : data.financial;
  const due = financial?.payablesDue;
  const branch = financial?.scope === "branch";
  const businessWide = branch ? financial?.payablesBusinessWide : null;
  return (
    <DashboardPanel
      title="Supplier payments"
      subtitle={branch ? "Invoices for this branch only" : "Company-wide"}
      footerHref={canViewInvoices ? "/purchasing/invoices?status=outstanding" : undefined}
      footerLabel="Supplier invoices"
      compact
      insights={
        due ? supplierPaymentInsights({
              overdue: due.overdue,
              nextSevenDays: due.nextSevenDays,
              outstanding: financial?.payablesOutstanding ?? 0,
              canViewInvoices,
            }) : []
      }
    >
      {financial && due ? (
        <>
          <dl className={list.headline}>
            <dt>
              {branch
                ? `Owed by ${data.branchName || "this branch"}`
                : "Owed to suppliers"}
            </dt>
            <dd>
              <span className={list.headlineValue}>
                {formatMoney(financial.payablesOutstanding)}
              </span>
              <span className={list.rowDetail}>
                {plural(financial.payablesSupplierCount, "supplier", "suppliers")}
                {financial.payablesInvoiceCount != null
                  ? ` · ${plural(financial.payablesInvoiceCount, "open invoice", "open invoices")}`
                  : ""}
              </span>
            </dd>
          </dl>
          <dl className={list.money}>
            {(
              [
                ["Overdue", due.overdue, list.dotDanger],
                ["Due in 7 days", due.nextSevenDays, list.dotWarn],
                ["Later", due.later, ""],
              ] as const
            ).map(([label, amount, tone]) => (
              <div className={list.moneyRow} key={label}>
                <span
                  className={`${list.dot}${amount > 0 && tone ? ` ${tone}` : ""}`}
                  aria-hidden
                />
                <dt>{label}</dt>
                <dd>{formatMoney(amount)}</dd>
              </div>
            ))}
          </dl>
          {businessWide && businessWide.outstanding > 0 ? (
            <p className={list.note}>
              {formatMoney(businessWide.outstanding)} more is owed for the business as a whole,
              not tied to a branch.
            </p>
          ) : null}
        </>
      ) : (
        <p className={list.empty}>
          {data.loading
            ? "Loading supplier payments…"
            : "Supplier payments unavailable."}
        </p>
      )}
    </DashboardPanel>
  );
}
