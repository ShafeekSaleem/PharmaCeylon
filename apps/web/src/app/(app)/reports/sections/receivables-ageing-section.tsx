"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  DISPLAY_LOCALE,
  RECEIVABLE_AGE_BUCKETS,
  type ReceivablesAgeingCustomer,
  type ReceivablesAgeingReport,
} from "@pharmaceylon/shared";
import { IconClock, IconUsers } from "@/components/icons";
import { DataTable, type Column } from "@/components/ui";
import { StatCard, StatGrid } from "@/components/ui/stat-card";
import { formatMoney } from "@/lib/money";
import { BarRows, type BarRow } from "../components/bar-rows";
import { fetchReceivablesAgeing } from "../lib/fetchers";
import type { ExportPayload, OnExportData } from "../lib/types";
import css from "../reports.module.css";

type Props = { onExportData: OnExportData };

const count = (n: number) => n.toLocaleString(DISPLAY_LOCALE);
const sum = (...values: string[]) => values.reduce((total, v) => total + Number(v), 0).toFixed(2);
const shortLabel: Record<string, string> = { d0_30: "0–30 days", d31_60: "31–60 days", d61_90: "61–90 days", d90_plus: "90+ days" };

/**
 * Reports › Customers › Owed on credit: what customers owe on credit, split by how long it has gone
 * unpaid, with the customers who owe most first. The whole pharmacy and as of now: credit belongs to
 * the customer, not a branch, so the branch filter and the period don't apply.
 */
export function ReceivablesAgeingSection({ onExportData }: Props) {
  const [data, setData] = useState<ReceivablesAgeingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchReceivablesAgeing()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "The report on money owed didn't load.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!data) {
      onExportData(null);
      return;
    }
    const payload: ExportPayload = {
      filename: `owed-on-credit-${data.asOf.slice(0, 10)}.csv`,
      headers: ["Customer", "Phone", ...RECEIVABLE_AGE_BUCKETS.map((b) => b.label), "Total owed", "Credit limit", "Oldest unpaid sale"],
      rows: data.customers.map((c) => [
        c.fullName,
        c.phone ?? "",
        ...RECEIVABLE_AGE_BUCKETS.map((b) => c.ages[b.key]),
        c.owes,
        c.creditLimit ?? "",
        c.oldestSoldAt.slice(0, 10),
      ]),
    };
    onExportData(payload);
    return () => onExportData(null);
  }, [data, onExportData]);

  const bandRows: BarRow[] = useMemo(
    () =>
      RECEIVABLE_AGE_BUCKETS.map((b) => ({
        key: b.key,
        label: b.label,
        value: Number(data?.ages[b.key] ?? 0),
        valueLabel: formatMoney(data?.ages[b.key] ?? "0"),
      })),
    [data],
  );

  if (error) return <div className={css.errorState}>{error}</div>;

  const dash = loading || !data;
  const overSixty = data ? sum(data.ages.d61_90, data.ages.d90_plus) : "0";
  const overLimit = data ? data.customers.filter((c) => c.creditLimit && Number(c.owes) > Number(c.creditLimit)).length : 0;

  const columns: Column<ReceivablesAgeingCustomer>[] = [
    {
      key: "fullName",
      header: "Customer",
      render: (c) => (
        <span>
          <Link href={`/customers/${c.customerId}`}>{c.fullName}</Link>
          {c.phone ? <span className="pc-muted"> · {c.phone}</span> : null}
        </span>
      ),
    },
    ...RECEIVABLE_AGE_BUCKETS.map(
      (b): Column<ReceivablesAgeingCustomer> => ({
        key: b.key,
        header: shortLabel[b.key],
        width: "8rem",
        align: "right",
        render: (c) => (Number(c.ages[b.key]) > 0 ? formatMoney(c.ages[b.key]) : "—"),
      }),
    ),
    { key: "owes", header: "Total", width: "8.5rem", align: "right", render: (c) => <b>{formatMoney(c.owes)}</b> },
    {
      key: "creditLimit",
      header: "Limit",
      width: "8rem",
      align: "right",
      render: (c) => (c.creditLimit ? formatMoney(c.creditLimit) : "None"),
    },
  ];

  return (
    <div>
      <StatGrid columns={4} dense className={css.heroGrid}>
        <StatCard size="sm" showMenu={false}
          title="Owed on Credit"
          value={dash ? "…" : formatMoney(data.total)}
          subtitle="Credit sales less payments"
          icon={<IconUsers size={16} />}
          iconTone="primary"
        />
        <StatCard size="sm" showMenu={false}
          title="Customers Who Owe"
          value={dash ? "…" : count(data.customerCount)}
          subtitle={dash ? "With unpaid credit" : overLimit ? `${count(overLimit)} over their limit` : "None over their limit"}
          icon={<IconUsers size={16} />}
          iconTone="primary"
        />
        <StatCard size="sm" showMenu={false}
          title="Over 60 Days"
          value={dash ? "…" : formatMoney(overSixty)}
          subtitle="Unpaid for more than two months"
          icon={<IconClock size={16} />}
          iconTone="warning"
        />
        <StatCard size="sm" showMenu={false}
          title="Over 90 Days"
          value={dash ? "…" : formatMoney(data.ages.d90_plus)}
          subtitle="The hardest to collect"
          icon={<IconClock size={16} />}
          iconTone="danger"
        />
      </StatGrid>

      <div className={`${css.grid2} ${css.firstRow}`}>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>By Age</h3>
              <p>How long it has gone unpaid, counted from the day of each sale.</p>
            </div>
          </div>
          <BarRows rows={bandRows} compact />
        </div>
        <div className={css.card}>
          <div className={css.cardhead}>
            <div>
              <h3>How This Is Worked Out</h3>
              <p>Credit put on sales, less refunds back to credit and payments that still stand.</p>
            </div>
          </div>
          <p className="pc-muted">
            A part-paid sale&apos;s remainder stays in the band of the sale date. Payments go to a customer&apos;s oldest
            sales first unless staff chose the sales. Take a payment from the customer&apos;s Account tab.
          </p>
        </div>
      </div>

      <div className={`${css.card} ${css.firstRow}`}>
        <div className={css.cardhead}>
          <div>
            <h3>Customers</h3>
            <p>Most owed first.</p>
          </div>
        </div>
        {data && data.customers.length === 0 ? (
          <p className="pc-muted">No customer owes anything on credit.</p>
        ) : (
          <DataTable columns={columns} data={data?.customers ?? []} rowKey={(c) => c.customerId} fixedLayout />
        )}
      </div>
    </div>
  );
}
