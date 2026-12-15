"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  DISPLAY_LOCALE,
  type ManagementInsights,
  type ManagementResult,
  type ManagementWidget,
  type TransferOpportunity,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import {
  IconBanknote,
  IconTruck,
  IconBarChart,
  IconReceipt,
} from "@/components/icons";
import { RequestTransferModal } from "../../inventory/components/request-transfer-modal";
import { catalog } from "../lib/overview-layout";
import { paymentMixColor } from "../lib/payment-mix-colors";
import css from "./management.module.css";
import styles from "./insight.module.css";

type Result = ManagementResult<ManagementWidget>;
const money = (n: number) =>
  "LKR " + n.toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 2 });
const icons = {
  profit: IconBarChart,
  payments: IconBanknote,
  supplierDue: IconReceipt,
  redistribution: IconTruck,
};
function read<K extends ManagementWidget>(
  widget: K,
  branchId: string,
  current: boolean,
  signal?: AbortSignal,
) {
  return apiJson<ManagementResult<K>>(
    "/dashboard/insights/" +
      widget +
      "?scope=" +
      (current ? "branch" : "branches"),
    { signal, cache: "no-store", headers: { "x-branch-id": branchId } },
  );
}
function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.line}>
      {label}
      <b>{value}</b>
    </div>
  );
}
function Evidence({
  data,
  review,
}: {
  data: ManagementInsights[ManagementWidget];
  review: (item: TransferOpportunity) => void;
}) {
  if ("grossProfit" in data)
    return (
      <>
        <aside>
          Gross profit<strong>{money(data.grossProfit)}</strong>
        </aside>
        <Line
          label="Gross margin"
          value={data.margin == null ? "—" : data.margin.toFixed(1) + "%"}
        />
        <Line label="Net revenue" value={money(data.revenue)} />
        <Line label="Cost of goods sold" value={money(data.cost)} />
      </>
    );
  if ("outstanding" in data)
    return (
      <>
        <aside>
          {data.suppliers} suppliers outstanding
          <strong>{money(data.outstanding)}</strong>
        </aside>
        <Line label="Overdue" value={money(data.overdue)} />
        <Line label="Due in 7 days" value={money(data.nextSevenDays)} />
        <Line label="Due later" value={money(data.later)} />
      </>
    );
  if ("methods" in data) {
    const total = data.methods.reduce((n, m) => n + m.amount, 0);
    return (
      <>
        <aside>
          Recorded tender<strong>{money(total)}</strong>
        </aside>
        {total > 0 && (
          <div className={styles.mix} aria-hidden>
            {data.methods.map((m) => (
              <span
                key={m.method}
                style={{
                  flex: m.amount,
                  background: paymentMixColor(m.method),
                }}
              />
            ))}
          </div>
        )}
        {data.methods.map((m) => (
          <Line
            key={m.method}
            label={
              m.method.replaceAll("_", " ") +
              " · " +
              (total > 0 ? ((100 * m.amount) / total).toFixed(1) + "%" : "—")
            }
            value={money(m.amount)}
          />
        ))}
        <p>
          Before refund adjustments · {data.pending} offline sales pending
          reconciliation
        </p>
      </>
    );
  }
  return (
    <>
      {data.excluded > 0 && (
        <p role="status">
          {data.excluded} branches excluded due to missing or unsettled sync
          data.
        </p>
      )}
      {!data.suggestions.length && (
        <p>No eligible surplus found for these branches.</p>
      )}
      {data.suggestions.map((item) => (
        <button className={css.row} key={item.id} onClick={() => review(item)}>
          <span>
            {item.name}
            <small>
              {item.receiver.name} needs {item.shortage} · {item.donor.name} has{" "}
              {item.surplus} spare
            </small>
          </span>
          <b>Review {item.quantity} units ›</b>
        </button>
      ))}
    </>
  );
}
export function InsightWidget({
  ownerReport,
  widget,
  current,
  branchId,
  refresh,
  onRequested,
}: {
  ownerReport: boolean;
  widget: ManagementWidget;
  current: boolean;
  branchId: string;
  refresh: number;
  onRequested: () => void;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [review, setReview] = useState<TransferOpportunity | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setResult(null);
    setReview(null);
    read(widget, branchId, current, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [widget, branchId, current, refresh, retry]);
  const Icon = icons[widget];
  const link =
    widget === "supplierDue"
      ? "/suppliers"
      : widget === "profit"
        ? current
          ? "/reports?category=profitability&report=gross-profit&scope=branch&days=30"
          : ownerReport
            ? "/reports?category=profitability&report=branch-profitability&days=30"
            : null
        : widget === "payments" && current
          ? "/reports?category=sales&report=payment-methods&scope=branch&days=1"
          : null;
  async function revalidate(quantity: number) {
    const latest = await read("redistribution", branchId, current);
    const item = latest.data.suggestions.find((i) => i.id === review?.id);
    if (!item || quantity > item.quantity || quantity % item.pack !== 0)
      throw new Error(
        "Availability has changed. Close this request and refresh the dashboard.",
      );
  }
  return (
    <section className={styles.card} data-widget={widget}>
      <header>
        <i>
          <Icon />
        </i>
        <h2>{catalog[widget][0]}</h2>
        {link && (
          <Link href={link}>
            {widget === "supplierDue" ? "Suppliers" : "Report"}
          </Link>
        )}
      </header>
      {error ? (
        <p role="alert">
          This view is unavailable.{" "}
          <button onClick={() => setRetry((x) => x + 1)}>Retry</button>
        </p>
      ) : !result ? (
        <p>Loading…</p>
      ) : (
        <>
          <p>
            {widget === "supplierDue"
              ? "Company-wide"
              : widget === "profit"
                ? "Last 30 days"
                : widget === "payments"
                  ? "Today"
                  : "Stock review"}{" "}
            ·{" "}
            {current && widget !== "supplierDue"
              ? "Current branch"
              : result.branches + " branches"}{" "}
            ·{" "}
            {new Date(result.asOf).toLocaleTimeString(DISPLAY_LOCALE, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
          {notice && <p role="status">{notice}</p>}
          <Evidence data={result.data} review={setReview} />
        </>
      )}
      {review && (
        <RequestTransferModal
          row={{
            productId: review.productId,
            product: {
              name: review.name,
              reorderLevel: review.shortage + review.available,
            },
            reorderGap: review.quantity,
            otherBranches: [
              {
                branchId: review.donor.id,
                name: review.donor.name,
                available: review.surplus,
              },
            ],
          }}
          review={{
            receiver: review.receiver.name,
            branchId: review.receiver.id,
            limit: review.quantity,
            pack: review.pack,
            protectedUnits: review.protectedUnits,
            shortage: review.shortage,
            revalidate,
          }}
          onClose={() => setReview(null)}
          onRequested={(made) => {
            setReview(null);
            setNotice(
              "Requested " + made.qty + " units from " + made.fromBranch.name,
            );
            onRequested();
          }}
        />
      )}
    </section>
  );
}
