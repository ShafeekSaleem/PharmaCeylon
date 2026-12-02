import type { Prisma } from "@prisma/client";
import { approvalMaterialDigest } from "./approval-material-digest";
import { describeMaterialChanges } from "../terminal-commands/counter-work-changes";

/**
 * Where a document's most recent approval stands, for the web's "needs fresh approval" (W5 #67).
 *
 * Held write-offs, held deliveries and prepared receipts clear their approval in the database
 * when their material changes (the revision triggers), so the document alone can't tell "never
 * approved" from "approved, then changed". The approval evidence is kept, so this reads it:
 * - `none`: nobody has approved this document.
 * - `current`: the approval covers the document as it stands (note-only edits keep this).
 * - `changed`: what was approved has since changed; it needs a fresh approval. `changes` says
 *   where, in words, never values (the material may hold costs).
 * - `revoked`: the approval was withdrawn.
 */
export type LastApproval = {
  state: "none" | "current" | "changed" | "revoked";
  approvedVersion: number | null;
  approvedAt: string | null;
  changes: string[];
};

export type ApprovalSubject = {
  id: string;
  approvalVersion: number;
  executionApprovalId: string | null;
  /** The document's material as it stands, built exactly as approval builds it. */
  material: () => Prisma.InputJsonObject;
};

const NONE: LastApproval = { state: "none", approvedVersion: null, approvedAt: null, changes: [] };

type Db = Pick<Prisma.TransactionClient, "managementApproval">;

/** One read for a page of documents of one type (document ids are unique per tenant). */
export async function lastApprovals(
  db: Db,
  tenantId: string,
  documentType: "held_adjustment" | "held_delivery" | "prepared_receipt",
  docs: ApprovalSubject[],
): Promise<Map<string, LastApproval>> {
  const result = new Map<string, LastApproval>();
  if (docs.length === 0) return result;
  const rows = await db.managementApproval.findMany({
    where: { tenantId, documentType, documentId: { in: docs.map((doc) => doc.id) } },
    select: { id: true, documentId: true, documentVersion: true, documentDigest: true, material: true,
      approvedAt: true, revokedAt: true },
    orderBy: [{ approvedAt: "desc" }, { id: "desc" }],
  });
  for (const doc of docs) {
    // The pinned approval when there is one; otherwise the latest the document ever had.
    const evidence = (doc.executionApprovalId && rows.find((row) => row.id === doc.executionApprovalId))
      || rows.find((row) => row.documentId === doc.id);
    if (!evidence) {
      result.set(doc.id, NONE);
      continue;
    }
    const base = { approvedVersion: evidence.documentVersion, approvedAt: evidence.approvedAt.toISOString() };
    if (evidence.revokedAt) {
      result.set(doc.id, { ...base, state: "revoked", changes: [] });
      continue;
    }
    const material = doc.material();
    const same = evidence.documentVersion === doc.approvalVersion
      && approvalMaterialDigest(documentType, material) === evidence.documentDigest;
    result.set(doc.id, same
      ? { ...base, state: "current", changes: [] }
      : { ...base, state: "changed", changes: describeMaterialChanges(evidence.material, material) });
  }
  return result;
}
