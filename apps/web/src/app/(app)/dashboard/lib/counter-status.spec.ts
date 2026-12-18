import type { CounterJournalSyncView, TerminalCounterView } from "@pharmaceylon/shared";
import type { ShiftCashRow } from "../../reports/lib/types";
import {
  counterHealth,
  counterSignalFigures,
  counterStatusRows,
  shiftVariances,
  unsyncedSalesTotal,
  type CounterStatusRow,
} from "./counter-status";

const NOW = Date.parse("2026-12-07T06:00:00Z");
const MIN = 60_000;

const counter = (terminal: Partial<NonNullable<TerminalCounterView["terminal"]>> | null, isActive = true): TerminalCounterView => ({
  registerId: "r1",
  tillId: "t1",
  label: "Counter 1",
  isActive,
  hasHistory: true,
  hasOpenShift: false,
  openShift: null,
  terminal:
    terminal === null
      ? null
      : {
          terminalId: "pc1",
          label: "Front PC",
          enrollmentId: "e1",
          enrolledAt: NOW - 100 * MIN,
          lastSeenAt: NOW - MIN,
          appVersion: "1.0.0",
          hasOpenSession: true,
          offlineGrantExpiresAt: null,
          revokedKey: null,
          ...terminal,
        },
});

const journal = (overrides: Partial<CounterJournalSyncView> = {}): CounterJournalSyncView => ({
  enrollmentId: "e1",
  terminalId: "pc1",
  terminalLabel: "Front PC",
  registerId: "r1",
  current: true,
  revokedAt: null,
  retiredAt: null,
  head: { sequence: 4, acceptedAt: NOW - 30 * MIN },
  lastReceivedAt: NOW - 20 * MIN,
  stoppedAt: null,
  openStockCases: 0,
  ...overrides,
});

describe("counterHealth (W9 #71)", () => {
  it("is online while signed in and checking in", () => {
    expect(counterHealth(counter({}), journal(), NOW)).toBe("online");
  });

  it("is not heard from when signed in but silent for ten check-ins", () => {
    expect(counterHealth(counter({ lastSeenAt: NOW - 30 * MIN }), journal(), NOW)).toBe("quiet");
  });

  it("is idle with nobody signed in", () => {
    expect(counterHealth(counter({ hasOpenSession: false, lastSeenAt: NOW - 300 * MIN }), undefined, NOW)).toBe("idle");
  });

  it("is syncing while a held entry waits on the counter, stopped when one needs review", () => {
    const held = journal({ stoppedAt: { sequence: 5, outcome: "held", errorCode: "GAP", since: NOW } });
    const rejected = journal({ stoppedAt: { sequence: 5, outcome: "rejected", errorCode: "X", since: NOW } });
    expect(counterHealth(counter({}), held, NOW)).toBe("syncing");
    expect(counterHealth(counter({}), rejected, NOW)).toBe("sync_stopped");
  });

  it("names a counter with no computer or a revoked key", () => {
    expect(counterHealth(counter(null), undefined, NOW)).toBe("no_computer");
    expect(
      counterHealth(
        counter({
          enrollmentId: null,
          revokedKey: { enrollmentId: "e0", revokedAt: NOW, reason: "Lost", revokedByName: null, offlineGrantExpiresAt: null },
        }),
        undefined,
        NOW,
      ),
    ).toBe("key_revoked");
  });
});

describe("counterStatusRows", () => {
  it("joins the journal by enrollment, takes the newest sync time and skips stopped counters", () => {
    const rows = counterStatusRows(
      [counter({}), { ...counter({}, false), registerId: "r2" }],
      { timezone: "Asia/Colombo", enrollments: [journal({ openStockCases: 2 })] },
      NOW,
    );
    expect(rows).toEqual([
      expect.objectContaining({ registerId: "r1", health: "online", lastSyncAt: NOW - MIN, openStockCases: 2 }),
    ]);
  });
});

describe("unsyncedSalesTotal (W9 #71)", () => {
  it("adds up what each counter reported, as of the oldest report, and skips zero", () => {
    const rows = counterStatusRows(
      [
        counter({ unsyncedSales: { count: 2, totalMinor: 1_000, reportedAt: NOW - 5 * MIN } }),
        { ...counter({ enrollmentId: "e2", unsyncedSales: { count: 1, totalMinor: 500, reportedAt: NOW - MIN } }), registerId: "r2" },
        { ...counter({ enrollmentId: "e3", unsyncedSales: { count: 0, totalMinor: 0, reportedAt: NOW } }), registerId: "r3" },
      ],
      null,
      NOW,
    );
    expect(rows[2].unsyncedSales).toBeNull();
    expect(unsyncedSalesTotal(rows)).toEqual({ count: 3, totalMinor: 1_500, reportedAt: NOW - 5 * MIN });
  });

  it("is null when no counter reported any", () => {
    expect(unsyncedSalesTotal(counterStatusRows([counter({})], null, NOW))).toBeNull();
  });
});

describe("shiftVariances", () => {
  const shift = (id: string, varianceMinor: number | null, closedAt: string | null, status: "open" | "closed" = "closed") =>
    ({ shiftId: id, varianceMinor, closedAt, status }) as ShiftCashRow;

  it("lists closed shifts that did not balance, newest first", () => {
    const rows = [
      shift("a", -500, "2026-12-05T10:00:00Z"),
      shift("b", 0, "2026-12-06T10:00:00Z"),
      shift("c", 200, "2026-12-06T12:00:00Z"),
      shift("d", null, null, "open"),
    ];
    expect(shiftVariances(rows).map((r) => r.shiftId)).toEqual(["c", "a"]);
  });
});

describe("counterSignalFigures", () => {
  const row = (health: CounterStatusRow["health"]): CounterStatusRow => ({
    registerId: health,
    label: health,
    health,
    lastSyncAt: null,
    openStockCases: 0,
    detail: null,
    unsyncedSales: null,
  });

  it("reads like the mockup: how many are checked in, then how many are delayed", () => {
    expect(
      counterSignalFigures(
        (["online", "online", "syncing", "online", "quiet"] as const).map(row),
      ),
    ).toEqual({ checkedIn: 4, detail: "of 5 checked in · 1 delayed" });
  });

  it("names counters that need a look and leaves out nothing to report", () => {
    expect(counterSignalFigures([row("online"), row("key_revoked"), row("idle")])).toEqual({
      checkedIn: 1,
      detail: "of 3 checked in · 1 need a look",
    });
    expect(counterSignalFigures([])).toEqual({ checkedIn: 0, detail: "of 0 checked in" });
  });
});
