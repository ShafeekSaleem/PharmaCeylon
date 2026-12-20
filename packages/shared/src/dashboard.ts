export type WorkCategory =
  | "purchasing"
  | "transfers"
  | "returns"
  | "stocktakes"
  | "counter"
  | "inventory"
  /** W8 #70: required get-started steps, supplied by the setup-readiness service. */
  | "setup"
  /** Phone Work phase 4: to-dos and routines, the only rows Daily work stores itself. */
  | "todos";
/** Every `WorkCategory`, for validating the `category` and `modules` query params. */
export const WORK_CATEGORIES_FOR_FILTER = [
  "purchasing",
  "transfers",
  "returns",
  "stocktakes",
  "counter",
  "inventory",
  "setup",
  "todos",
] as const satisfies readonly WorkCategory[];
export type WorkFilter =
  | "all"
  | "mine"
  | "team"
  | "approvals"
  | "overdue"
  | "counter"
  | "blocked";

export type DailyWorkPerson = {
  id: string;
  name: string;
};

export type DailyWorkAssignee = DailyWorkPerson & {
  role: string;
};

export type DailyWorkPriorityOverride = {
  level: 0 | 1 | 2;
  reason: string;
  setBy: DailyWorkPerson;
  setAt: string;
};

/** Where a work item is done (W9 #71). `counter`: in PharmaCeylon POS at the branch, because
 * the branch is live on desktop POS and the step moves stock or cash. Not-live branches: `web`. */
export type WorkPlace = "web" | "counter";

/** What a work item asks for. New "approved, waiting at the counter" document types add a kind
 * here and an adapter in the API's daily-work kinds registry. */
export const DAILY_WORK_KINDS = [
  "purchase_order.approve",
  "purchase_order.draft",
  "purchase_order.receive",
  "held_delivery.approve",
  "held_delivery.post",
  "prepared_receipt.approve",
  "prepared_receipt.post",
  "held_adjustment.approve",
  "held_adjustment.post",
  "transfer.approve",
  "transfer.ship",
  "transfer.receive",
  "goods_return.approve",
  "goods_return.draft",
  "goods_return.complete",
  "stocktake.approve",
  "stocktake.post",
  "stocktake.complete",
  "stocktake.prepare",
  "stocktake.count",
  "import_stock.post",
  "held_sale.resume",
  "held_sale.pharmacist_review",
  "batch.expiry_review",
  "sale_refund.approve",
  "sale_refund.execute",
  "offline_stock_case.review",
  "offline_stock_case.resolve",
  "offline_journal.review",
  // W9 #71: the offline counter's signed permission is about to end, or has, without renewing.
  "offline_permission.renew",
  "supplier_cash_payout.approve",
  "supplier_cash_payout.execute",
  // P6 #52 decision 1: the counter says an approved document doesn't match.
  "counter_mismatch.review",
  /** W4 #66 Phase D manager queues (read-only routing; same scope as GET /sales/*-queues). */
  "sale_incident.review",
  "payment_recovery.review",
  "collected_money.review",
  /** W8 #70: required get-started steps (owners, until the setup journey is finished). */
  "setup.business_branch",
  "setup.products",
  "setup.opening_inventory",
  "setup.sales_settings",
  "setup.enroll_counter",
  "setup.checkout",
  "setup.invite_team",
  /** Phone Work phase 3b: suggestions the branch can start from, and a branch's stock request. */
  "reorder.suggest",
  "batch.expiry_plan",
  "stock_request.respond",
  /** Phone Work phase 4: a to-do, and the run of a routine that is due. */
  "todo.do",
  "routine.check",
] as const;
export type DailyWorkKind = (typeof DAILY_WORK_KINDS)[number];

/**
 * Permission needed to do a task's current step at its branch (W11 #145). The API uses it for
 * assignee eligibility; the web shows it on blocked and decision rows. One map for both, so a
 * label can't name a key the server does not check.
 */
export const DAILY_WORK_STEP_PERMISSIONS: Readonly<Record<DailyWorkKind, string>> = {
  "purchase_order.approve": "purchasing.approve",
  "purchase_order.draft": "purchasing.manage",
  "purchase_order.receive": "purchasing.receive",
  "held_delivery.approve": "purchasing.approve",
  "held_delivery.post": "purchasing.receive",
  "prepared_receipt.approve": "purchasing.approve",
  "prepared_receipt.post": "purchasing.receive",
  "held_adjustment.approve": "inventory.write_off",
  "held_adjustment.post": "inventory.write_off",
  "transfer.approve": "transfers.approve",
  "transfer.ship": "transfers.manage",
  "transfer.receive": "transfers.manage",
  "goods_return.approve": "returns.approve",
  "goods_return.draft": "returns.process",
  "goods_return.complete": "returns.process",
  "stocktake.approve": "stocktakes.review",
  "stocktake.post": "stocktakes.review",
  "stocktake.complete": "stocktakes.review",
  "stocktake.prepare": "stocktakes.review",
  "stocktake.count": "stocktakes.use",
  "import_stock.post": "products.import",
  "held_sale.resume": "sales.pos_use",
  "held_sale.pharmacist_review": "sales.approve_controlled",
  "batch.expiry_review": "inventory.quarantine",
  "sale_refund.approve": "returns.approve",
  "sale_refund.execute": "sales.refund",
  "offline_stock_case.review": "inventory.resolve_stock_cases",
  "offline_stock_case.resolve": "inventory.manage",
  "offline_journal.review": "sales.review_offline_entries",
  "offline_permission.renew": "tenant.management",
  "supplier_cash_payout.approve": "purchasing.approve",
  "supplier_cash_payout.execute": "suppliers.pay",
  "counter_mismatch.review": "purchasing.approve",
  "sale_incident.review": "tenant.management",
  "payment_recovery.review": "tenant.management",
  "collected_money.review": "tenant.management",
  "setup.business_branch": "tenant.management",
  "setup.products": "tenant.management",
  "setup.opening_inventory": "tenant.management",
  "setup.sales_settings": "tenant.management",
  "setup.enroll_counter": "tenant.management",
  "setup.checkout": "tenant.management",
  "setup.invite_team": "tenant.management",
  "reorder.suggest": "purchasing.manage",
  "batch.expiry_plan": "inventory.view",
  "stock_request.respond": "transfers.manage",
  // Phone Work phase 4: anyone at the branch can be given a to-do. Every built-in role holds this.
  "todo.do": "products.view",
  "routine.check": "products.view",
};

/** Client-side kind guard: unknown kinds from newer APIs should be ignored, not rejected. */
export function isDailyWorkKind(value: string): value is DailyWorkKind {
  return (DAILY_WORK_KINDS as readonly string[]).includes(value);
}

/**
 * Accepted incident notes and unresolved collected-money rows stay in Daily work for this many
 * days from `recorded_at` / `collected_at`. Sales recovery queues are unaffected. The default may
 * become a per-tenant setting in a later slice.
 */
export const SALES_RECOVERY_DAILY_WORK_MAX_AGE_DAYS = 7;

/** Management sales-recovery steps (W11 #145 Phase 1). */
export const SALES_RECOVERY_DAILY_WORK_KINDS = [
  "sale_incident.review",
  "payment_recovery.review",
  "collected_money.review",
] as const satisfies readonly DailyWorkKind[];

/**
 * Onboarding steps surfaced in Daily work (W8 #70). Setup readiness owns the criteria: a row exists
 * only while its required step is incomplete and available, and there is no separate completion
 * state. Optional steps, the installer link and a first-sale record are not sources: they gate
 * nothing, or have no authoritative data yet.
 */
export const SETUP_DAILY_WORK_KINDS = [
  "setup.business_branch",
  "setup.products",
  "setup.opening_inventory",
  "setup.sales_settings",
  "setup.enroll_counter",
  "setup.checkout",
  "setup.invite_team",
] as const satisfies readonly DailyWorkKind[];

/** Signed counter step for a daily-work row (when `where` is `counter`). */
export type DailyWorkCounterExecution = Readonly<{
  operation: string;
  /** Suggested signed body fields; the batch id is parsed from `id` when it carries a document prefix. */
  signedBody: Readonly<Record<string, unknown>>;
}>;

export type DailyWorkItem = {
  id: string;
  /** Present on cross-branch overview rows (`scope=branches`). */
  branchId?: string;
  /** Present on cross-branch overview rows (`scope=branches`). */
  branchName?: string;
  kind: DailyWorkKind;
  /** `counter` items are approved or ready, and wait for someone at the branch's counter. */
  where: WorkPlace;
  category: WorkCategory;
  title: string;
  detail: string;
  reference: string;
  status: string;
  href: string;
  action: string;
  createdAt: string;
  dueAt: string | null;
  owner: string;
  mine: boolean;
  /** Unassigned team queue row the viewer may follow (W11 #145). */
  team: boolean;
  approval: boolean;
  blocked: boolean;
  overdue: boolean;
  /** Automatic priority from the source document (0 urgent, 1 high, 2 normal). */
  priorityAuto: 0 | 1 | 2;
  priorityOverride: DailyWorkPriorityOverride | null;
  /** Effective sort priority: override when set, else automatic. */
  priority: 0 | 1 | 2;
  requester: DailyWorkPerson | null;
  assignee: DailyWorkAssignee | null;
  assignedBy: DailyWorkPerson | null;
  assignedAt: string | null;
  assignmentVersion: number;
  /** Owner or manager with `tenant.management` on this branch may assign or set priority. */
  canAssign: boolean;
  /** Present on counter physical steps such as `batch.expiry_review` (#173). */
  counterExecution?: DailyWorkCounterExecution;
  /**
   * W11 #145: when the viewer snoozed this task, the time it comes back (ISO). Only rows listed
   * with `snoozed=only` carry one; snoozed rows are otherwise left out of the viewer's list.
   */
  snoozedUntil?: string | null;
  /**
   * Phone Work list (17 Dec 2026): up to three short facts read from the document, e.g. the
   * supplier, "14 items" and the order total (total only with `costs.view`). Left out when the
   * server has nothing beyond `detail`; clients fall back to splitting `detail`.
   */
  facts?: string[];
  /**
   * Phone Work phase 2 (17 Dec 2026): the one-line note the manager left for the assignee, and the
   * time they want it done by. A due time set here also counts as `dueAt` (overdue, sort order).
   */
  assignmentNote?: string | null;
  assignmentDueAt?: string | null;
  /**
   * Why the automatic priority is what it is, when a rule raised it above the document's own
   * priority: "Customer money waiting", "Waiting 24 h", "Expires within 7 days".
   */
  priorityAutoReason?: string | null;
};

/** Longest note a manager can leave when assigning a task. */
export const DAILY_WORK_ASSIGN_NOTE_MAX = 200;
/** The furthest ahead an assignment's due time may be: 60 days. */
export const DAILY_WORK_ASSIGN_DUE_MAX_MS = 60 * 24 * 60 * 60 * 1000;

/**
 * W11 #145 (decision 7 Dec 2026): kinds nobody may snooze, because they are recovery work that
 * must stay in sight. Blocked and overdue tasks can't be snoozed either, whatever their kind.
 */
export const UNSNOOZABLE_DAILY_WORK_KINDS = [
  "sale_incident.review",
  "payment_recovery.review",
  "collected_money.review",
  "offline_stock_case.review",
  "offline_stock_case.resolve",
  "offline_journal.review",
  "offline_permission.renew",
] as const satisfies readonly DailyWorkKind[];

/** `GET /dashboard/work/web-count` (counter route): the signed-in person's tasks on the web. */
export type DailyWorkWebTaskCount = {
  count: number;
  asOf: string;
  /** The read hit its row cap, so `count` is a lower bound. */
  truncated?: true;
};

/** The furthest ahead a snooze may end: 3 days. */
export const DAILY_WORK_SNOOZE_MAX_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Phone Work phase 3b: suggestions are not owed to anyone, so they can be put away for a week
 * ("Not now"). They come back by themselves if they still apply.
 */
export const SUGGESTION_DAILY_WORK_KINDS = [
  "reorder.suggest",
  "batch.expiry_plan",
] as const satisfies readonly DailyWorkKind[];

/** How long "Not now" hides a suggestion: 7 days. */
export const DAILY_WORK_DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export function isSuggestionKind(kind: string): boolean {
  return (SUGGESTION_DAILY_WORK_KINDS as readonly string[]).includes(kind);
}

/** The furthest ahead this kind of task may be snoozed: a week for suggestions, else 3 days. */
export function dailyWorkSnoozeMaxMs(kind: string): number {
  return isSuggestionKind(kind) ? DAILY_WORK_DISMISS_MS : DAILY_WORK_SNOOZE_MAX_MS;
}

/** Whether the viewer may snooze this task now (the server checks again). */
export function canSnoozeDailyWorkItem(item: Pick<DailyWorkItem, "kind" | "blocked" | "overdue">): boolean {
  return (
    !item.blocked &&
    !item.overdue &&
    !(UNSNOOZABLE_DAILY_WORK_KINDS as readonly string[]).includes(item.kind)
  );
}

export type DailyWorkAssigneeCandidate = {
  id: string;
  name: string;
  role: string;
  eligible: boolean;
  reason:
    | "requester_cannot_approve"
    | "missing_permission"
    | "account_disabled"
    | "no_branch_role"
    | null;
  // Phone Work phase 2 (17 Dec 2026), for the people picker. The list comes back best first:
  // the caller ("Assign to me"), then people who may do the step, on shift first, then those with
  // fewer open tasks, then whoever did this kind of task most recently at the branch.
  /** The caller themselves. */
  self?: boolean;
  /** Signed in at a counter of this branch, or with a till shift open there, right now. */
  onShift?: boolean;
  /** Signed in to PharmaCeylon today (web or phone), though not at a counter. */
  inToday?: boolean;
  /** Open tasks assigned to them at this branch. */
  openTasks?: number;
  /** When they last finished this kind of task at the branch (ISO), within the last 90 days. */
  lastDidAt?: string | null;
};

export type DailyWorkAssignmentConflict = {
  code: "assignment_conflict";
  assignmentVersion: number;
  assignee: DailyWorkAssignee | null;
  priority: 0 | 1 | 2;
  priorityOverride: DailyWorkPriorityOverride | null;
};

export type DailyWorkAuditHistoryEntry = {
  eventName: string;
  actorName: string | null;
  at: string;
  payload: Record<string, unknown>;
};

/** Maximum `branchIds` accepted on `GET /dashboard/work?scope=branches`. */
export const DAILY_WORK_SCOPE_BRANCH_IDS_MAX = 50;

/** Per-branch row cap when merging overview snapshots (override in tests via service opts). */
export const DEFAULT_DAILY_WORK_SNAPSHOT_CAP = 10_000;

export type DailyWorkResponse = {
  items: DailyWorkItem[];
  /** Full merged rows loaded for this request; when `truncated` is true this is a lower bound, not the DB total. */
  total: number;
  page: number;
  pageSize: number;
  counts: Record<WorkFilter, number>;
  categories: Partial<Record<WorkCategory, number>>;
  asOf: string;
  timezone: string;
  branchName: string;
  /** The branch is live on desktop POS (fallback included), so physical steps are counter work. */
  counterLive: boolean;
  /** W11 #145: how many tasks the viewer has snoozed here, left out of everything above. */
  snoozed?: number;
  /** Non-overdue tasks whose deadline falls on the current branch business day. */
  dueToday?: number;
  /** Set when `GET /dashboard/work?scope=branches` returns the multi-branch overview. */
  scope?: "branches";
  /** Per-branch table counts and load status in overview mode. */
  branches?: DailyWorkBranchSummary[];
  /** Branches where the user has a role that is too low to include in the overview. */
  notIncluded?: DailyWorkNotIncludedBranch[];
  /**
   * True when the per-branch snapshot cap left fewer rows than `counts[filter]`.
   * Failed branches use `branches[].status: "error"` and are omitted from totals —
   * that is not truncation. When true, treat `total` as a lower bound.
   */
  truncated?: boolean;
};

export type DailyWorkBranchSummary = {
  branchId: string;
  branchName: string;
  timezone: string | null;
  counterLive: boolean;
  counts: Record<WorkFilter, number>;
  earliestDueAt: string | null;
  asOf: string;
  status: "ok" | "error";
  /** True when this branch's snapshot cap left fewer rows than `counts[filter]` (not `status: "error"`). */
  truncated: boolean;
};

export type DailyWorkNotIncludedBranch = {
  branchId: string;
  branchName: string;
  role: string;
  reason: string;
};

export type DailyWorkScope = "branches";

export type DashboardSalesMetrics = {
  scope: "personal" | "branch";
  timezone: string;
  todayKey: string;
  today: { total: number; count: number; units: number };
  yesterday: { total: number; count: number; units: number };
  month: { total: number; count: number };
  hourly: Array<{ hour: number; total: number; count: number; units: number }>;
  trend: Array<{ label: string; value: number }>;
  payments: Array<{ method: string; value: number }>;
  products: Array<{ id: string; name: string; sku: string; qty: number }>;
  staff: Array<{
    id: string;
    name: string;
    sales: number;
    transactions: number;
  }>;
  holds: { count: number; value: number; pharmacist: number };
  refunds: { count: number; total: number };
  /**
   * Phone Today (phase 2): the branch's sales targets for this month (Settings > Branches), the
   * daily one being the month's spread over its days. `null` on a personal (cashier) answer;
   * left out by older APIs. Measured against `today.total` and `month.total`.
   */
  targets?: SalesTargets | null;
};

/** A branch's sales targets: `null` where the branch has none for the month. */
export type SalesTargets = { daily: number | null; monthly: number | null };

export type DashboardStockMetrics = {
  low: number;
  out: number;
  controlledLow: number;
  controlledNearExpiry: number;
  controlledAttention: number;
};

/**
 * W11 #145: the stage a task is at, for the Stage filter. Shared so the cross-branch overview can
 * filter on the server with the same rule the web shows.
 */
export const DAILY_WORK_TASK_STAGES = [
  "blocked",
  "recovery",
  "needs_preparation",
  "pending_decision",
  "ready",
] as const;
export type DailyWorkTaskStage = (typeof DAILY_WORK_TASK_STAGES)[number];

const RECOVERY_STAGE_KINDS: readonly string[] = [
  ...SALES_RECOVERY_DAILY_WORK_KINDS,
  "offline_stock_case.review",
  "offline_journal.review",
  "offline_permission.renew",
];

export function dailyWorkTaskStage(
  item: Pick<DailyWorkItem, "blocked" | "kind" | "status" | "approval">,
): DailyWorkTaskStage {
  if (item.blocked) return "blocked";
  if (RECOVERY_STAGE_KINDS.includes(item.kind)) return "recovery";
  if (
    item.kind.endsWith(".draft") ||
    item.kind.endsWith(".prepare") ||
    item.status.includes("draft") ||
    item.status.includes("prepare")
  ) {
    return "needs_preparation";
  }
  if (item.approval || item.kind.endsWith(".approve")) return "pending_decision";
  return "ready";
}

/** W11 #145: the Urgency filter's buckets. */
export const DAILY_WORK_URGENCIES = ["overdue", "due_today", "urgent", "later"] as const;
export type DailyWorkUrgency = (typeof DAILY_WORK_URGENCIES)[number];

/** Which urgency bucket a task falls in, with "today" in the branch's time zone. */
export function dailyWorkUrgency(
  item: Pick<DailyWorkItem, "overdue" | "priority" | "dueAt">,
  asOf: string,
  timezone: string,
): DailyWorkUrgency {
  if (item.overdue) return "overdue";
  if (item.priority === 0) return "urgent";
  if (item.dueAt) {
    const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: timezone });
    if (day(item.dueAt) === day(asOf)) return "due_today";
  }
  return "later";
}

/** Read-only evidence for the management overview. Values are in LKR and stock units. */
export type TransferOpportunity = {
  id: string;
  productId: string;
  name: string;
  receiver: { id: string; name: string };
  donor: { id: string; name: string };
  shortage: number;
  surplus: number;
  quantity: number;
  protectedUnits: number;
  available: number;
  pack: number;
};
export type ManagementInsights = {
  profit: {
    revenue: number;
    cost: number;
    grossProfit: number;
    margin: number | null;
  };
  payments: { methods: { method: string; amount: number }[]; pending: number };
  supplierDue: {
    outstanding: number;
    suppliers: number;
    overdue: number;
    nextSevenDays: number;
    later: number;
  };
  redistribution: { suggestions: TransferOpportunity[]; excluded: number };
};
export type ManagementWidget = keyof ManagementInsights;
export type ManagementResult<K extends ManagementWidget> = {
  asOf: string;
  branches: number;
  data: ManagementInsights[K];
};

/**
 * Widget insights (Dec 20, 2026): a short, rule-based note at the bottom of a dashboard widget,
 * worked out on the server from that widget's own figures, so it always matches the numbers and
 * the widget's scope (one branch, or every branch the viewer can see). Not written by AI.
 */
export const WIDGET_INSIGHT_WIDGETS = [
  "priorities",
  "salesTrend",
  "stockHealth",
  "moneyToday",
  "branchPerformance",
  "counters",
  "deliveries",
  "approvals",
] as const;
export type WidgetInsightWidget = (typeof WIDGET_INSIGHT_WIDGETS)[number];

/** risk: act now · attention: needs looking at · info: worth knowing · good: good news. */
export type WidgetInsightTone = "risk" | "attention" | "info" | "good";

export type WidgetInsight = {
  /** Stable per rule and scope, so "Hide for today" keeps hiding it after a refresh. */
  id: string;
  tone: WidgetInsightTone;
  /** The fact, shown in bold: "9 low-stock items have no open order." */
  headline: string;
  /** Why it matters, or its size, after the headline. May be empty. */
  detail: string;
  /** The one button: a web path with the right filter on. */
  action: { label: string; href: string };
  /** "Why am I seeing this": the rule and the numbers behind it. */
  why: string;
};

export type WidgetInsightsResponse = {
  asOf: string;
  scope: "branch" | "branches";
  branches: number;
  /** Most urgent first. A widget the viewer can't see, or with nothing to act on, is left out. */
  widgets: Partial<Record<WidgetInsightWidget, WidgetInsight[]>>;
};
