/**
 * OB1 C: importing suppliers and customers from another system, with row checks before
 * anything is saved (the approved ObImport board). The product importer has its own flow.
 */
export const DATA_IMPORT_KINDS = ["suppliers", "customers"] as const;
export type DataImportKind = (typeof DATA_IMPORT_KINDS)[number];

export type DataImportField = {
  key: string;
  label: string;
  required: boolean;
  hint?: string;
};

/**
 * "fix" keeps the row out until the file is fixed; "duplicate" asks merge, keep or skip;
 * "limit" says an opening balance is above the row's credit limit, and offers to raise it.
 */
export type DataImportIssueKind = "fix" | "duplicate" | "limit";

export type DataImportIssue = {
  /** Spreadsheet row number, counting the header as row 1. */
  row: number;
  name: string;
  column: string;
  value: string;
  problem: string;
  kind: DataImportIssueKind;
  /** For duplicates: the row or existing record it matches. */
  duplicateOf?: { row?: number; existingId?: string; label: string };
  /** For "limit": the limit the row would get if raised, e.g. "12400.00". */
  raiseLimitTo?: string;
};

/** What to do with a possible duplicate. "skip" leaves the row out. */
export type DuplicateChoice = "merge" | "keep" | "skip";

export type DataImportCheck = {
  kind: DataImportKind;
  fileName: string;
  headers: string[];
  fields: DataImportField[];
  /** Field key → header in the file, or null when nothing matched. */
  mapping: Record<string, string | null>;
  totalRows: number;
  ready: number;
  needFix: number;
  duplicates: number;
  /** Opening amounts owed the file carries. */
  openingOwed?: string;
  openingOwedCustomers?: number;
  /** Suppliers only: how many suppliers the file says the pharmacy owes. */
  openingOwedSuppliers?: number;
  /** Loyalty points the file carries, added once each customer is a member. */
  openingPoints?: number;
  issues: DataImportIssue[];
};

export type DataImportResult = {
  importId: string;
  created: number;
  merged: number;
  skipped: number;
  /** Opening amounts owed recorded, as audited entries. */
  openingOwed?: string;
  openingCustomers?: number;
  /** Suppliers only: opening amounts owed recorded, one invoice per supplier. */
  openingSuppliers?: number;
  /** Points posted now, to customers who are already loyalty members. */
  openingPointsPosted?: number;
  /** Points waiting until those customers join loyalty. */
  openingPointsWaiting?: number;
  /** Rows whose customer or supplier already had an opening balance, so the file's was left out. */
  openingAlreadySet?: number;
};

export type DataImportHistoryItem = {
  id: string;
  kind: DataImportKind;
  fileName: string;
  created: number;
  merged: number;
  skipped: number;
  createdAt: string;
  createdByName: string;
  undoneAt: string | null;
  /** Until when undo is offered; null once it can't be. */
  undoUntil: string | null;
};

/** How long an import can be undone, if nothing has used its records since. */
export const DATA_IMPORT_UNDO_DAYS = 7;
