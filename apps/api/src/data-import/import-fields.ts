import type { DataImportField, DataImportKind } from "@pharmaceylon/shared";

type FieldDef = DataImportField & { synonyms: string[] };

/** What each import reads, and the headers other systems use for it. */
export const IMPORT_FIELDS: Record<DataImportKind, FieldDef[]> = {
  suppliers: [
    {
      key: "name",
      label: "Name",
      required: true,
      synonyms: ["supplier", "supplier name", "company", "vendor", "name"],
    },
    {
      key: "code",
      label: "Code",
      required: false,
      hint: "Made for you when blank",
      synonyms: ["code", "supplier code", "vendor code", "id"],
    },
    {
      key: "phone",
      label: "Phone",
      required: false,
      synonyms: ["phone", "telephone", "tel", "mobile", "contact number"],
    },
    {
      key: "email",
      label: "Email",
      required: false,
      synonyms: ["email", "e-mail", "mail"],
    },
    {
      key: "contactName",
      label: "Contact person",
      required: false,
      synonyms: [
        "contact",
        "contact person",
        "contact name",
        "rep",
        "representative",
      ],
    },
    {
      key: "address",
      label: "Address",
      required: false,
      synonyms: ["address", "street", "address line"],
    },
    { key: "city", label: "City", required: false, synonyms: ["city", "town"] },
    {
      key: "paymentTermsDays",
      label: "Payment terms (days)",
      required: false,
      synonyms: ["terms", "payment terms", "credit days", "credit period"],
    },
    {
      key: "taxRegistrationNo",
      label: "VAT / tax number",
      required: false,
      synonyms: ["vat", "vat no", "tax", "tax no", "tin", "vat number"],
    },
    {
      key: "owes",
      label: "We owe them",
      required: false,
      hint: "Opening amount owed, its own audited entry",
      synonyms: [
        "owes",
        "owed",
        "we owe",
        "balance",
        "outstanding",
        "amount due",
        "due",
        "payable",
        "opening balance",
      ],
    },
    {
      key: "owedSince",
      label: "Owed since",
      required: false,
      hint: "Today when blank",
      synonyms: ["owed since", "balance date", "oldest unpaid", "since"],
    },
  ],
  customers: [
    {
      key: "name",
      label: "Name",
      required: true,
      synonyms: ["customer", "customer name", "name", "full name", "patient"],
    },
    {
      key: "phone",
      label: "Phone",
      required: false,
      hint: "Used to find them at the counter",
      synonyms: ["phone", "mobile", "telephone", "tel", "contact number"],
    },
    {
      key: "email",
      label: "Email",
      required: false,
      synonyms: ["email", "e-mail", "mail"],
    },
    {
      key: "address",
      label: "Address",
      required: false,
      synonyms: ["address", "street", "city"],
    },
    {
      key: "notes",
      label: "Notes",
      required: false,
      hint: "Allergies and the like",
      synonyms: ["notes", "note", "allergies", "remarks", "comments"],
    },
    {
      key: "owes",
      label: "Owes",
      required: false,
      hint: "Opening balance, its own audited entry",
      synonyms: [
        "owes",
        "owed",
        "balance",
        "credit balance",
        "outstanding",
        "amount due",
        "due",
        "opening balance",
        "arrears",
      ],
    },
    {
      key: "owedSince",
      label: "Owed since",
      required: false,
      hint: "Today when blank",
      synonyms: ["owed since", "balance date", "oldest unpaid", "since"],
    },
    {
      key: "points",
      label: "Loyalty points",
      required: false,
      hint: "Added once they join loyalty",
      synonyms: ["points", "loyalty points", "loyalty", "reward points"],
    },
    {
      key: "creditLimit",
      label: "Credit limit",
      required: false,
      synonyms: ["credit limit", "limit", "credit"],
    },
  ],
};

const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Picks a header for each field: exact synonym first, then a header that contains one. */
export function autoMapping(
  kind: DataImportKind,
  headers: string[],
): Record<string, string | null> {
  const taken = new Set<string>();
  const mapping: Record<string, string | null> = {};
  const normalized = headers.map((h) => ({ header: h, n: norm(h) }));
  for (const field of IMPORT_FIELDS[kind]) {
    const exact = normalized.find(
      (h) => !taken.has(h.header) && field.synonyms.includes(h.n),
    );
    const loose =
      exact ??
      normalized.find(
        (h) =>
          !taken.has(h.header) &&
          field.synonyms.some((s) => s.length > 3 && h.n.includes(s)),
      );
    mapping[field.key] = loose?.header ?? null;
    if (loose) taken.add(loose.header);
  }
  return mapping;
}

/** The mapping the person confirmed, checked against the file's headers. */
export function resolveMapping(
  kind: DataImportKind,
  headers: string[],
  given: Record<string, string | null> | undefined,
): Record<string, string | null> {
  const auto = autoMapping(kind, headers);
  if (!given) return auto;
  const out: Record<string, string | null> = {};
  for (const field of IMPORT_FIELDS[kind]) {
    const header = given[field.key];
    out[field.key] =
      header && headers.includes(header)
        ? header
        : header === null
          ? null
          : auto[field.key];
  }
  return out;
}

export function publicFields(kind: DataImportKind): DataImportField[] {
  return IMPORT_FIELDS[kind].map(({ synonyms: _s, ...field }) => {
    void _s;
    return field;
  });
}
