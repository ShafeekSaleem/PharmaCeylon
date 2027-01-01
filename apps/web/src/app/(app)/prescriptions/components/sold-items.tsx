import Link from "next/link";
import { IconShoppingBag } from "@/components/icons";
import { formatMoney } from "@/lib/money";
import { saleHref } from "@/lib/sale-href";
import customersCss from "../../customers/customers.module.css";
import { formatDateTime, formatExpiry } from "../../sales/utils";
import { dispenserLabel, refundNote } from "../prescription-people";
import type { PrescriptionSale } from "../types";
import css from "../prescriptions.module.css";

function RxTag() {
  return <span className={css.rxTag}>Rx</span>;
}

/**
 * The sales made against a prescription, with their lines. What the doctor prescribed isn't
 * recorded, so this says what was sold: a bill can hold other things too, and only the lines
 * tagged Rx needed the prescription.
 */
export function SoldOnPrescription({
  sales,
  count,
  canOpenSale,
}: {
  sales: readonly PrescriptionSale[];
  count: number;
  /** Without `sales.view` a receipt is named, not linked. */
  canOpenSale: boolean;
}) {
  const mixed = sales.some((sale) => sale.items.some((item) => !item.needsPrescription));
  return (
    <section className={customersCss.box} aria-label="Sold on this prescription">
      <div className={customersCss.sectionHead}>
        <h3 className={customersCss.sectionTitle}>Sold on this prescription</h3>
        {count > 0 ? (
          <span className={customersCss.sheetMeta}>
            {count > sales.length ? `Latest ${sales.length} of ${count} sales` : `${count} sale${count === 1 ? "" : "s"}`}
          </span>
        ) : null}
      </div>
      {sales.length === 0 ? (
        <div className={css.notYet}>
          <IconShoppingBag size={22} aria-hidden />
          <b>Not dispensed yet</b>
          <span>When a counter sells against this prescription, the sale and its items show here.</span>
        </div>
      ) : null}
      {sales.map((sale) => (
        <div key={sale.saleId} className={css.sale}>
          <div className={customersCss.boxRow}>
            <span className={customersCss.cellStack}>
              {canOpenSale ? (
                <Link href={saleHref(sale.saleId)} className={customersCss.recordLink}>
                  {sale.invoiceNo}
                </Link>
              ) : (
                <span className={customersCss.cellMain}>{sale.invoiceNo}</span>
              )}
              <span className={customersCss.cellSub}>
                {formatDateTime(sale.dispensedAt)}
                {refundNote(sale.status)} · {dispenserLabel(sale.dispensedBy)}
              </span>
            </span>
            {sale.grandTotal === null ? null : (
              <span className={`${customersCss.amount} ${customersCss.owed}`}>{formatMoney(sale.grandTotal)}</span>
            )}
          </div>
          <div className={css.itemsScroll}>
            <table className={css.items} aria-label={`Items on ${sale.invoiceNo}`}>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Batch</th>
                  <th scope="col">Expires</th>
                  <th scope="col">Qty</th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <span className={css.itemName}>
                        <span>{item.name}</span>
                        {item.needsPrescription ? <RxTag /> : null}
                      </span>
                    </th>
                    <td>{item.batchNo}</td>
                    <td>{formatExpiry(item.expiryDate)}</td>
                    <td>{item.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {mixed ? (
        <p className={css.rxNote}>
          <RxTag /> needs a prescription. The other items were sold on the same bill.
        </p>
      ) : null}
    </section>
  );
}
