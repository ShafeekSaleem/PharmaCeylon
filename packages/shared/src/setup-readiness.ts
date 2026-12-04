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
  | "choose_offline_counter";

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
    href: "/users",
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
};
