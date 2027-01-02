"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DISPLAY_LOCALE, formatDisplayDateTime } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconBarcodeScan, IconPlus } from "@/components/icons";
import { RowMenu } from "@/components/ui";
import { productsApi } from "../../api/products-api";
import { ProductPickDialog } from "../../components/product-pick-dialog";
import record from "../../components/product-record.module.css";
import type { Product, UnknownBarcode } from "../../types";

const FIRST_LOOK = 5;

/**
 * Codes counters scanned that no product has, most scanned first. Adding the product or putting
 * the code on one takes the row away by itself; nothing shows when there is nothing to do.
 */
export function UnknownBarcodesCard({ canWrite }: { canWrite: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<UnknownBarcode[]>([]);
  const [all, setAll] = useState(false);
  const [placing, setPlacing] = useState<UnknownBarcode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    productsApi
      .unknownBarcodes()
      .then((data) => setRows(data.items))
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load the codes counters scanned"));
  }, []);
  useEffect(() => load(), [load]);

  async function run(task: () => Promise<string>) {
    setError(null);
    setNotice(null);
    try {
      setNotice(await task());
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that");
    }
  }

  function place(row: UnknownBarcode, product: Product) {
    setPlacing(null);
    void run(async () => {
      await productsApi.addBarcode(product.id, { code: row.code, quantity: 1 });
      return `${row.code} now scans as ${product.name}. Counters get it at their next sync.`;
    });
  }

  if (rows.length === 0 && !notice && !error) return null;
  const shown = all ? rows : rows.slice(0, FIRST_LOOK);
  return (
    <section className={record.card} aria-label="Scanned at a counter, but not on any product">
      <div className={record.cardHead}>
        <span className={record.cardHeadIcon}>
          <IconBarcodeScan size={18} aria-hidden />
        </span>
        <div className={record.cardHeadText}>
          <h2 className={record.cardTitle}>Scanned at a counter, but not on any product</h2>
          <p className={record.cardSub}>Add the product, or put the code on one you already sell.</p>
        </div>
        {rows.length ? <span className={record.count}>{rows.length.toLocaleString(DISPLAY_LOCALE)}</span> : null}
      </div>
      {error || notice ? (
        <div className={record.cardBody}>
          <Alert variant={error ? "error" : "success"} onClose={() => (error ? setError(null) : setNotice(null))}>
            {error ?? notice}
          </Alert>
        </div>
      ) : null}
      {shown.map((row) => (
        <div key={row.id} className={record.row}>
          <div className={record.rowMain}>
            <span className={record.rowTitle}>{row.code}</span>
            <span className={record.rowSub}>
              {[
                row.scans === 1 ? "Scanned once" : `Scanned ${row.scans.toLocaleString(DISPLAY_LOCALE)} times`,
                row.branchName,
                formatDisplayDateTime(row.lastScannedAt),
                row.register ? `the register has it as ${row.register.name}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          {canWrite ? (
            <span className={record.rowActions}>
              <button
                type="button"
                className={record.smallButton}
                onClick={() => router.push(`/products?add=${encodeURIComponent(row.code)}`)}
              >
                <IconPlus size={14} aria-hidden />
                Add product
              </button>
              <RowMenu
                label={`barcode ${row.code}`}
                actions={[
                  { label: "Put it on a product", onClick: () => setPlacing(row) },
                  {
                    label: "Ignore it",
                    hint: "For a code you will never sell",
                    separated: true,
                    onClick: () =>
                      void run(async () => {
                        await productsApi.ignoreUnknownBarcode(row.id);
                        return `${row.code} won't be listed again.`;
                      }),
                  },
                ]}
              />
            </span>
          ) : null}
        </div>
      ))}
      {rows.length > FIRST_LOOK && !all ? (
        <div className={`${record.row} ${record.rowQuiet}`}>
          <button type="button" className={record.headButton} onClick={() => setAll(true)}>
            See the other {(rows.length - FIRST_LOOK).toLocaleString(DISPLAY_LOCALE)}
          </button>
        </div>
      ) : null}
      {placing ? (
        <ProductPickDialog
          title={`Put ${placing.code} on a product`}
          description="The counter will sell one of it for each scan."
          onPick={(product) => place(placing, product)}
          onClose={() => setPlacing(null)}
        />
      ) : null}
    </section>
  );
}
