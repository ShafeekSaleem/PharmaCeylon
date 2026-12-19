"use client";

import Link from "next/link";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { usePermissions } from "@/lib/permissions";
import { DashboardPanel } from "../components/dashboard-panel";
import type { FinancialSnapshot } from "../hooks/use-dashboard-data";
import { paymentMixColor } from "../lib/payment-mix-colors";
import { paymentMixShares } from "./owner-payment-mix";
import list from "../components/widget-list.module.css";
import wide from "../components/financial-snapshot.module.css";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** Today's gross margin across every branch, from the margin report's own sales (redesign, Dec 2026). */
export type BusinessMargin = { pct: number | null; grossProfit: number; revenue: number };

/** Adds up margin report rows: gross profit, the sales it was made on and the margin between them. */
export function marginTotals(
  items: ReadonlyArray<{ revenue: string | number; margin: string | number }>,
): BusinessMargin {
  const revenue = items.reduce((n, row) => n + Number(row.revenue), 0);
  const grossProfit = items.reduce((n, row) => n + Number(row.margin), 0);
  return { pct: revenue !== 0 ? (grossProfit / revenue) * 100 : null, grossProfit, revenue };
}

/** How a way to pay reads on the card: "bank_transfer" becomes "Bank Transfer". */
export function paymentMethodLabel(method: string): string {
  return method.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * The owners' Money card on All branches: what the business owes suppliers, its gross margin and
 * how customers paid, across every branch. Managers get Expiring soon in this place instead.
 */
export function BusinessMoneyCard({
  financial,
  financialFailed,
  margin,
  paymentMix,
  paymentPeriod,
  loading,
}: {
  financial: FinancialSnapshot | null;
  financialFailed: boolean;
  /** null when the margin couldn't be loaded or there are no sales with costs yet. */
  margin: BusinessMargin | null;
  paymentMix: Array<{ method: string; value: number }>;
  paymentPeriod: string;
  loading: boolean;
}) {
  const { permissionKeys } = usePermissions();
  const canViewInvoices =
    permissionKeys.includes("purchasing.invoice") ||
    permissionKeys.includes("suppliers.pay");
  const due = financial?.payablesDue;
  const shares = paymentMixShares(
    paymentMix.map(({ method, value }) => ({
      label: paymentMethodLabel(method),
      value,
      color: paymentMixColor(method),
    })),
  );
  const payDescription = shares
    .map((p) => `${p.label} ${p.pct.toFixed(0)} percent`)
    .join(", ");
  const owedDetail = financial
    ? [
        plural(financial.payablesSupplierCount, "supplier", "suppliers"),
        due && due.overdue > 0 ? `${formatMoney(due.overdue)} overdue` : null,
        due && due.nextSevenDays > 0
          ? `${formatMoney(due.nextSevenDays)} due in 7 days`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  return (
    <DashboardPanel
      title="Money"
      subtitle="Business-wide · owners only"
      footerHref="/reports?category=profitability&report=gross-profit"
      footerLabel="Financial reports"
      compact
    >
      <dl className={list.headline}>
        <dt>Owed to suppliers</dt>
        <dd>
          {financial && !financialFailed ? (
            <>
              {canViewInvoices ? (
                <Link
                  className={`${list.headlineValue} ${list.headlineLink}`}
                  href="/purchasing/invoices"
                  aria-label={`Review supplier payments, ${formatMoney(financial.payablesOutstanding)} owed`}
                >
                  {formatMoney(financial.payablesOutstanding)}
                </Link>
              ) : (
                <span className={list.headlineValue}>
                  {formatMoney(financial.payablesOutstanding)}
                </span>
              )}
              <span className={list.rowDetail}>{owedDetail}</span>
            </>
          ) : (
            <span className={list.rowDetail}>
              {loading && !financialFailed
                ? "Loading supplier payments…"
                : "Supplier payments unavailable."}
            </span>
          )}
        </dd>
      </dl>
      <dl className={list.money}>
        <div className={list.moneyRow}>
          <span className={list.dot} aria-hidden />
          <dt>Gross margin today</dt>
          <dd>{margin?.pct != null ? `${margin.pct.toFixed(1)}%` : "—"}</dd>
        </div>
      </dl>
      <p className={list.note}>
        {margin?.pct != null
          ? `${formatMoney(margin.grossProfit)} on ${formatMoney(margin.revenue)} sales`
          : loading
            ? "Loading margin…"
            : margin
              ? "No sales yet today"
              : "No margin figures yet"}
      </p>
      <dl className={list.payMix}>
        <dt className={list.payMixTitle}>
          How customers paid
          <span>{paymentPeriod}</span>
        </dt>
        {shares.length > 0 ? (
          <dd>
            <span className={wide.payBar} role="img" aria-label={payDescription}>
              {shares.map((p) => (
                <i key={p.label} style={{ flexGrow: p.pct, background: p.color }} />
              ))}
            </span>
            <span className={wide.payLegend}>
              {shares.map((p) => (
                <span key={p.label} title={`${p.label} · ${formatMoney(p.value)}`}>
                  <i style={{ background: p.color }} aria-hidden />
                  {p.label} {p.pct.toFixed(0)}%
                </span>
              ))}
            </span>
          </dd>
        ) : (
          <dd className={list.empty}>
            {loading
              ? "Loading payments…"
              : `No payments recorded ${paymentPeriod.toLowerCase()}.`}
          </dd>
        )}
      </dl>
    </DashboardPanel>
  );
}
