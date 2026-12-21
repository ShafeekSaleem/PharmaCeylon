"use client";

import { useEffect, useState } from "react";
import { IconDownload, IconPackage } from "@/components/icons";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { fetchBatchTrace } from "../services/sales-api";
import type { BatchTrace } from "../types";
import { formatDate } from "../utils";
import css from "../sales.module.css";

/** Search text that could be a batch number: one word of at least three characters. */
export function looksLikeBatch(text: string): boolean {
  const value = text.trim();
  return value.length >= 3 && value.length <= 100 && !/\s/.test(value);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString(DISPLAY_LOCALE)} ${n === 1 ? one : many}`;
}

/** "Aug 2027" from a `YYYY-MM-DD` expiry. */
function expiryWords(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date.toLocaleDateString(DISPLAY_LOCALE, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "Sold in 4 sales at 2 branches since 2 Nov 2026 · 10 units · 1 named customer, 2 walk-in". */
export function batchTraceSummary(trace: BatchTrace): string {
  if (trace.sales === 0) return "Not sold yet at the branches you can see.";
  const where = `Sold in ${plural(trace.sales, "sale")} at ${plural(trace.branches, "branch", "branches")}`;
  const since = trace.firstSoldAt
    ? ` since ${formatDate(trace.firstSoldAt)}`
    : "";
  const buyers = [
    trace.namedCustomers
      ? plural(trace.namedCustomers, "named customer")
      : null,
    trace.walkIn
      ? `${trace.walkIn.toLocaleString(DISPLAY_LOCALE)} walk-in`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
  return [`${where}${since}`, plural(trace.units, "unit"), buyers]
    .filter(Boolean)
    .join(" · ");
}

/** The batch traces for the search text, or none while it isn't one word. */
export function useBatchTrace(query: string) {
  const [batches, setBatches] = useState<BatchTrace[]>([]);
  useEffect(() => {
    const text = query.trim();
    if (!looksLikeBatch(text)) {
      setBatches([]);
      return;
    }
    let cancelled = false;
    fetchBatchTrace(text)
      .then((res) => {
        if (!cancelled) setBatches(res.batches);
      })
      .catch(() => {
        // The list below still answers the search; the strip is a summary on top of it.
        if (!cancelled) setBatches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);
  return batches;
}

type Props = {
  trace: BatchTrace;
  /** The list already shows every sale of the batch, so "Show every sale" would do nothing. */
  showingAll: boolean;
  onShowAll: () => void;
  onExport: (() => void) | null;
  exporting: boolean;
};

/**
 * SH1 #530 PR 9 (board ShWebTrace): typing a batch number into the search shows where the
 * batch went, across every branch the person can view: the first questions of a recall.
 */
export function BatchTraceStrip({
  trace,
  showingAll,
  onShowAll,
  onExport,
  exporting,
}: Props) {
  return (
    <section className={css.traceStrip} aria-label={`Batch ${trace.batchNo}`}>
      <IconPackage size={18} className={css.traceIcon} aria-hidden />
      <div className={css.traceText}>
        <span className={css.traceTitle}>
          Batch {trace.batchNo} · {trace.product.name} · expires{" "}
          {expiryWords(trace.expiryDate)}
          {trace.quarantined ? (
            <span className={css.traceHeld}>Held</span>
          ) : null}
        </span>
        <span className={css.panelNote}>{batchTraceSummary(trace)}</span>
      </div>
      <div className={css.traceActions}>
        {trace.sales > 0 && !showingAll ? (
          <button
            type="button"
            className={css.secondaryButton}
            onClick={onShowAll}
          >
            Show every sale
          </button>
        ) : null}
        {onExport && trace.sales > 0 ? (
          <button
            type="button"
            className={css.secondaryButton}
            onClick={onExport}
            disabled={exporting}
          >
            <IconDownload size={15} aria-hidden />
            {exporting ? "Exporting…" : "Export list"}
          </button>
        ) : null}
      </div>
    </section>
  );
}
