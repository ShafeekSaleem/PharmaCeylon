import type { Prisma } from "@prisma/client";

/**
 * Support evidence held reasons that only a manager can clear (P5 #51). Shared by payment-recovery
 * reads and `SupportEvidenceReconciler.listHeld`, so daily work can reuse the same predicates later.
 */
export const SUPPORT_MANAGER_HELD_REASONS = [
  "enrollment_revoked",
  "attempt_mismatch",
  "card_payment_mismatch",
  "sale_not_honoured",
  "card_not_used",
] as const;

export type SupportManagerHeldReason = (typeof SUPPORT_MANAGER_HELD_REASONS)[number];

export function heldSupportRecordWhere(
  tenantId: string,
  branchId: string,
): Prisma.OfflineSupportRecordWhereInput {
  return { tenantId, branchId, status: "held" };
}

export function paymentRecoveryWhere(
  tenantId: string,
  branchId: string,
  heldReason?: SupportManagerHeldReason,
): Prisma.OfflineSupportRecordWhereInput {
  return {
    ...heldSupportRecordWhere(tenantId, branchId),
    kind: "external_card_attempt",
    heldReason: heldReason
      ? heldReason
      : { in: [...SUPPORT_MANAGER_HELD_REASONS] },
  };
}

type IncidentNoteTabVisibility = Pick<Prisma.OfflineSupportRecordWhereInput, "status"> &
  Partial<Pick<Prisma.OfflineSupportRecordWhereInput, "heldReason">>;

/** Per-tab visibility predicate (no tenant/branch/kind) — single source for list and by-id. */
export function incidentNoteTabVisibility(status: "accepted" | "held"): IncidentNoteTabVisibility {
  return status === "held"
    ? { status: "held", heldReason: { in: [...SUPPORT_MANAGER_HELD_REASONS] } }
    : { status: "accepted" };
}

/**
 * The open tab is accepted notes nobody has reviewed yet (P6 #52); `reviewed` is the accepted notes
 * a manager has closed. Held notes clear through verification, not review.
 */
export function incidentNotesWhere(
  tenantId: string,
  branchId: string,
  status: "accepted" | "held" | "reviewed",
): Prisma.OfflineSupportRecordWhereInput {
  const tab = status === "held" ? "held" : "accepted";
  return {
    tenantId,
    branchId,
    kind: "sale_incident",
    ...incidentNoteTabVisibility(tab),
    ...(status === "accepted" ? { incidentReview: null } : {}),
    ...(status === "reviewed" ? { incidentReview: { isNot: null } } : {}),
  };
}

/** Open-tab or held-tab visibility — union of both `incidentNotesWhere` tab predicates. */
export function incidentNoteQueueVisibilityOr(): Prisma.OfflineSupportRecordWhereInput[] {
  return [incidentNoteTabVisibility("accepted"), incidentNoteTabVisibility("held")];
}

export function incidentNoteByRecordIdWhere(
  tenantId: string,
  branchId: string,
  recordId: string,
): Prisma.OfflineSupportRecordWhereInput {
  return {
    tenantId,
    branchId,
    kind: "sale_incident",
    recordId,
    OR: incidentNoteQueueVisibilityOr(),
  };
}