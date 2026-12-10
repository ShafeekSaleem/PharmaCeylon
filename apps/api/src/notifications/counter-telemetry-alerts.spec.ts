import { MAX_SNAPSHOT_AGE_AT_OUTAGE_MS, type CounterJournalSyncView } from "@pharmaceylon/shared";
import {
  COUNTER_QUIET_AFTER_MS,
  PERMISSION_EXPIRING_NOTICE_MS,
  counterTelemetryAlerts,
  type CounterTelemetryFacts,
} from "./counter-telemetry-alerts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const facts = (over: Partial<CounterTelemetryFacts> = {}): CounterTelemetryFacts => ({
  branchName: "Colombo 03",
  now: NOW,
  counters: [],
  journals: [],
  offlineCounter: null,
  openIncidentNotes: 0,
  ...over,
});
const journal = (over: Partial<CounterJournalSyncView> = {}): CounterJournalSyncView => ({
  enrollmentId: "enr-1",
  terminalId: "t-1",
  terminalLabel: "PC-1",
  registerId: null,
  current: true,
  revokedAt: null,
  retiredAt: null,
  head: null,
  lastReceivedAt: null,
  stoppedAt: null,
  openStockCases: 0,
  ...over,
});
const offline = (over: Partial<NonNullable<CounterTelemetryFacts["offlineCounter"]>> = {}) => ({
  enrollmentId: "enr-1",
  label: "Front counter",
  signedIn: true,
  grantExpiresAt: NOW + 20 * 3_600_000,
  snapshotAt: NOW - MIN,
  ...over,
});
const types = (f: CounterTelemetryFacts) => counterTelemetryAlerts(f).map((a) => a.type);

describe("counterTelemetryAlerts", () => {
  it("raises nothing for a healthy branch", () => {
    expect(
      counterTelemetryAlerts(
        facts({
          counters: [{ enrollmentId: "enr-1", label: "Front", signedIn: true, lastSeenAt: NOW - MIN }],
          journals: [journal()],
          offlineCounter: offline(),
        }),
      ),
    ).toEqual([]);
  });

  it("flags a signed-in counter that stopped checking in, not an idle or never-seen one", () => {
    const quiet = NOW - COUNTER_QUIET_AFTER_MS - MIN;
    const alerts = counterTelemetryAlerts(
      facts({
        counters: [
          { enrollmentId: "a", label: "Front", signedIn: true, lastSeenAt: quiet },
          { enrollmentId: "b", label: "Back", signedIn: false, lastSeenAt: quiet },
          { enrollmentId: "c", label: "Old app", signedIn: true, lastSeenAt: null },
        ],
      }),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ type: "counter_offline", key: "offline:a", severity: "warning" });
    expect(alerts[0].title).toBe('Front at "Colombo 03" has gone quiet');
  });

  it("raises sync_failed for a refused or conflicting entry, not a held one", () => {
    const stopped = (outcome: "held" | "rejected" | "conflict") =>
      journal({ stoppedAt: { sequence: 7, outcome, errorCode: "STOCK", since: NOW - MIN } });
    expect(types(facts({ journals: [stopped("held")] }))).toEqual([]);
    const [rejected] = counterTelemetryAlerts(facts({ journals: [stopped("rejected")] }));
    expect(rejected).toMatchObject({
      type: "sync_failed",
      key: "sync:enr-1:7",
      severity: "critical",
      actionHref: "/inventory/offline-records",
    });
    expect(counterTelemetryAlerts(facts({ journals: [stopped("conflict")] }))[0].actionHref).toBe(
      "/settings/counters",
    );
  });

  it("sums open stock cases into one branch alert and counts incident notes", () => {
    const alerts = counterTelemetryAlerts(
      facts({
        journals: [journal({ openStockCases: 2 }), journal({ enrollmentId: "enr-2", openStockCases: 1 })],
        openIncidentNotes: 1,
      }),
    );
    expect(alerts.map((a) => [a.type, a.title])).toEqual([
      ["discrepancy_opened", '3 offline stock cases open at "Colombo 03"'],
      ["incident_note", '1 incident note to review at "Colombo 03"'],
    ]);
  });

  it("uses the owner's thresholds from Settings › Counter alerts (#365)", () => {
    const counters = [{ enrollmentId: "a", label: "Front", signedIn: true, lastSeenAt: NOW - 20 * MIN }];
    const thresholds = { quietAfterMs: 30 * MIN, permissionNoticeMs: 6 * 60 * MIN };
    // 20 minutes quiet: past the 10-minute default, short of a 30-minute setting.
    expect(counterTelemetryAlerts(facts({ counters }))).toHaveLength(1);
    expect(counterTelemetryAlerts(facts({ counters, thresholds }))).toHaveLength(0);
    // Ends in 4 hours: outside the 2-hour default, inside a 6-hour setting.
    const later = offline({ grantExpiresAt: NOW + 4 * 60 * MIN });
    expect(counterTelemetryAlerts(facts({ offlineCounter: later }))).toHaveLength(0);
    expect(counterTelemetryAlerts(facts({ offlineCounter: later, thresholds }))[0]).toMatchObject({
      type: "permission_expiring",
    });
  });

  it("warns before the offline permission ends, and after only while someone is signed in", () => {
    const soon = offline({ grantExpiresAt: NOW + PERMISSION_EXPIRING_NOTICE_MS - MIN });
    expect(counterTelemetryAlerts(facts({ offlineCounter: soon }))[0]).toMatchObject({
      type: "permission_expiring",
      severity: "warning",
    });
    const ended = offline({ grantExpiresAt: NOW - MIN });
    expect(counterTelemetryAlerts(facts({ offlineCounter: ended }))[0]).toMatchObject({
      type: "permission_expiring",
      severity: "critical",
    });
    expect(
      types(facts({ offlineCounter: { ...ended, signedIn: false, snapshotAt: null } })),
    ).toEqual([]);
  });

  it("flags a stale or missing snapshot only while the offline counter is in use", () => {
    const stale = offline({ snapshotAt: NOW - MAX_SNAPSHOT_AGE_AT_OUTAGE_MS - MIN });
    expect(types(facts({ offlineCounter: stale }))).toEqual(["snapshot_stale"]);
    expect(types(facts({ offlineCounter: offline({ snapshotAt: null }) }))).toEqual(["snapshot_stale"]);
    expect(types(facts({ offlineCounter: { ...stale, signedIn: false } }))).toEqual([]);
  });
});
