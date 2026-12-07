export type AuditActor = { id: string; fullName: string; email: string } | null;
export type AuditBranch = { id: string; name: string } | null;

export type AuditEventRow = {
  id: string;
  tenantId: string;
  branchId: string | null;
  actorUserId: string | null;
  eventName: string;
  entityName: string;
  entityId: string;
  payload: unknown;
  createdAt: string;
  critical: boolean;
  actor: AuditActor;
  branch: AuditBranch;
  /** Human-readable name/reference for the entity (product name, PO number, ...), when resolvable. */
  entityLabel: string | null;
  /** W10 #72: counter, shift, command and who requested, approved and carried it out. */
  provenance?: AuditProvenanceView;
};

export type AuditPersonRef = { id: string; name: string | null } | null;

export type AuditProvenanceView = {
  terminal: { id: string; label: string | null } | null;
  enrollmentId: string | null;
  shift: { id: string; number: string | null } | null;
  commandId: string | null;
  requestedBy: AuditPersonRef;
  approvedBy: AuditPersonRef;
  executedBy: AuditPersonRef;
};

/** W10 #72: a filter set by clicking a counter, shift, command or person in the table. */
export type AuditProvenanceFilter = {
  kind: "terminal" | "shift" | "command" | "person";
  id: string;
  label: string;
};

export type AuditEventsResponse = {
  items: AuditEventRow[];
  total: number;
  take: number;
  skip: number;
};

export type AuditSummary = {
  eventsToday: number;
  activeActors: number;
  criticalActions: number;
  failedLogins: number;
};

export type AuditModuleFilter =
  | "all"
  | "sales"
  | "purchasing"
  | "returns"
  | "inventory"
  | "products"
  | "suppliers"
  | "transfers"
  | "stocktakes"
  | "users"
  | "security"
  | "counters"
  | "daily_work";

export type AuditActionFilter = "all" | string;
export type AuditSeverityFilter = "all" | "critical";
export type AuditDateRangeFilter = "all" | "today" | "7" | "30" | "90";
/** "branch" resolves to whatever branch is currently selected in the topbar switcher. */
export type AuditBranchScope = "all" | "branch";

export type AuditFilters = {
  q: string;
  module: AuditModuleFilter;
  action: AuditActionFilter;
  severity: AuditSeverityFilter;
  dateRange: AuditDateRangeFilter;
  branchScope: AuditBranchScope;
  /** Deep-link scoping from another page's "view audit trail" link — not user-editable. */
  entityName: string | null;
  entityId: string | null;
  /** Human-readable name for the scoped entity (e.g. a product name), when the linking page sent one. */
  entityLabel: string | null;
  /** W10 #72: at most one of counter, shift, command or person at a time. */
  provenance: AuditProvenanceFilter | null;
};
