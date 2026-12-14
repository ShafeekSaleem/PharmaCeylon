/**
 * OB1 B2 "Review how you sell": the owner confirms today's selling settings for a branch one
 * section at a time. Nothing here is a setting of its own; each section reads the settings it
 * describes, and the branch's `sales_settings` step completes once every section is confirmed.
 */
export const SALES_REVIEW_SECTIONS = ["approvals", "receipts", "payments", "offline"] as const;
export type SalesReviewSectionKey = (typeof SALES_REVIEW_SECTIONS)[number];

export type SalesReviewRow = { label: string; value: string };

export type SalesReviewSection = {
  key: SalesReviewSectionKey;
  title: string;
  description: string;
  rows: SalesReviewRow[];
  /** Where "Change" goes: the settings page that owns these values. */
  href: string;
  confirmedAt: string | null;
};

export type SalesReviewReceiptPreview = {
  header: string;
  subline: string;
  footer: string;
  paperSize: string;
};

export type SalesReviewView = {
  branchId: string;
  branchName: string;
  sections: SalesReviewSection[];
  receipt: SalesReviewReceiptPreview;
  confirmedCount: number;
  allConfirmed: boolean;
};

/** Stored on `Branch.salesReview`: when each section was confirmed, and by whom. */
export type SalesReviewRecord = Partial<
  Record<SalesReviewSectionKey, { at: string; by: string }>
>;

export function isSalesReviewSection(value: unknown): value is SalesReviewSectionKey {
  return typeof value === "string" && (SALES_REVIEW_SECTIONS as readonly string[]).includes(value);
}

/** Reads the stored record, dropping anything that is not a known section. */
export function parseSalesReviewRecord(value: unknown): SalesReviewRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: SalesReviewRecord = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!isSalesReviewSection(key) || !entry || typeof entry !== "object") continue;
    const { at, by } = entry as { at?: unknown; by?: unknown };
    if (typeof at === "string" && typeof by === "string") out[key] = { at, by };
  }
  return out;
}
