import type { Response } from "express";
import type { DataImportKind } from "@pharmaceylon/shared";
import { IMPORT_FIELDS } from "./import-fields";

export const IMPORT_UPLOAD_LIMITS = { limits: { fileSize: 10 * 1024 * 1024 } };

/** Multipart text fields sent with the file. */
export type ImportBody = {
  mapping?: string;
  decisions?: string;
  /** Customers: JSON array of rows whose credit limit stays as the file has it. */
  keepLimits?: string;
};

/** A CSV with one header per field, in the labels the check page shows. */
export function sendImportTemplate(res: Response, kind: DataImportKind) {
  const header = IMPORT_FIELDS[kind].map((f) => f.label).join(",");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${kind}-template.csv"`,
  );
  res.send(`${header}\n`);
}
