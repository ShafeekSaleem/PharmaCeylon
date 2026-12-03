/**
 * W5 #67 (D-W3): a stock count as the counter reads it from `GET /stocktakes/:id`, to open it,
 * enter lines and submit it. The server's response carries more; these are the fields the counter
 * relies on. `systemQty` is null while a blind count is being counted, and a line's count entries
 * say who entered each figure and when.
 */
export const COUNTER_COUNT_STATUSES = ["draft", "scheduled", "counting", "posted"] as const;
export type CounterCountStatus = (typeof COUNTER_COUNT_STATUSES)[number];

/** Opened at the counter; a draft or scheduled count waits to be opened. */
export const STARTABLE_COUNT_STATUSES: readonly string[] = ["draft", "scheduled"];

export type CounterCountEntry = Readonly<{
  id: string;
  countedQty: number;
  isRecount: boolean;
  countedAt: string;
  counter: Readonly<{ id: string; fullName: string | null }>;
}>;

export type CounterCountLine = Readonly<{
  id: string;
  batchId: string;
  /** Null while the count is blind. */
  systemQty: number | null;
  countedQty: number | null;
  countStatus: string;
  condition: string;
  note: string | null;
  product: Readonly<{ id: string; sku: string; name: string }>;
  batch: Readonly<{ id: string; batchNo: string; expiryDate: string }>;
  countEntries: ReadonlyArray<CounterCountEntry>;
}>;

export type CounterCount = Readonly<{
  id: string;
  stocktakeNumber: string;
  status: string;
  blindCount: boolean;
  title: string | null;
  areaLabel: string | null;
  scheduledFor: string | null;
  startedAt: string | null;
  postedAt: string | null;
  counter: Readonly<{ id: string; fullName: string | null }> | null;
  assignments: ReadonlyArray<Readonly<{ id: string; areaLabel: string | null; user: Readonly<{ id: string; fullName: string | null }> }>>;
  lines: ReadonlyArray<CounterCountLine>;
}>;

/** What the counter can do with a count, from its status. */
export function counterCountStep(status: string): "start" | "count" | "complete" | null {
  if (STARTABLE_COUNT_STATUSES.includes(status)) return "start";
  if (status === "counting") return "count";
  // Legacy: a count posted before posting completed it.
  if (status === "posted") return "complete";
  return null;
}
