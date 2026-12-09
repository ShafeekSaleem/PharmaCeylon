/**
 * The real Cash & shift page on fixture answers, for screenshot captures (UI1 #205). Not shipped in
 * the Electron app — built only into screenshot.html. `?page=cash&state=close|long|open`:
 * closing a normal shift, closing one left open too long, and opening a shift after the last close.
 * `state=journey` is the normal close, recording every close sent in `window.__journey`, for the
 * keyboard-only shift close test (scripts/keyboard-return-close.mjs).
 */
import type { LocalShift, ShiftState, ShiftSummary } from "../../shared/ipc-contract";

export type CashShotState = "close" | "long" | "open" | "journey";

export function cashShotState(search: string): CashShotState | null {
  const params = new URLSearchParams(search);
  if (params.get("page") !== "cash") return null;
  const state = params.get("state");
  return state === "long" || state === "open" || state === "journey" ? state : "close";
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const person = { id: id(1), fullName: "Sachini Rathnayake" };

function summary(openedHoursAgo: number): ShiftSummary {
  return {
    openingCashMinor: 500_000,
    cashTakenMinor: 2_160_000,
    changeGivenMinor: 145_000,
    cashRefundsMinor: 32_000,
    cashPaidOutMinor: 150_000,
    cashPaidInMinor: 0,
    expectedCashMinor: 2_333_000,
    saleCount: 38,
    salesTotalMinor: 3_412_500,
    firstSaleAt: ago(openedHoursAgo - 0.2),
    lastSaleAt: ago(0.3),
    takingsByMethod: [
      {
        method: "cash",
        saleCount: 27,
        takenMinor: 2_015_000,
        refundedMinor: 32_000,
      },
      { method: "card", saleCount: 9, takenMinor: 1_180_000, refundedMinor: 0 },
      {
        method: "mobile_wallet",
        saleCount: 2,
        takenMinor: 217_500,
        refundedMinor: 0,
      },
    ],
    takingsByHour: [],
    refunds: [
      {
        goodsReturnId: id(70),
        returnNumber: "R-0031",
        invoiceNo: "INV-2211",
        amountMinor: 32_000,
        paidBack: [{ method: "cash", amountMinor: 32_000 }],
        items: [{ name: "Vitamin C 500mg Tablets", qty: 1, disposition: "shelf" }],
        processedBy: person,
        at: ago(2),
      },
    ],
    cashMovements: [
      {
        id: id(80),
        direction: "out",
        amountMinor: 150_000,
        reason: "Supplier payout · Hemas",
        referenceType: "supplier_payment",
        at: ago(3),
        recordedBy: person,
      },
    ],
  };
}

function current(openedHoursAgo: number): LocalShift {
  return {
    workSessionId: id(10),
    shiftNumber: "S-0412",
    staffUserId: id(1),
    staffName: "Sachini Rathnayake",
    openedAt: ago(openedHoursAgo),
    openingCashMinor: 500_000,
    openingCount: [{ denominationMinor: 100_000, count: 5 }],
    status: "open",
    sync: "synced",
    error: null,
    expectedCashMinor: 2_333_000,
    closedAt: null,
    closedByName: null,
    closingCashCountMinor: null,
    serverExpectedCashMinor: null,
    varianceMinor: null,
    varianceNote: null,
    assistanceReason: null,
    needsManagerPin: false,
    summary: summary(openedHoursAgo),
    summaryAt: ago(0.05),
  };
}

const lastClosed: LocalShift = {
  ...current(10),
  workSessionId: id(11),
  shiftNumber: "S-0411",
  staffName: "Kasun Perera",
  staffUserId: id(2),
  status: "closed",
  closedAt: ago(0.5),
  closingCashCountMinor: 2_332_500,
  serverExpectedCashMinor: 2_333_000,
  varianceMinor: -500,
  varianceNote: "Gave Rs 5 too much change",
};

export function cashShotShift(shot: CashShotState): ShiftState {
  if (shot === "open") return { current: null, lastClosed, unsynced: [] };
  return {
    current: current(shot === "long" ? 27 : 6),
    lastClosed: null,
    unsynced: [],
  };
}

export function installCashFixture() {
  const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
  const sent: Record<string, unknown[]> = {};
  (window as unknown as { __journey: typeof sent }).__journey = sent;
  const pos = {
    closeShift: (input: { count: { totalMinor: number }; varianceNote?: string }) => {
      (sent.closeShift ??= []).push(input);
      const open = current(6);
      const closed: LocalShift = {
        ...open,
        status: "closed",
        sync: "pending",
        closedAt: new Date().toISOString(),
        closedByName: open.staffName,
        closingCashCountMinor: input.count.totalMinor,
        varianceMinor: input.count.totalMinor - open.expectedCashMinor,
        varianceNote: input.varianceNote ?? null,
      };
      return ok<ShiftState>({ current: null, lastClosed: closed, unsynced: [closed] });
    },
    cashPayoutsReady: () => ok([]),
    cardAttempts: () => ok([]),
    listShifts: () => ok([]),
    printXReport: () => ok({ ok: true }),
    refreshShift: () => ok(null),
  };
  Object.defineProperty(window, "pos", {
    value: pos,
    configurable: true,
    writable: true,
  });
}
