"use client";

import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { formatMoney } from "@/app/(app)/inventory/utils";
import type { FinancialSnapshot } from "../hooks/use-dashboard-data";
import { DayChange } from "./dashboard-figure";
import { DashboardWidgetLink } from "./dashboard-panel";
import css from "./branch-overview.module.css";
import money from "./money-today.module.css";
import { InsightStrip } from "./insight-strip";
import { WidgetTitleIcon } from "./widget-title-icon";

export type MoneyPayShare = { label: string; pct: number; value: number; color: string };

/** A whole-rupee figure for the small lines under each total: "182,000". */
const whole = (value: number) =>
  value.toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 0 });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The payment colours, lightened to match the card's soft tones (Dec 20). */
const soft = (color: string) => `color-mix(in srgb, ${color} 55%, var(--pc-card-bg))`;
const pct = (part: number, total: number) => (total > 0 ? (part / total) * 100 : 0);

type Props = {
  /** The card's heading id, unique on the page. */
  titleId: string;
  /** "Colombo — Main" or "3 branches". */
  scopeLabel: string;
  /** "as of 19:12", when the sales figures carry a time. */
  asOf?: string | null;
  /** Net sales today and yesterday at the same time; null when they couldn't load. */
  sales: { today: number; yesterday: number } | null;
  /** Today's gross margin on the margin report's own sales; null when unavailable. */
  margin: { pct: number | null; grossProfit: number; revenue: number } | null;
  financial: FinancialSnapshot | null;
  financialFailed?: boolean;
  payShares: MoneyPayShare[];
  /** "Today", "This week" or "This month": the period the payment shares cover. */
  payPeriod: string;
  reportsHref: string;
  /** The person may open supplier invoices, so the supplier total links there. */
  canViewInvoices: boolean;
  loading?: boolean;
};

/**
 * Money today (Dec 20, option A of the mockups): what came in today, what customers owe and what
 * the business owes suppliers, with how customers paid underneath. The same card on Current branch
 * (one branch's figures, laid out in three tiles across a wide card) and All branches (every
 * branch's figures, stacked in a narrow card).
 */
export function MoneyTodayCard({
  titleId,
  scopeLabel,
  asOf,
  sales,
  margin,
  financial,
  financialFailed = false,
  payShares,
  payPeriod,
  reportsHref,
  canViewInvoices,
  loading = false,
}: Props) {
  const owedByCustomers = financial?.receivablesOutstanding ?? 0;
  const age = financial?.receivablesAge;
  const owedToSuppliers = financial?.payablesOutstanding ?? 0;
  const due = financial?.payablesDue;
  const moneyReady = Boolean(financial) && !financialFailed;
  const marginLine =
    margin?.pct != null
      ? `Gross profit ${whole(margin.grossProfit)} · ${margin.pct.toFixed(1)}% margin`
      : loading
        ? "Loading margin…"
        : margin
          ? "No sales yet today"
          : "No margin figures yet";
  const payDescription = payShares.map((p) => `${p.label} ${p.pct.toFixed(0)} percent`).join(", ");
  const unavailable = loading && !financialFailed ? "Loading…" : "Unavailable";

  return (
    <section className={`${css.panel} ${money.card}`} aria-labelledby={titleId}>
      <header className={css.header}>
        <div>
          <h2 id={titleId}>
            <WidgetTitleIcon title="Money today" spaced />
            Money today
          </h2>
          <p>
            {scopeLabel}
            {asOf ? ` · ${asOf}` : ""}
          </p>
        </div>
        <DashboardWidgetLink href={reportsHref}>Financial reports</DashboardWidgetLink>
      </header>
      <div className={money.tiles}>
        <div className={money.tile}>
          <span className={money.label}>Money in today</span>
          {sales ? (
            <>
              <span className={money.headline}>
                <strong className={money.value}>{formatMoney(sales.today)}</strong>
                <span className={`${money.change} ${money.narrowOnly}`}>
                  <DayChange today={sales.today} yesterday={sales.yesterday} label="" />
                </span>
              </span>
              {/* On a wide card the change sits on the yesterday line, so a long total and its
                  change never wrap onto two lines (Dec 20 check on the live site). */}
              <span className={`${money.compare} ${money.wideOnly}`}>
                <span className={money.change}>
                  <DayChange today={sales.today} yesterday={sales.yesterday} label="" />
                </span>
                <span className={money.line}>{whole(sales.yesterday)} by now yesterday</span>
              </span>
              <span
                className={money.track}
                role="img"
                aria-label={`Today is ${Math.round(pct(sales.today, sales.yesterday))} percent of yesterday at the same time`}
              >
                <i
                  className={money.inBar}
                  style={{ width: `${Math.min(100, pct(sales.today, Math.max(sales.today, sales.yesterday)))}%` }}
                />
              </span>
            </>
          ) : (
            <span className={money.line}>{loading ? "Loading sales…" : "Sales unavailable"}</span>
          )}
          <span className={money.line}>{marginLine}</span>
        </div>

        <div className={money.tile}>
          <span className={money.label}>Customers owe you</span>
          {moneyReady ? (
            <>
              <Link className={money.valueLink} href="/customers?status=owes">
                <strong className={money.value}>{formatMoney(owedByCustomers)}</strong>
              </Link>
              <span className={`${money.line} ${money.wideOnly}`}>
                {plural(financial!.receivablesCustomerCount, "customer", "customers")} on credit
              </span>
              {age && owedByCustomers > 0 ? (
                <>
                  <span
                    className={money.split}
                    role="img"
                    aria-label={`Under 30 days ${whole(age.under30)}, 30 to 60 days ${whole(age.from30To60)}, over 60 days ${whole(age.over60)}`}
                  >
                    {age.under30 > 0 && <i className={money.fresh} style={{ flexGrow: age.under30 }} />}
                    {age.from30To60 > 0 && <i className={money.ageing} style={{ flexGrow: age.from30To60 }} />}
                    {age.over60 > 0 && <i className={money.old} style={{ flexGrow: age.over60 }} />}
                  </span>
                  <span className={age.over60 > 0 ? money.alert : money.line}>
                    {age.over60 > 0
                      ? `${whole(age.over60)} over 60 days`
                      : age.from30To60 > 0
                        ? `${whole(age.from30To60)} over 30 days`
                        : "All under 30 days"}
                  </span>
                </>
              ) : null}
            </>
          ) : (
            <span className={money.line}>{unavailable}</span>
          )}
        </div>

        <div className={money.tile}>
          <span className={money.label}>You owe suppliers</span>
          {moneyReady ? (
            <>
              {canViewInvoices ? (
                <Link
                  className={money.valueLink}
                  href="/purchasing/invoices?status=outstanding"
                  aria-label={`Review supplier payments, ${formatMoney(owedToSuppliers)} owed`}
                >
                  <strong className={money.value}>{formatMoney(owedToSuppliers)}</strong>
                </Link>
              ) : (
                <strong className={money.value}>{formatMoney(owedToSuppliers)}</strong>
              )}
              <span className={`${money.line} ${money.wideOnly}`}>
                {plural(financial!.payablesSupplierCount, "supplier", "suppliers")}
                {financial!.payablesInvoiceCount != null
                  ? ` · ${plural(financial!.payablesInvoiceCount, "invoice", "invoices")}`
                  : ""}
              </span>
              {due && owedToSuppliers > 0 ? (
                <>
                  <span
                    className={money.split}
                    role="img"
                    aria-label={`Overdue ${whole(due.overdue)}, due in the next 7 days ${whole(due.nextSevenDays)}, later ${whole(due.later)}`}
                  >
                    {due.overdue > 0 && <i className={money.old} style={{ flexGrow: due.overdue }} />}
                    {due.nextSevenDays > 0 && <i className={money.ageing} style={{ flexGrow: due.nextSevenDays }} />}
                    {due.later > 0 && <i className={money.later} style={{ flexGrow: due.later }} />}
                  </span>
                  <span className={due.overdue > 0 ? money.alert : money.line}>
                    {due.overdue > 0
                      ? `${whole(due.overdue)} overdue`
                      : due.nextSevenDays > 0
                        ? `${whole(due.nextSevenDays)} due in 7 days`
                        : "Nothing due this week"}
                  </span>
                </>
              ) : null}
            </>
          ) : (
            <span className={money.line}>{unavailable}</span>
          )}
        </div>
      </div>
      <dl className={money.pay}>
        <dt>
          How customers paid <span>{payPeriod}</span>
        </dt>
        {payShares.length > 0 ? (
          <dd>
            <span className={money.payBar} role="img" aria-label={payDescription}>
              {payShares.map((p) => (
                <i key={p.label} style={{ flexGrow: p.pct, background: soft(p.color) }} />
              ))}
            </span>
            <span className={money.payLegend}>
              {payShares.map((p) => (
                <span key={p.label} title={`${p.label} · ${formatMoney(p.value)}`}>
                  <i style={{ background: soft(p.color) }} aria-hidden />
                  {p.label} {p.pct.toFixed(0)}%
                </span>
              ))}
            </span>
          </dd>
        ) : (
          <dd className={money.line}>
            {loading ? "Loading payments…" : `No payments recorded ${payPeriod.toLowerCase()}.`}
          </dd>
        )}
      </dl>
      <InsightStrip widget="moneyToday" />
    </section>
  );
}
