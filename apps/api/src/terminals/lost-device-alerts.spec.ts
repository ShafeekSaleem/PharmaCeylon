import { LostDeviceAlerts } from "./lost-device-alerts.service";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchId = "00000000-0000-4000-8000-000000000002";
const enrollmentId = "00000000-0000-4000-8000-000000000003";
const now = new Date(Date.UTC(2026, 11, 2, 6, 0));

function setup(
  expiresAt: number | null,
  counter: string | null = "Front counter",
) {
  const tx = {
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
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const notifications = { notifyCounterAlert: jest.fn().mockResolvedValue(1) };
  return {
    notifications,
    alerts: new LostDeviceAlerts(prisma as never, notifications as never),
  };
}

describe("LostDeviceAlerts (W6 #68)", () => {
  it("names the counter and computer, gives the reason, and skips the person who reported it", async () => {
    const s = setup(null);
    await s.alerts.reported(
      tenantId,
      branchId,
      enrollmentId,
      "Stolen overnight",
      "actor",
      now,
    );
    const [t, b, type, input, exclude] =
      s.notifications.notifyCounterAlert.mock.calls[0];
    expect([t, b, type, exclude]).toEqual([
      tenantId,
      branchId,
      "device_lost",
      "actor",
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
    // 18:00 Colombo, eight hours after `now` (11:30 Colombo).
    const s = setup(now.getTime() + 6.5 * 3_600_000);
    await s.alerts.reported(
      tenantId,
      branchId,
      enrollmentId,
      "Lost",
      "actor",
      now,
    );
    expect(
      s.notifications.notifyCounterAlert.mock.calls[0][3].message,
    ).toContain(
      "It holds offline permission until 2 Dec 2026, 18:00 and may keep selling offline until then",
    );
  });

  it("says nothing about a permission that has already run out", async () => {
    const s = setup(now.getTime() - 1);
    await s.alerts.reported(
      tenantId,
      branchId,
      enrollmentId,
      "Lost",
      "actor",
      now,
    );
    expect(
      s.notifications.notifyCounterAlert.mock.calls[0][3].message,
    ).not.toMatch(/offline permission/);
  });

  it("never throws: a failed alert leaves the revocation standing", async () => {
    const s = setup(null);
    s.notifications.notifyCounterAlert.mockRejectedValue(new Error("down"));
    await expect(
      s.alerts.reported(tenantId, branchId, enrollmentId, "Lost", "actor", now),
    ).resolves.toBeUndefined();
  });
});
