/**
 * Phone plan Phase 3 item 2: cash by counter and shift (`GET /owner/cash`), read only. Money in
 * LKR. Closing and counting a drawer stays at the counter (D6).
 */
export type OwnerCashShift = {
  shiftId: string;
  shiftNumber: string;
  staffName: string | null;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  /** What the drawer should hold: at close, the server's figure then; while open, so far. */
  expectedCash: number;
  /** Counted at close; null while open. */
  countedCash: number | null;
  /** Counted − expected; negative is short. Null while open. */
  difference: number | null;
  note: string | null;
  /** A manager closed it for someone who wasn't there. */
  assisted: boolean;
};

export type OwnerCashCounter = {
  counterId: string;
  counterName: string;
  shifts: OwnerCashShift[];
};

export type OwnerCashBranch = {
  branchId: string;
  name: string;
  counters: OwnerCashCounter[];
  totals: { expected: number; counted: number; short: number; over: number; openShifts: number };
};

export type OwnerCashByCounter = {
  dateKey: string;
  asOf: string;
  branches: OwnerCashBranch[];
};
