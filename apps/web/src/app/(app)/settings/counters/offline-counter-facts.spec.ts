import type { OfflineCounterCardView } from "@pharmaceylon/shared";
import {
  healthSource,
  managerActionsText,
  offlineCounterFacts,
  pinChangedWarning,
  staffStateText,
} from "./offline-counter-facts";

type Card = NonNullable<OfflineCounterCardView["counter"]>;
const ZONE = "Asia/Colombo";
const now = new Date(Date.UTC(2026, 11, 2, 6, 0)); // 11:30 in Colombo
const ago = (min: number) => now.getTime() - min * 60_000;
const GB = 1024 ** 3;

const health = {
  freeDiskBytes: 5 * GB,
  clock: { trusted: true as const, anchoredAt: ago(2) },
  lastBackupAt: ago(60),
  backupFailures: 0,
  undeliveredSupportRecords: 0,
  unresolvedCardPayments: 0,
  reportedAt: ago(1),
};
const card = (over: Partial<Card> = {}): Card => ({
  registerId: "r",
  counterLabel: "Front counter",
  terminalId: "t",
  computerLabel: "FRONT-PC",
  enrollmentId: "e",
  disabled: false,
  grant: {
    version: 3,
    issuedAt: ago(30),
    expiresAt: ago(-600),
    externalCardAllowed: false,
  },
  snapshotGeneratedAt: ago(5),
  maxSnapshotAgeAtOutageMs: 15 * 60_000,
  staff: [],
  health,
  ...over,
});
const byId = (c: Card) =>
  Object.fromEntries(offlineCounterFacts(c, ZONE, now).map((r) => [r.id, r]));

describe("offline counter facts (W6 #68 Phase C)", () => {
  it("is all clear for a healthy counter, times on the branch's clock", () => {
    const rows = byId(card());
    expect(Object.values(rows).every((r) => r.tone === "ok")).toBe(true);
    expect(rows.grant!.value).toBe(
      "Valid until 21:30. Renewed by itself while someone is signed in there online.",
    );
    expect(rows.snapshot!.value).toBe("Saved 11:25.");
    expect(rows.disk!.value).toBe("5.0 GB free.");
  });

  it("fails an expired permission and warns about a missing one", () => {
    expect(
      byId(
        card({
          grant: {
            version: 1,
            issuedAt: ago(1500),
            expiresAt: ago(60),
            externalCardAllowed: false,
          },
        }),
      ).grant,
    ).toMatchObject({
      tone: "failed",
      value: expect.stringMatching(/^Ended 10:30\./),
    });
    expect(byId(card({ grant: null })).grant!.tone).toBe("warning");
  });

  it("warns when the stock snapshot is too old to start selling offline", () => {
    expect(byId(card({ snapshotGeneratedAt: ago(16) })).snapshot).toMatchObject(
      {
        tone: "warning",
        value: expect.stringMatching(/Too old to start selling offline/),
      },
    );
  });

  it("judges disk space by the counter's own thresholds", () => {
    const disk = (bytes: number | null) =>
      byId(card({ health: { ...health, freeDiskBytes: bytes } })).disk!;
    expect(disk(700 * 1024 ** 2)).toMatchObject({
      tone: "warning",
      value: "Only 700 MB free. Free up space before it fills.",
    });
    expect(disk(100 * 1024 ** 2).tone).toBe("failed");
    expect(disk(null)).toMatchObject({
      tone: "warning",
      value: "Windows couldn't say.",
    });
  });

  it("explains an untrusted clock and failing backups", () => {
    const rows = byId(
      card({
        health: {
          ...health,
          clock: { trusted: false, reason: "NEW_BOOT" },
          backupFailures: 2,
        },
      }),
    );
    expect(rows.clock).toMatchObject({
      tone: "warning",
      value: expect.stringMatching(/^Windows restarted/),
    });
    expect(rows.backups).toMatchObject({
      tone: "failed",
      value:
        "The last 2 backups failed; the newest good one is from 10:30. Contact support.",
    });
  });

  it("counts what hasn't reached the server", () => {
    expect(
      byId(
        card({
          health: {
            ...health,
            undeliveredSupportRecords: 1,
            unresolvedCardPayments: 2,
          },
        }),
      ).records,
    ).toMatchObject({
      tone: "warning",
      value:
        "1 note or card record not on the server yet; 2 card payments not settled. They go up by themselves while it is online.",
    });
  });

  it("shows only the server's facts before the counter has reported, and says why", () => {
    const c = card({ health: null });
    expect(offlineCounterFacts(c, ZONE, now).map((r) => r.id)).toEqual([
      "grant",
      "snapshot",
    ]);
    expect(healthSource(c, ZONE, now)).toMatch(/hasn't reported/);
    expect(healthSource(card(), ZONE, now)).toBe(
      "Disk, time, backups and records as the counter reported them just now.",
    );
  });

  it("never promises renewal for a revoked or retired computer (#282's wording)", () => {
    const running = byId(card({ disabled: true }));
    expect(running.grant).toMatchObject({
      tone: "failed",
      value:
        "Key revoked, so it can't renew. If the computer is still running, it may keep selling offline until 21:30: the server can't reach it to stop it sooner.",
    });
    expect(running.snapshot).toMatchObject({
      tone: "muted",
      value: "Last saved 11:25. Not refreshed any more.",
    });
    const rows = offlineCounterFacts(card({ disabled: true }), ZONE, now);
    expect(rows.map((r) => r.value).join(" ")).not.toMatch(
      /[Rr]enew(ed|s) by itself|once someone signs in there online/,
    );

    expect(
      byId(
        card({
          disabled: true,
          grant: {
            version: 1,
            issuedAt: ago(1500),
            expiresAt: ago(60),
            externalCardAllowed: false,
          },
        }),
      ).grant,
    ).toMatchObject({
      tone: "muted",
      value:
        "Key revoked; its last permission ended 10:30, so it can't sell offline any more.",
    });
    expect(byId(card({ disabled: true, grant: null })).grant!.value).toBe(
      "Key revoked; it never held offline permission.",
    );
  });

  it("words staff on a disabled computer without promising sign-in", () => {
    expect(staffStateText("ready", true)).toBe(
      "Only until its permission ends",
    );
    expect(staffStateText("next_renewal", true)).toBe(
      "Won't be added: it can't renew",
    );
    expect(staffStateText("pin_changed", true)).toBe("Changed their PIN");
    expect(staffStateText("ready")).toBe("Can sign in offline");
  });

  it("words manager actions and the PIN-change warning", () => {
    expect(managerActionsText([])).toBeNull();
    expect(
      managerActionsText([
        "acknowledge_business_hours",
        "assist_shift_handover",
      ]),
    ).toBe(
      "Offline, can also acknowledge selling outside hours and close someone else's shift.",
    );
    expect(pinChangedWarning("Nimal", "Front counter")).toBe(
      "Nimal can't sign in offline on Front counter until they sign in there once online.",
    );
  });
});
