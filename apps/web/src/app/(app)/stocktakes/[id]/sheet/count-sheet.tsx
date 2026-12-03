import { DISPLAY_LOCALE, formatDisplayDate } from "@pharmaceylon/shared";
import type { StocktakeListItem } from "../../types";
import css from "./sheet.module.css";

/**
 * D-W3 / W5 #67: the paper a counter carries along the shelves. One row per batch with a blank box
 * for the count and for who counted it. A blind count prints no expected quantities, and the server
 * already withholds them while the count is blind; costs never print.
 */
export function CountSheet({ stocktake }: { stocktake: StocktakeListItem }) {
  const showExpected = !stocktake.blindCount && stocktake.lines.some((line) => line.systemQty != null);
  const assigned = stocktake.assignments.map((a) => a.user.fullName).filter(Boolean).join(", ");
  return (
    <article className={css.sheet} aria-label={`Count sheet ${stocktake.stocktakeNumber}`}>
      <header className={css.header}>
        <div>
          <h1>{stocktake.title || "Stock count"}</h1>
          <p>
            {stocktake.stocktakeNumber}
            {stocktake.areaLabel ? ` · ${stocktake.areaLabel}` : ""}
            {stocktake.scheduledFor ? ` · planned ${formatDisplayDate(stocktake.scheduledFor)}` : ""}
          </p>
          {assigned ? <p>Counting: {assigned}</p> : null}
        </div>
        <p className={css.blind}>
          {stocktake.blindCount
            ? "Blind count: expected quantities are not printed."
            : "Count what is on the shelf, not what you expect to find."}
        </p>
      </header>
      <table className={css.table}>
        <thead>
          <tr>
            <th className={css.num}>#</th>
            <th>Product</th>
            <th>Batch</th>
            <th>Expiry</th>
            {showExpected ? <th className={css.num}>Expected</th> : null}
            <th className={css.box}>Counted</th>
            <th className={css.box}>Counted by</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {stocktake.lines.map((line, index) => (
            <tr key={line.id}>
              <td className={css.num}>{index + 1}</td>
              <td>
                {line.product.name}
                <span className={css.sku}>{line.product.sku}</span>
              </td>
              <td>{line.batch.batchNo}</td>
              <td>{line.batch.expiryDate.slice(0, 7)}</td>
              {showExpected ? (
                <td className={css.num}>{line.systemQty == null ? "—" : line.systemQty.toLocaleString(DISPLAY_LOCALE)}</td>
              ) : null}
              <td className={css.box} />
              <td className={css.box} />
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <footer className={css.footer}>
        <span>Counted by ____________________ Date ________</span>
        <span>Checked by ____________________ Date ________</span>
        <span>Enter the counts at the counter, on a phone or on the web: each entry is recorded as yours.</span>
      </footer>
    </article>
  );
}
