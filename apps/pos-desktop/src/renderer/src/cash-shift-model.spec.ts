import { describe, expect, it } from "@jest/globals";
import type { LocalShift, ShiftSummary } from "../../shared/ipc-contract";
import { closeNeedsNote, expectedCashLines, saleTimes } from "./cash-shift-model";
import { time } from "./format";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const summary = (over: Partial<ShiftSummary> = {}): ShiftSummary => ({
  openingCashMinor: 500_000,
  cashTakenMinor: 120_000,
  changeGivenMinor: 20_000,
  cashRefundsMinor: 0,
  cashPaidOutMinor: 0,
  cashPaidInMinor: 0,
  expectedCashMinor: 600_000,
  saleCount: 1,
  salesTotalMinor: 100_000,
  firstSaleAt: "2026-11-04T04:10:00.000Z",
  lastSaleAt: "2026-11-04T04:10:00.000Z",
  takingsByMethod: [{ method: "cash", saleCount: 1, takenMinor: 100_000, refundedMinor: 0 }],
  takingsByHour: [],
  refunds: [],
  cashMovements: [],
  ...over,
});

const shift = (over: Partial<LocalShift> = {}): LocalShift => ({
  workSessionId: uuid(1),
  shiftNumber: "S-0001",
  staffUserId: uuid(2),
  staffName: "Ishara Perera",
  openedAt: "2026-11-04T02:30:00.000Z",
  openingCashMinor: 500_000,
  openingCount: [],
  status: "open",
  sync: "synced",
  error: null,
  expectedCashMinor: 600_000,
  closedAt: null,
  closedByName: null,
  closingCashCountMinor: null,
  serverExpectedCashMinor: null,
  varianceMinor: null,
  varianceNote: null,
  assistanceReason: null,
  needsManagerPin: false,
  summary: summary(),
  summaryAt: null,
  ...over,
});

const total = (s: LocalShift) => expectedCashLines(s).reduce((n, line) => n + line.amountMinor, 0);

describe("saleTimes", () => {
  it("shows one time for one sale, and a range for several", () => {
    const a = "2026-11-04T04:10:00.000Z";
    const b = "2026-11-04T09:45:00.000Z";
    expect(saleTimes(a, a, 1)).toBe(time(new Date(a)));
    expect(saleTimes(a, b, 1)).toBe(time(new Date(b)));
    expect(saleTimes(a, a, 3)).toBe(time(new Date(a)));
    expect(saleTimes(a, b, 3)).toBe(`${time(new Date(a))} to ${time(new Date(b))}`);
    expect(saleTimes(null, b, 3)).toBeNull();
  });
});

describe("expectedCashLines", () => {
  it("adds up to the expected cash, with no refunds or pay-outs said once as none", () => {
    const lines = expectedCashLines(shift());
    expect(lines.map((l) => [l.label, l.amountMinor, l.kind])).toEqual([
      ["Opening count", 500_000, "start"],
      ["Cash sales", 100_000, "in"],
      ["Refunds and pay-outs", 0, "none"],
    ]);
    expect(lines[1]!.detail).toBe(`1 sale, change given · ${time(new Date("2026-11-04T04:10:00.000Z"))}`);
    expect(total(shift())).toBe(600_000);
  });

  it("lists each cash refund, cash in and pay-out, and leaves card refunds out", () => {
    const s = shift({
      expectedCashMinor: 560_000,
      summary: summary({
        expectedCashMinor: 560_000,
        refunds: [
          {
            goodsReturnId: uuid(10),
            returnNumber: "R-0001",
            invoiceNo: null,
            amountMinor: 15_000,
            paidBack: [{ method: "cash", amountMinor: 15_000 }],
            items: [{ name: "Panadol", qty: 1, disposition: "quarantine" }],
            processedBy: { id: uuid(2), fullName: "Ishara Perera" },
            at: "2026-11-04T05:00:00.000Z",
          },
          {
            goodsReturnId: uuid(11),
            returnNumber: "R-0002",
            invoiceNo: null,
            amountMinor: 9_000,
            paidBack: [{ method: "card", amountMinor: 9_000 }],
            items: [],
            processedBy: null,
            at: "2026-11-04T05:30:00.000Z",
          },
        ],
        cashMovements: [
          {
            id: uuid(20),
            direction: "in",
            amountMinor: 5_000,
            reason: "Float top-up",
            referenceType: null,
            at: "2026-11-04T03:00:00.000Z",
            recordedBy: null,
          },
          {
            id: uuid(21),
            direction: "out",
            amountMinor: 30_000,
            reason: "Supplier payout · PO-1",
            referenceType: "supplier_payment",
            at: "2026-11-04T06:00:00.000Z",
            recordedBy: null,
          },
        ],
      }),
    });
    const lines = expectedCashLines(s);
    expect(lines.map((l) => l.label)).toEqual([
      "Opening count",
      "Cash sales",
      "Float top-up",
      "Cash refund · R-0001",
      "Supplier payout · PO-1",
    ]);
    expect(lines[3]!.detail).toContain("held for inspection");
    expect(total(s)).toBe(560_000);
  });

  it("names sales saved on this counter that the server's figures don't have yet", () => {
    const s = shift({ expectedCashMinor: 645_000 });
    const lines = expectedCashLines(s);
    expect(lines.at(-1)).toMatchObject({
      label: "Saved on this counter, not yet on the server",
      amountMinor: 45_000,
      kind: "in",
    });
    expect(total(s)).toBe(645_000);
  });

  it("before the server answers, shows the opening count and the rest as one line", () => {
    const s = shift({ summary: null, expectedCashMinor: 520_000 });
    expect(expectedCashLines(s).map((l) => [l.label, l.amountMinor])).toEqual([
      ["Opening count", 500_000],
      ["Sales, refunds and pay-outs", 20_000],
    ]);
  });
});

describe("closeNeedsNote", () => {
  it("asks for a note only when the count is off", () => {
    expect(closeNeedsNote(null)).toBe(false);
    expect(closeNeedsNote(0)).toBe(false);
    expect(closeNeedsNote(-500)).toBe(true);
    expect(closeNeedsNote(200)).toBe(true);
  });
});
