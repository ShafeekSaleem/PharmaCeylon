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

export type DataImportIssueKind = "fix" | "duplicate";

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
  /** Opening balances the file carries (customers only). */
  openingOwed?: string;
  openingOwedCustomers?: number;
  issues: DataImportIssue[];
};

export type DataImportResult = {
  importId: string;
  created: number;
  merged: number;
  skipped: number;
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
