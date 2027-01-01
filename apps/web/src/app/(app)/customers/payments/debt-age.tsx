import { RECEIVABLE_AGE_BUCKETS, type ReceivableAgeBucket } from "@pharmaceylon/shared";
import type { CustomerProfile } from "../types";
import { formatMoney } from "../utils";
import css from "./payments.module.css";

type UnpaidByAge = NonNullable<NonNullable<CustomerProfile["account"]>["unpaidByAge"]>;

const TONE: Record<ReceivableAgeBucket, string> = {
  d0_30: css.ageNew,
  d31_60: css.ageMid,
  d61_90: css.ageLate,
  d90_plus: css.ageOld,
};

/** What they owe split by how long ago it was bought, in the bands of the aged receivables report. */
export function DebtAge({ ages }: { ages: UnpaidByAge }) {
  const bands = RECEIVABLE_AGE_BUCKETS.map((band) => ({ ...band, ...ages[band.key] }));
  return (
    <div className={css.ages}>
      <div className={css.ageTrack} aria-hidden>
        {bands.map((band) =>
          Number(band.amount) > 0 ? (
            <span key={band.key} className={TONE[band.key]} style={{ flexGrow: Number(band.amount) }} />
          ) : null,
        )}
      </div>
      <dl className={css.ageList} aria-label="Owed by age">
        {bands.map((band) => (
          <div key={band.key}>
            <dt>
              <span className={`${css.ageKey} ${TONE[band.key]}`} aria-hidden />
              {band.label}
            </dt>
            <dd>
              {formatMoney(band.amount)}
              <span className={css.ageSales}>
                {band.sales === 0 ? "No sales" : `${band.sales} ${band.sales === 1 ? "sale" : "sales"}`}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
