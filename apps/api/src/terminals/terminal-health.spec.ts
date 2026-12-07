import { BadRequestException } from "@nestjs/common";
import { parseHealthReport } from "./terminal-health";

const now = Date.UTC(2026, 11, 2, 6, 0);
const good = {
  freeDiskBytes: 5 * 1024 ** 3,
  clock: { trusted: true, anchoredAt: now - 60_000 },
  lastBackupAt: now - 3_600_000,
  backupFailures: 0,
  undeliveredSupportRecords: 2,
  unresolvedCardPayments: 1,
};

describe("parseHealthReport (W6 #68 Phase C)", () => {
  it("keeps a well-formed report as it is", () => {
    expect(parseHealthReport(good, now)).toEqual(good);
    expect(
      parseHealthReport(
        {
          ...good,
          freeDiskBytes: null,
          lastBackupAt: null,
          clock: { trusted: false, reason: "NEW_BOOT" },
        },
        now,
      ),
    ).toMatchObject({
      freeDiskBytes: null,
      lastBackupAt: null,
      clock: { trusted: false, reason: "NEW_BOOT" },
    });
  });

  it("keeps the unsent offline sales a newer desktop reports (W9 #71)", () => {
    const report = { ...good, unsyncedSales: { count: 4, totalMinor: 98_050 } };
    expect(parseHealthReport(report, now)).toEqual(report);
    expect(parseHealthReport(good, now)).not.toHaveProperty("unsyncedSales");
  });

  it.each([
    ["an extra key", { ...good, note: "hi" }],
    ["unsent sales with an extra key", { ...good, unsyncedSales: { count: 1, totalMinor: 1, note: "x" } }],
    ["a fractional unsent total", { ...good, unsyncedSales: { count: 1, totalMinor: 10.5 } }],
    ["a negative unsent count", { ...good, unsyncedSales: { count: -1, totalMinor: 0 } }],
    [
      "an extra clock key",
      { ...good, clock: { trusted: true, anchoredAt: now, reason: "x" } },
    ],
    [
      "an unknown clock reason",
      { ...good, clock: { trusted: false, reason: "WHATEVER" } },
    ],
    ["a clock that is neither", { ...good, clock: { trusted: "yes" } }],
    ["negative disk", { ...good, freeDiskBytes: -1 }],
    ["fractional counts", { ...good, backupFailures: 1.5 }],
    ["a huge count", { ...good, undeliveredSupportRecords: 10_000_000 }],
    [
      "a time far in the future",
      { ...good, lastBackupAt: now + 3 * 86_400_000 },
    ],
    [
      "a time decades ago",
      { ...good, clock: { trusted: true, anchoredAt: 0 } },
    ],
    ["not an object", "healthy"],
  ])("refuses %s", (_name, raw) => {
    expect(() => parseHealthReport(raw, now)).toThrow(BadRequestException);
  });
});
