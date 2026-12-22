"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import { IconChevronLeft } from "@/components/icons";
import { usePageChrome } from "@/lib/page-chrome-context";
import { SaleReceiptCopy } from "../components/sale-receipt-copy";
import { SaleDetails } from "../components/sale-details";
import { useSaleDetail } from "../hooks/use-sale-detail";
import css from "../sales.module.css";

/**
 * One sale, read-only: what was sold from which batch, how it was paid and refunded, who sold
 * and dispensed it, and the customer and prescription it was rung up against.
 */
export default function SaleDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { data: sale, loading, error, reload } = useSaleDetail(params?.id);
  const { setLastSegmentLabel } = usePageChrome();
  const [receiptOpen, setReceiptOpen] = useState(false);

  useEffect(() => {
    if (searchParams?.get("receipt") === "1") setReceiptOpen(true);
  }, [searchParams]);

  useEffect(() => {
    if (sale?.invoiceNo) setLastSegmentLabel(sale.invoiceNo);
    return () => setLastSegmentLabel(null);
  }, [sale?.invoiceNo, setLastSegmentLabel]);

  // Only before this sale has loaded: a re-read after a refund action keeps the page (and its
  // tab) in place instead of flashing back to Items.
  if (loading && sale?.id !== params?.id) return <div className={css.notice}>Loading sale…</div>;
  if (error || !sale) {
    return (
      <div className={css.page}>
        <Alert variant="error">{error ?? "Sale not found"}</Alert>
        <Link href="/sales">Back to sales history</Link>
      </div>
    );
  }

  return (
    <div className={css.page}>
      <Link href="/sales" className={css.backLink}>
        <IconChevronLeft size={16} aria-hidden /> Sales history
      </Link>
      <div className={css.salePage}>
        <SaleDetails sale={sale} mode="page" onReceiptCopy={() => setReceiptOpen(true)} onChanged={reload} />
      </div>

      <SaleReceiptCopy sale={sale} open={receiptOpen} onClose={() => setReceiptOpen(false)} />
    </div>
  );
}
