import { formatDisplayDate } from "@pharmaceylon/shared";
import customersCss from "../../customers/customers.module.css";
import {
  calendarDate,
  dayCount,
  daysAgo,
  daysBetweenDates,
  daysLate,
  daysSince,
  inDays,
  validityOf,
} from "../rx-row-display";
import type { PrescriptionRecord } from "../types";
import css from "../prescriptions.module.css";

type Mark = { key: string; label: string; date: string; detail: string; dot: string; day: number };

/**
 * How long the prescription runs, how much of that has passed, and when it was dispensed. Time
 * after the end is drawn in red, so a sale made in it stands out.
 */
export function ValidityCard({ rx, today = new Date() }: { rx: PrescriptionRecord; today?: Date }) {
  const { state, daysLeft } = validityOf(rx.validUntil, today);
  const expired = state === "expired";
  const ruled = rx.validUntilSource === "rule";
  const passed = Math.max(0, daysSince(rx.issuedOn, today));
  const length = rx.validUntil ? daysBetweenDates(rx.issuedOn, rx.validUntil) : null;
  const sales = rx.dispensings.map((sale) => ({
    id: sale.saleId,
    at: sale.dispensedAt,
    day: Math.max(0, daysSince(rx.issuedOn, new Date(sale.dispensedAt))),
  }));
  const latest = sales[0];

  const marks: Mark[] = [
    {
      key: "issued",
      label: "Issued",
      date: calendarDate(rx.issuedOn),
      detail: `By Dr ${rx.doctorName}`,
      dot: css.dotAccent!,
      day: 0,
    },
  ];
  if (latest) {
    const late = daysLate(rx, latest.at);
    marks.push({
      key: "dispensed",
      label: sales.length > 1 ? "Last dispensed" : "Dispensed",
      date: formatDisplayDate(latest.at),
      detail: late
        ? `${dayCount(late)} after it ended`
        : latest.day === 0
          ? "The same day"
          : `${dayCount(latest.day)} after issue`,
      dot: css.dotSale!,
      day: latest.day,
    });
  }
  if (rx.validUntil && length !== null && daysLeft !== null) {
    marks.push({
      key: "end",
      label: expired ? "Ended" : "Ends",
      date: calendarDate(rx.validUntil),
      detail: [expired ? daysAgo(-daysLeft) : sentence(inDays(daysLeft)), ruled ? "set by pharmacy rule" : null]
        .filter(Boolean)
        .join(" · "),
      dot: expired ? css.dotLate! : css.dotAhead!,
      day: length,
    });
  }
  marks.sort((a, b) => a.day - b.day);

  const note = rx.cancelled
    ? "Cancelled"
    : length === null || daysLeft === null
      ? "No end date"
      : expired
        ? `Was valid for ${dayCount(length)}`
        : daysLeft === 0
          ? "Last day"
          : `${dayCount(daysLeft)} left of ${length}`;
  const span = Math.max(1, length ?? 0, passed, ...sales.map((sale) => sale.day));
  const at = (day: number) => `${Math.min(100, (day / span) * 100)}%`;

  return (
    <section className={customersCss.box} aria-label="Validity">
      <div className={customersCss.sectionHead}>
        <h3 className={customersCss.sectionTitle}>Validity</h3>
        <span className={state === "soon" ? css.soonNote : customersCss.sheetMeta}>{note}</span>
      </div>
      <div className={css.validity}>
        {length === null ? null : (
          // The dates under it say the same in words.
          <div className={css.track} aria-hidden>
            <span className={css.trackUsed} style={{ width: at(Math.min(length, passed)) }} />
            {expired ? <span className={css.trackLate} style={{ left: at(length) }} /> : null}
            {sales.map((sale) => (
              <span
                key={sale.id}
                className={css.trackSale}
                style={{ left: `clamp(0.5rem, ${at(sale.day)}, calc(100% - 0.5rem))` }}
              />
            ))}
          </div>
        )}
        <dl className={css.marks}>
          {marks.map((mark) => (
            <div key={mark.key}>
              <dt>
                <span className={`${css.dot} ${mark.dot}`} aria-hidden />
                {mark.label}
              </dt>
              <dd>
                {mark.date}
                <span>{mark.detail}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
