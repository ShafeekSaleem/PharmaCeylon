import type { SaleDisplayStatus } from "./sale-display-status";

/** The most sales one export holds; a busier range is narrowed first. */
export const SALES_EXPORT_LIMIT = 5000;

const STATUS_WORDS: Record<SaleDisplayStatus, string> = {
  paid: "Paid",
  refund_waiting: "Refund waiting",
  payment_issue: "Card not paid",
  not_sent: "Not yet sent",
  part_refunded: "Part refunded",
  refunded: "Refunded",
  voided: "Voided",
};

const PAYMENT_WORDS: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
  credit: "Credit",
  loyalty_points: "Rewards points",
};

const CHANNEL_WORDS: Record<string, string> = {
  desktop_online: "Desktop",
  offline: "Offline",
  web_legacy: "Web",
  fallback: "Fallback",
};

export type SaleExportRow = {
  invoiceNo: string;
  soldAt: string;
  branch: { name: string };
  channel: string;
  register: { label: string } | null;
  terminal: { label: string } | null;
  shift: { shiftNumber: string } | null;
  sellerName: string;
  customerName: string | null;
  customerPhone: string | null;
  itemCount: number;
  summary: string;
  paymentMethods: string[];
  grandTotal: string;
  displayStatus: SaleDisplayStatus;
};

/**
 * A cell as a spreadsheet will read it. Text that starts like a formula (`=`, `+`, `-`, `@`, tab
 * carriage return or line feed) gets a leading apostrophe, so a product or customer name can't run as one.
 */
export function csvCell(value: string | number | null | undefined, text = true): string {
  if (value === null || value === undefined) return "";
  let cell = String(value);
  if (text && /^[=+\-@\t\r\n]/.test(cell)) cell = `'${cell}`;
  // Quoted on `;` too: a spreadsheet set to a semicolon separator would split the cell there.
  return /[",;\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * SH1 #530 PR 8: the Sales list as a CSV, one sale per line, dates in the pharmacy's own time
 * zone. Customer columns are present only for someone who may see customers.
 */
export function salesHistoryCsv(
  rows: SaleExportRow[],
  timeZone: string,
  withCustomers: boolean,
): string {
  const header = [
    "Receipt",
    "Date",
    "Time",
    "Branch",
    "Counter",
    "Shift",
    "Sold by",
    ...(withCustomers ? ["Customer", "Customer phone"] : []),
    "Items",
    "What was sold",
    "Payment",
    "Total",
    "Status",
  ];
  const lines = rows.map((row) => {
    const { date, time } = localParts(row.soldAt, timeZone);
    return [
      csvCell(row.invoiceNo),
      csvCell(date, false),
      csvCell(time, false),
      csvCell(row.branch.name),
      csvCell(row.register?.label ?? row.terminal?.label ?? CHANNEL_WORDS[row.channel] ?? row.channel),
      csvCell(row.shift?.shiftNumber ?? null),
      csvCell(row.sellerName),
      ...(withCustomers ? [csvCell(row.customerName), csvCell(row.customerPhone)] : []),
      csvCell(row.itemCount, false),
      csvCell(row.summary),
      csvCell(row.paymentMethods.map((method) => PAYMENT_WORDS[method] ?? method).join(" + ")),
      csvCell(row.grandTotal, false),
      csvCell(STATUS_WORDS[row.displayStatus] ?? row.displayStatus),
    ].join(",");
  });
  // A byte-order mark so Excel opens Sinhala and Tamil names as UTF-8.
  return `\uFEFF${[header.map((cell) => csvCell(cell)).join(","), ...lines].join("\r\n")}\r\n`;
}
