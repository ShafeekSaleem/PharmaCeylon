"use client";

import css from "../sales.module.css";

type Props = {
  sale: { id: string; invoiceNo: string | null };
  /** Stands in for a sale without a receipt number. */
  fallback?: string;
  /** Opens the sale over the list. Absent for someone who may not see sales: then it's only text. */
  onOpen?: (saleId: string) => void;
  disabled?: boolean;
};

/** A receipt number that opens its sale over the list, from a record in Needs a look. */
export function SaleRef({ sale, fallback = "Open sale", onOpen, disabled }: Props) {
  const label = sale.invoiceNo ?? fallback;
  if (!onOpen) return <span className={css.receiptNo}>{label}</span>;
  return (
    <button
      type="button"
      className={css.receiptLink}
      title="View sale"
      disabled={disabled}
      onClick={(event) => {
        // The row under it opens the record, not the sale.
        event.stopPropagation();
        onOpen(sale.id);
      }}
    >
      {label}
    </button>
  );
}
