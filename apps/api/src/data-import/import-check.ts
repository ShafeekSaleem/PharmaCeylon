import {
  normalizeSriLankaPhone,
  type DataImportIssue,
  type DataImportKind,
} from "@pharmaceylon/shared";
import { IMPORT_FIELDS } from "./import-fields";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One file row read through the mapping, with what it would save and what is wrong with it. */
export type CheckedRow = {
  row: number;
  name: string;
  values: Record<string, string | number | null>;
  problems: DataImportIssue[];
  duplicate: DataImportIssue | null;
  /** An opening balance above the row's own credit limit: saved either way, limit raised by default. */
  limit: DataImportIssue | null;
};

/** What already exists, to find duplicates against. */
export type ExistingRecord = {
  id: string;
  name: string;
  phone: string | null;
  code?: string | null;
};

const lower = (v: string) => v.trim().toLowerCase();

/**
 * Reads and checks every row. Pure: the service loads `existing` and the file, so the rules can
 * be tested without a database. Nothing here decides what to save; it only says what is wrong.
 */
export function checkRows(
  kind: DataImportKind,
  rows: Array<Record<string, string>>,
  mapping: Record<string, string | null>,
  existing: ExistingRecord[],
): CheckedRow[] {
  const fields = IMPORT_FIELDS[kind];
  const byName = new Map(existing.map((e) => [lower(e.name), e]));
  const byPhone = new Map(
    existing.filter((e) => e.phone).map((e) => [phoneKey(e.phone!), e]),
  );
  const byCode = new Map(
    existing.filter((e) => e.code).map((e) => [lower(e.code!), e]),
  );
  const seenName = new Map<string, number>();
  const seenPhone = new Map<string, number>();
  const seenCode = new Map<string, number>();

  return rows.map((raw, index) => {
    const row = index + 2;
    const cell = (key: string) => {
      const header = mapping[key];
      return header ? (raw[header] ?? "").trim() : "";
    };
    const values: CheckedRow["values"] = {};
    const problems: DataImportIssue[] = [];
    const name = cell("name");
    const problem = (key: string, value: string, text: string) =>
      problems.push({
        row,
        name: name || "(no name)",
        column: fields.find((f) => f.key === key)?.label ?? key,
        value,
        problem: text,
        kind: "fix",
      });

    if (!name) problem("name", "", "Every row needs a name");
    values.name = name;

    const phoneText = cell("phone");
    if (phoneText) {
      const checked = normalizeSriLankaPhone(restoreLeadingZero(phoneText));
      if (checked.ok) values.phone = checked.value;
      else problem("phone", phoneText, checked.message);
    } else values.phone = null;

    const email = cell("email");
    if (email && !EMAIL_RE.test(email))
      problem("email", email, "Not a complete email address");
    values.email = email ? email.toLowerCase() : null;

    for (const key of [
      "address",
      "notes",
      "contactName",
      "city",
      "taxRegistrationNo",
    ]) {
      if (fields.some((f) => f.key === key)) values[key] = cell(key) || null;
    }

    // Opening amounts owed: a customer's to the pharmacy, or the pharmacy's to a supplier.
    const owes = cell("owes");
    if (owes) {
      const amount = money(owes);
      if (amount === null) problem("owes", owes, "Not an amount of money");
      else if (amount < 0)
        problem("owes", owes, "An amount owed can't be negative");
      else if (amount > 0) values.owes = amount;
    }
    const since = cell("owedSince");
    if (since) {
      const date = parseDay(since);
      if (!date)
        problem(
          "owedSince",
          since,
          "Not a date, like 2026-11-30 or 30/11/2026",
        );
      else if (date.getTime() > Date.now())
        problem("owedSince", since, "This date is in the future");
      else values.owedSince = date.toISOString();
    }

    if (kind === "suppliers") {
      const code = cell("code");
      values.code = code || null;
      const terms = cell("paymentTermsDays");
      if (terms) {
        const days = Number(terms.replace(/days?/i, "").trim());
        if (!Number.isInteger(days) || days < 0 || days > 365)
          problem("paymentTermsDays", terms, "Use whole days from 0 to 365");
        else values.paymentTermsDays = days;
      }
    } else {
      const limit = cell("creditLimit");
      if (limit) {
        const amount = money(limit);
        if (amount === null || amount < 0)
          problem("creditLimit", limit, "Not an amount of money");
        else values.creditLimit = amount;
      }
      const points = cell("points");
      if (points) {
        const count = Number(points.replace(/,/g, ""));
        if (!Number.isFinite(count) || !Number.isInteger(count))
          problem("points", points, "Use whole points");
        else if (count < 0)
          problem("points", points, "Points cannot be negative");
        else if (count > 0) values.points = count;
      }
    }

    let duplicate: DataImportIssue | null = null;
    const dup = (
      column: string,
      value: string,
      label: string,
      of: DataImportIssue["duplicateOf"],
    ) => {
      duplicate ??= {
        row,
        name: name || "(no name)",
        column,
        value,
        problem: label,
        kind: "duplicate",
        duplicateOf: of,
      };
    };
    const phone =
      typeof values.phone === "string" ? phoneKey(values.phone) : null;
    const code = typeof values.code === "string" ? lower(values.code) : null;
    if (name && !problems.length) {
      const sameCode = code ? byCode.get(code) : undefined;
      const samePhone = phone ? byPhone.get(phone) : undefined;
      const sameName = byName.get(lower(name));
      if (sameCode)
        dup(
          "Code",
          String(values.code),
          `Same code as ${sameCode.name}, already saved`,
          { existingId: sameCode.id, label: sameCode.name },
        );
      else if (samePhone)
        dup(
          "Phone",
          String(values.phone),
          `Same phone as ${samePhone.name}, already saved`,
          { existingId: samePhone.id, label: samePhone.name },
        );
      else if (sameName)
        dup("Name", name, `Same name as one already saved`, {
          existingId: sameName.id,
          label: sameName.name,
        });
      else if (code && seenCode.has(code))
        dup(
          "Code",
          String(values.code),
          `Same code as row ${seenCode.get(code)}`,
          { row: seenCode.get(code), label: `row ${seenCode.get(code)}` },
        );
      else if (phone && seenPhone.has(phone))
        dup(
          "Phone",
          String(values.phone),
          `Same phone as row ${seenPhone.get(phone)}`,
          { row: seenPhone.get(phone), label: `row ${seenPhone.get(phone)}` },
        );
      else if (seenName.has(lower(name)))
        dup("Name", name, `Same name as row ${seenName.get(lower(name))}`, {
          row: seenName.get(lower(name)),
          label: `row ${seenName.get(lower(name))}`,
        });
      if (!duplicate) {
        seenName.set(lower(name), row);
        if (phone) seenPhone.set(phone, row);
        if (code) seenCode.set(code, row);
      }
    }
    let limit: DataImportIssue | null = null;
    if (
      !problems.length &&
      typeof values.owes === "number" &&
      typeof values.creditLimit === "number" &&
      values.owes > values.creditLimit
    )
      limit = {
        row,
        name,
        column: "Owes",
        value: values.owes.toFixed(2),
        problem: `Above the ${lkr(values.creditLimit)} credit limit`,
        kind: "limit",
        raiseLimitTo: values.owes.toFixed(2),
      };
    return { row, name, values, problems, duplicate, limit };
  });
}

/** 12400 → "LKR 12,400"; pence only when there are any. */
export function lkr(amount: number): string {
  return `LKR ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** "LKR 12,400.50", "12400.5", "Rs. 1,000" → 12400.5; anything else → null. */
export function money(text: string): number | null {
  const cleaned = text
    .replace(/(lkr|rs\.?)/gi, "")
    .replace(/,/g, "")
    .trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** "2026-11-30" or "30/11/2026" (day first, as Sri Lankan systems write it) → that day, UTC. */
export function parseDay(text: string): Date | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
    ? date
    : null;
}

/**
 * Spreadsheets store 0712345678 as the number 712345678. A bare 9-digit number can't be a
 * Sri Lankan phone number any other way, so put the 0 back rather than flag every row.
 */
export function restoreLeadingZero(text: string): string {
  return /^[1-9]\d{8}$/.test(text.trim()) ? `0${text.trim()}` : text;
}

function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "");
}
