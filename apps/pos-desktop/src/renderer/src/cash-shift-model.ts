import type { LocalShift } from "../../shared/ipc-contract";
import { shortName, time } from "./format";

/**
 * One line of "Why the drawer should hold Rs …" on Cash & shift (UI1 #205): the opening count,
 * then every cash movement since, so the lines add up to the expected cash shown under them.
 * `kind` says how the amount reads: the starting figure, cash in, cash out, or nothing yet.
 */
export type ExpectedLine = Readonly<{
  key: string;
  label: string;
  detail: string;
  amountMinor: number;
  kind: "start" | "in" | "out" | "none";
}>;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * "08:10 to 14:30", or one time when there is one sale or the first and last are the same minute.
 * Null when the server sent no times.
 */
export function saleTimes(first: string | null, last: string | null, count: number): string | null {
  if (!first || !last) return null;
  const from = time(new Date(first));
  const to = time(new Date(last));
  return count === 1 || from === to ? to : `${from} to ${to}`;
}

/** The lines of the sum, in the order the cash moved: opening, sales, cash in, refunds, pay-outs. */
export function expectedCashLines(shift: LocalShift): ExpectedLine[] {
  const lines: ExpectedLine[] = [
    {
      key: "opening",
      label: "Opening count",
      detail: `Counted by ${shortName(shift.staffName).split(" ")[0]}, ${time(new Date(shift.openedAt))}`,
      amountMinor: shift.openingCashMinor,
      kind: "start",
    },
  ];
  const summary = shift.summary;
  if (!summary) {
    const rest = shift.expectedCashMinor - shift.openingCashMinor;
    lines.push({
      key: "since",
      label: "Sales, refunds and pay-outs",
      detail: "The breakdown comes from the server once it answers",
      amountMinor: rest,
      kind: rest > 0 ? "in" : rest < 0 ? "out" : "none",
    });
    return lines;
  }

  const cashSales = summary.takingsByMethod.find((m) => m.method === "cash")?.saleCount ?? 0;
  const net = summary.cashTakenMinor - summary.changeGivenMinor;
  const when = saleTimes(summary.firstSaleAt, summary.lastSaleAt, cashSales);
  lines.push({
    key: "sales",
    label: "Cash sales",
    detail: cashSales ? `${plural(cashSales, "sale")}, change given${when ? ` · ${when}` : ""}` : "None yet",
    amountMinor: net,
    kind: net ? "in" : "none",
  });

  for (const m of summary.cashMovements.filter((x) => x.direction === "in")) {
    lines.push({
      key: m.id,
      label: m.reason,
      detail: `${time(new Date(m.at))}${m.recordedBy ? ` · ${shortName(m.recordedBy.fullName)}` : ""}`,
      amountMinor: m.amountMinor,
      kind: "in",
    });
  }

  let outs = 0;
  for (const r of summary.refunds) {
    const cash = r.paidBack.filter((p) => p.method === "cash").reduce((n, p) => n + p.amountMinor, 0);
    if (!cash) continue;
    outs += 1;
    const back = r.items.length
      ? r.items.every((item) => item.disposition === "quarantine")
        ? " · held for inspection"
        : " · back on the shelf"
      : "";
    lines.push({
      key: r.goodsReturnId,
      label: `Cash refund · ${r.returnNumber}`,
      detail: `${time(new Date(r.at))}${r.processedBy ? ` · ${shortName(r.processedBy.fullName)}` : ""}${back}`,
      amountMinor: -cash,
      kind: "out",
    });
  }
  for (const m of summary.cashMovements.filter((x) => x.direction === "out")) {
    outs += 1;
    lines.push({
      key: m.id,
      label: m.reason,
      detail: `${time(new Date(m.at))}${m.recordedBy ? ` · ${shortName(m.recordedBy.fullName)}` : ""}`,
      amountMinor: -m.amountMinor,
      kind: "out",
    });
  }
  if (!outs) {
    lines.push({
      key: "outs",
      label: "Refunds and pay-outs",
      detail: "None this shift",
      amountMinor: 0,
      kind: "none",
    });
  }

  // The counter's own figure includes sales and refunds saved here that the server's summary
  // doesn't have yet. Name the gap, so the lines still add up to what the count is checked against.
  const listed = lines.reduce((n, line) => n + line.amountMinor, 0);
  const gap = shift.expectedCashMinor - listed;
  if (gap) {
    lines.push({
      key: "unsynced",
      label: "Saved on this counter, not yet on the server",
      detail: "Sales and refunds since the server last answered",
      amountMinor: gap,
      kind: gap > 0 ? "in" : "out",
    });
  }
  return lines;
}

/** A close needs a note when the count is off; a count that matches doesn't. */
export const closeNeedsNote = (varianceMinor: number | null) => varianceMinor !== null && varianceMinor !== 0;
