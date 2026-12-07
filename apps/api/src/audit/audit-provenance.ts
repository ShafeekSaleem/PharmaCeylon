import type { Prisma } from "@prisma/client";

/**
 * W10 #72: where and by whom a counter-era audit event happened, read from the payload keys the
 * terminal, shift, journal and approval services already write. Nothing is stored twice: this
 * maps those keys onto the audit log's columns (counter, shift, command, requester / approver /
 * executor) and onto the matching filters.
 */
export type AuditProvenance = {
  /** The computer (operational terminal) the event came from or concerns. */
  terminalId: string | null;
  /** Its enrollment (key), when the payload names one. */
  enrollmentId: string | null;
  /** The till shift (D7b work session) it belongs to. */
  shiftId: string | null;
  /** The counter command, for an event replayed or executed from one. */
  commandId: string | null;
  requestedByUserId: string | null;
  approvedByUserId: string | null;
  /** Who physically carried it out, when that is not simply the actor. */
  executedByUserId: string | null;
};

/** Payload keys per column, first match wins. Kept with the filters below so the two agree. */
export const PROVENANCE_KEYS = {
  terminalId: ["terminalId", "targetTerminalId"],
  enrollmentId: ["enrollmentId", "targetEnrollmentId"],
  shiftId: ["shiftId"],
  commandId: ["commandId", "saleCommandId"],
  requestedByUserId: ["requestedByUserId"],
  approvedByUserId: ["approvedByUserId", "approverUserId", "authorizedByUserId"],
  executedByUserId: ["executedByUserId", "closedByUserId", "settledByUserId", "activatedByUserId"],
} as const satisfies Record<keyof AuditProvenance, readonly string[]>;

/** Entities whose own id is the column's value. */
const ENTITY_COLUMN: Partial<Record<string, keyof AuditProvenance>> = {
  till_shift: "shiftId",
  operational_terminal: "terminalId",
  terminal_enrollment: "enrollmentId",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pick(payload: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.length > 0 && value.length <= 128) return value;
  }
  return null;
}

export function auditProvenance(event: {
  entityName: string;
  entityId: string;
  payload: unknown;
}): AuditProvenance {
  const payload =
    event.payload && typeof event.payload === "object" && !Array.isArray(event.payload)
      ? (event.payload as Record<string, unknown>)
      : {};
  const result = Object.fromEntries(
    Object.entries(PROVENANCE_KEYS).map(([column, keys]) => [column, pick(payload, keys)]),
  ) as AuditProvenance;
  const own = ENTITY_COLUMN[event.entityName];
  if (own && result[own] === null) result[own] = event.entityId;
  return result;
}

/** Whether any column has something to show; the web hides the counter columns otherwise. */
export function hasProvenance(p: AuditProvenance): boolean {
  return Object.values(p).some((v) => v !== null);
}

const jsonEquals = (key: string, value: string): Prisma.AuditEventWhereInput => ({
  payload: { path: [key], equals: value },
});

/**
 * Filters on the provenance columns. Each matches any of its payload keys, or the entity itself
 * where the entity is that thing. A value that is not a UUID matches nothing rather than erroring.
 */
export function provenanceFilters(query: {
  terminalId?: string;
  shiftId?: string;
  commandId?: string;
  personUserId?: string;
}): Prisma.AuditEventWhereInput[] {
  const and: Prisma.AuditEventWhereInput[] = [];
  const none: Prisma.AuditEventWhereInput = { id: { in: [] } };
  const column = (
    value: string | undefined,
    keys: readonly string[],
    entityName?: string,
  ): Prisma.AuditEventWhereInput | null => {
    if (!value) return null;
    if (!UUID.test(value)) return none;
    return {
      OR: [
        ...keys.map((key) => jsonEquals(key, value)),
        ...(entityName ? [{ entityName, entityId: value }] : []),
      ],
    };
  };
  for (const filter of [
    column(query.terminalId, PROVENANCE_KEYS.terminalId, "operational_terminal"),
    column(query.shiftId, PROVENANCE_KEYS.shiftId, "till_shift"),
    column(query.commandId, PROVENANCE_KEYS.commandId),
  ])
    if (filter) and.push(filter);
  if (query.personUserId) {
    if (!UUID.test(query.personUserId)) and.push(none);
    else
      and.push({
        OR: [
          { actorUserId: query.personUserId },
          ...[
            ...PROVENANCE_KEYS.requestedByUserId,
            ...PROVENANCE_KEYS.approvedByUserId,
            ...PROVENANCE_KEYS.executedByUserId,
          ].map((key) => jsonEquals(key, query.personUserId!)),
        ],
      });
  }
  return and;
}
