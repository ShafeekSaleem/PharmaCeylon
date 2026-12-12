import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { formatMoney as formatAppMoney } from "@/lib/money";
/** LKR, like every other web screen (UI1 #205); the desktop counter says Rs. */
export function formatMoney(value: string | number): string {
  return formatAppMoney(value);
}

export function formatDate(value: string | Date | null): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

type CsvCustomer = {
  id?: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  isActive: boolean;
  _count: { sales: number; prescriptions: number };
  createdAt: string;
  owes?: string;
};

/** C1 #397: what the export adds for a member. Passed only when the directory shows loyalty. */
export type CsvLoyalty = { tier: string | null; pointsBalance: number; qualifyingSpend: string };

/**
 * The directory's rows as CSV text. With `loyalty` (by customer id), adds Tier, Points and
 * 12-month spend; a customer who isn't a member gets empty cells there.
 */
export function customersCsv(rows: CsvCustomer[], loyalty?: Map<string, CsvLoyalty>): string {
  const header = [
    "Name",
    "Phone",
    "Email",
    "Address",
    "Status",
    "Purchases",
    "Prescriptions",
    "Owes (LKR)",
    ...(loyalty ? ["Tier", "Points", "12-month spend (LKR)"] : []),
    "Registered",
  ];
  const body = rows.map((r) => {
    const member = loyalty && r.id ? loyalty.get(r.id) : undefined;
    return [
      r.fullName,
      r.phone ?? "",
      r.email ?? "",
      r.address ?? "",
      r.isActive ? "Active" : "Inactive",
      String(r._count.sales),
      String(r._count.prescriptions),
      r.owes ?? "",
      ...(loyalty ? [member?.tier ?? "", member ? String(member.pointsBalance) : "", member?.qualifyingSpend ?? ""] : []),
      formatDate(r.createdAt),
    ];
  });
  return [header, ...body].map((cols) => cols.map(escapeCsv).join(",")).join("\r\n");
}

export function exportCustomersCsv(rows: CsvCustomer[], loyalty?: Map<string, CsvLoyalty>): void {
  const csv = customersCsv(rows, loyalty);
  const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/** A leading =, +, - or @ makes Excel treat the cell as a formula. */
function escapeCsv(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
