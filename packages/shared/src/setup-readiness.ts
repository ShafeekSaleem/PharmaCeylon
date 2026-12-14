import type { DailyWorkKind } from "./dashboard";

/** W8 #70: task keys returned by `GET /api/v1/setup/readiness`. */
export type ReadinessTaskKey =
  | "business_branch"
  | "products"
  | "opening_inventory"
  | "sales_settings"
  /** Web-POS checkout confirmation (`not_live` branches only). */
  | "checkout"
  /** Desktop live: enrolled register with an active device key. */
  | "enroll_counter"
  /** Desktop live checklist: staff preparation at the counter (`optional: true`, does not gate sales). */
  | "prepare_staff"
  /** Desktop live optional: branch offline-terminal nomination chosen. */
  | "choose_offline_counter"
  /** OB1 A3: NMRA licence and responsible pharmacist on the branch (optional). */
  | "licence_pharmacist"
  /** OB1 B4: everyone who works here is invited and has accepted, or the owner works alone. */
  | "invite_team"
  /** OB1 C: suppliers and customers brought over from another system (optional). */
  | "import_suppliers"
  | "import_customers"
  /** OB1 C4: the branch's quick keys, from starter suggestions (optional). */
  | "quick_keys";

/**
 * OB1 A3: the five stages of Get started, in order. Every task belongs to one, so the hub can
 * group them and show progress per stage without knowing the tasks themselves.
 */
export const READINESS_STAGES = [
  "pharmacy",
  "stock",
  "counters",
  "team",
  "go_live",
] as const;
export type ReadinessStage = (typeof READINESS_STAGES)[number];
export const READINESS_STAGE_LABELS: Readonly<Record<ReadinessStage, string>> =
  {
    pharmacy: "Your pharmacy",
    stock: "Your stock",
    counters: "Your counters",
    team: "Your team",
    go_live: "Go live",
  };

/** Who a task is for. The owner sees every task; other roles see only their own (B5). */
export type ReadinessRole = "owner" | "manager" | "pharmacist" | "cashier";

/** What finishing a task unlocks. `selling` tasks gate `readyForSales`; `go_live` tasks are
 * checked on the go-live screen; `none` tasks are advice. */
export type ReadinessGate = "selling" | "go_live" | "none";

export type ReadinessTaskDefinition = Readonly<{
  key: ReadinessTaskKey;
  stage: ReadinessStage;
  roles: ReadonlyArray<ReadinessRole>;
  gates: ReadinessGate;
}>;

/**
 * OB1 A3: the one list of readiness tasks with their stage, roles and what they gate. Another
 * epic adds a task by adding its key and a row here, and a task source on the API (see
 * `READINESS_TASK_SOURCES`); Get started reads both and needs no change.
 */
export const READINESS_TASKS: Readonly<
  Record<ReadinessTaskKey, ReadinessTaskDefinition>
> = {
  business_branch: {
    key: "business_branch",
    stage: "pharmacy",
    roles: ["owner"],
    gates: "selling",
  },
  licence_pharmacist: {
    key: "licence_pharmacist",
    stage: "pharmacy",
    roles: ["owner", "manager"],
    gates: "go_live",
  },
  products: {
    key: "products",
    stage: "stock",
    roles: ["owner", "manager"],
    gates: "selling",
  },
  opening_inventory: {
    key: "opening_inventory",
    stage: "stock",
    roles: ["owner", "manager"],
    gates: "selling",
  },
  sales_settings: {
    key: "sales_settings",
    stage: "pharmacy",
    roles: ["owner"],
    gates: "selling",
  },
  checkout: {
    key: "checkout",
    stage: "counters",
    roles: ["owner"],
    gates: "selling",
  },
  enroll_counter: {
    key: "enroll_counter",
    stage: "counters",
    roles: ["owner", "manager"],
    gates: "selling",
  },
  choose_offline_counter: {
    key: "choose_offline_counter",
    stage: "counters",
    roles: ["owner", "manager"],
    gates: "none",
  },
  import_suppliers: {
    key: "import_suppliers",
    stage: "stock",
    roles: ["owner", "manager"],
    gates: "none",
  },
  import_customers: {
    key: "import_customers",
    stage: "stock",
    roles: ["owner", "manager"],
    gates: "none",
  },
  quick_keys: {
    key: "quick_keys",
    stage: "counters",
    roles: ["owner", "manager"],
    gates: "none",
  },
  invite_team: {
    key: "invite_team",
    stage: "team",
    roles: ["owner"],
    gates: "selling",
  },
  prepare_staff: {
    key: "prepare_staff",
    stage: "team",
    roles: ["owner", "manager", "pharmacist", "cashier"],
    gates: "go_live",
  },
};

/** Tasks in stage order, keeping the given order inside a stage. */
export function orderReadinessTasks<T extends { key: ReadinessTaskKey }>(
  tasks: readonly T[],
): T[] {
  const rank = (task: T) =>
    READINESS_STAGES.indexOf(READINESS_TASKS[task.key]?.stage ?? "go_live");
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => rank(a.task) - rank(b.task) || a.index - b.index)
    .map(({ task }) => task);
}

export type ReadinessStageProgress = Readonly<{
  key: ReadinessStage;
  label: string;
  /** Required tasks done / required tasks in the stage. Optional tasks are not counted. */
  completed: number;
  total: number;
  complete: boolean;
}>;

export type ReadinessTaskFact = Readonly<{
  label: string;
  value: string;
  ok?: boolean;
}>;

export type SetupReadinessTask = Readonly<{
  key: ReadinessTaskKey;
  title: string;
  description: string;
  complete: boolean;
  available: boolean;
  href: string;
  facts?: ReadonlyArray<ReadinessTaskFact>;
  /** Optional steps are listed but never gate `readyForSales` or journey completion. */
  optional?: boolean;
  /** OB1 A3: which Get started stage the task sits in, who it is for and what it gates. */
  stage?: ReadinessStage;
  roles?: ReadonlyArray<ReadinessRole>;
  gates?: ReadinessGate;
}>;

export type SetupReadiness = Readonly<{
  journeyEnabled: boolean;
  readyForSales: boolean;
  completedCount: number;
  totalCount: number;
  percent: number;
  tenant: { id: string; name: string; hasLogo: boolean };
  branch: {
    id: string;
    name: string;
    code: string;
    setupMode: string;
    desktopPosLive?: boolean;
    plannedCounterCount?: number;
  };
  /** Summary facts for desktop live branches; kept for backward compatibility with older web builds. */
  desktopSetup?: {
    enrolledCounters: number;
    staffPrepared: boolean;
    testReceipt: boolean;
    offlineCounterChosen: boolean;
  };
  tasks: ReadonlyArray<SetupReadinessTask>;
  /** OB1 A3: progress per Get started stage, in order. */
  stages?: ReadonlyArray<ReadinessStageProgress>;
  optional: {
    teamInvited: boolean;
    logoAdded: boolean;
    catalogOrganized: boolean;
    catalogCoverage: {
      ranged: number;
      categorized: number;
      unplaced: number;
      percent: number;
    };
  };
  nextTask: ReadinessTaskKey | null;
}>;

export const SETUP_READINESS_DESKTOP_TASKS = {
  enroll_counter: {
    title: "Install PharmaCeylon POS and enroll your first counter",
    description:
      "Download the desktop app on a counter computer and finish enrollment with a code from Settings → Counters.",
    href: "/settings/counters",
  },
  prepare_staff: {
    title: "Prepare staff for the counter",
    description:
      "Each seller signs in on an enrolled counter while online and enters their PIN there.",
    href: "/get-started/team",
    optional: true as const,
  },
  choose_offline_counter: {
    title: "Choose an offline counter — optional",
    description:
      "Nominate which counter may sell offline when the connection drops.",
    href: "/settings/offline-selling",
    optional: true as const,
  },
} as const;

/**
 * The Daily work kind for each required readiness task (W11 #145). Optional tasks have none:
 * `prepare_staff` and `choose_offline_counter` never gate selling, so they are not queue work.
 */
export const SETUP_TASK_DAILY_WORK_KIND: Readonly<
  Partial<Record<ReadinessTaskKey, DailyWorkKind>>
> = {
  business_branch: "setup.business_branch",
  products: "setup.products",
  opening_inventory: "setup.opening_inventory",
  sales_settings: "setup.sales_settings",
  enroll_counter: "setup.enroll_counter",
  checkout: "setup.checkout",
  invite_team: "setup.invite_team",
};

/** Progress per stage for a list of tasks; stages with no tasks are still listed. */
export function readinessStageProgress(
  tasks: readonly Pick<SetupReadinessTask, "key" | "complete" | "optional">[],
): ReadinessStageProgress[] {
  return READINESS_STAGES.map((stage) => {
    const required = tasks.filter(
      (task) => !task.optional && READINESS_TASKS[task.key]?.stage === stage,
    );
    const completed = required.filter((task) => task.complete).length;
    return {
      key: stage,
      label: READINESS_STAGE_LABELS[stage],
      completed,
      total: required.length,
      complete: completed === required.length,
    };
  });
}
