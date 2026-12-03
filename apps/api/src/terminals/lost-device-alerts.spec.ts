import { LostDeviceAlerts } from "./lost-device-alerts.service";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchId = "00000000-0000-4000-8000-000000000002";
const enrollmentId = "00000000-0000-4000-8000-000000000003";
const now = new Date(Date.UTC(2026, 11, 2, 6, 0));

/** Raw statements the alert ran, in order: the savepoint and how it ended. */
const savepoints = (tx: ReturnType<typeof setup>["tx"]) =>
  tx.$executeRaw.mock.calls.map((call: unknown[]) =>
    (call[0] as string[]).join("?").trim(),
  );

function setup(
  expiresAt: number | null,
  counter: string | null = "Front counter",
) {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    terminalEnrollment: {
      findFirst: jest.fn().mockResolvedValue({
        terminal: {
          id: "pc-1",
          label: "FRONT-PC",
          counter: counter ? { label: counter } : null,
          retiredAt: null,
        },
        revokedAt: now,
      }),
    },
    // offlineAuthorityCutoff's newest grant expiry for the key.
    $queryRaw: jest
      .fn()
      .mockResolvedValue([
        { latest: expiresAt === null ? null : BigInt(expiresAt) },
      ]),
    branch: {
      findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }),
    },
  };
  const notifications = { notifyCounterAlert: jest.fn().mockResolvedValue(1) };
  return {
    tx,
    notifications,
    alerts: new LostDeviceAlerts(notifications as never),
  };
}

const report = (s: ReturnType<typeof setup>, reason = "Lost") =>
  s.alerts.reported(
    s.tx as never,
    tenantId,
    branchId,
    enrollmentId,
    reason,
    "actor",
    now,
  );

describe("LostDeviceAlerts (W6 #68)", () => {
  it("writes the alert in the revocation's own transaction, behind a savepoint", async () => {
    const s = setup(null);
    await report(s, "Stolen overnight");
    const [t, b, type, input, exclude, client] =
      s.notifications.notifyCounterAlert.mock.calls[0];
    expect([t, b, type, exclude]).toEqual([
      tenantId,
      branchId,
      "device_lost",
      "actor",
    ]);
    // The same transaction client: it commits with the revocation or not at all.
    expect(client).toBe(s.tx);
    expect(savepoints(s.tx)).toEqual([
      "SAVEPOINT lost_device_alert",
      "RELEASE SAVEPOINT lost_device_alert",
    ]);
    expect(input).toMatchObject({
      title: "Key revoked on Front counter (FRONT-PC) (reported lost)",
      actionHref: "/settings/counters",
      entityId: "pc-1",
    });
    expect(input.message).toMatch(
      /^Reason: Stolen overnight\. Its key no longer works online\./,
    );
    expect(input.message).not.toMatch(/offline permission/);
  });

  it("warns how long a lost offline counter may keep selling, in the branch's time", async () => {
    // 18:00 Colombo, six and a half hours after `now` (11:30 Colombo).
    const s = setup(now.getTime() + 6.5 * 3_600_000);
    await report(s);
    expect(
      s.notifications.notifyCounterAlert.mock.calls[0][3].message,
    ).toContain(
      "It holds offline permission until 2 Dec 2026, 18:00 and may keep selling offline until then",
    );
  });

  it("says nothing about a permission that has already run out", async () => {
    const s = setup(now.getTime() - 1);
    await report(s);
    expect(
      s.notifications.notifyCounterAlert.mock.calls[0][3].message,
    ).not.toMatch(/offline permission/);
  });

  it("never throws: a failed alert rolls back to its savepoint and the revocation stands", async () => {
    const s = setup(null);
    s.notifications.notifyCounterAlert.mockRejectedValue(new Error("down"));
    await expect(report(s)).resolves.toBeUndefined();
    expect(savepoints(s.tx)).toEqual([
      "SAVEPOINT lost_device_alert",
      "ROLLBACK TO SAVEPOINT lost_device_alert",
    ]);
  });
});
