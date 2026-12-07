import { BadRequestException } from "@nestjs/common";
import { TerminalEnrollmentService } from "./terminal-enrollment.service";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchId = "00000000-0000-4000-8000-000000000002";
const registerId = "00000000-0000-4000-8000-000000000003";
const enrollmentId = "00000000-0000-4000-8000-000000000004";
const terminalId = "00000000-0000-4000-8000-000000000005";
const workSessionId = "00000000-0000-4000-8000-000000000006";
const cashierId = "00000000-0000-4000-8000-000000000007";
const user = {
  userId: "00000000-0000-4000-8000-000000000099",
  tenantId,
  tokenVersion: 0,
  email: "cashier@test",
  fullName: "Cashier",
  authMethod: "bearer" as const,
  branchRoles: [],
};

function setup(
  opts: {
    checkIn?: object | null;
    shifts?: object[];
    staff?: object[];
    sessions?: object[];
    grants?: object[];
  } = {},
) {
  const tx = {
    terminalCheckIn: { upsert: jest.fn().mockResolvedValue({}) },
    terminalCounter: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: registerId,
          tillId: "till",
          label: "Till 1",
          isActive: true,
          _count: { terminals: 1, sessions: 1, shifts: 1, enrollmentCodes: 0 },
          terminals: [
            {
              id: terminalId,
              label: "FRONT-PC",
              enrollments: [
                {
                  id: enrollmentId,
                  createdAt: new Date(1_000),
                  checkIn: opts.checkIn === undefined ? null : opts.checkIn,
                },
              ],
            },
          ],
        },
      ]),
    },
    tillShift: { findMany: jest.fn().mockResolvedValue(opts.shifts ?? []) },
    appUser: { findMany: jest.fn().mockResolvedValue(opts.staff ?? []) },
    terminalStaffSession: {
      findMany: jest.fn().mockResolvedValue(opts.sessions ?? []),
    },
    // W6 #68: newest offline permission per key.
    $queryRaw: jest.fn().mockResolvedValue(opts.grants ?? []),
    terminalEnrollment: { findMany: jest.fn().mockResolvedValue([]) },
    auditEvent: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const access = {
    resolveLive: jest.fn().mockResolvedValue({ has: () => true }),
  };
  const trust = {
    requireOpenSession: jest.fn().mockResolvedValue({
      identity: {
        tenantId,
        branchId,
        terminalId,
        enrollmentId,
        keyId: "key-1",
      },
      session: { id: workSessionId },
    }),
  };
  const service = new TerminalEnrollmentService(
    prisma as never,
    access as never,
    trust as never,
    {} as never,
    {} as never,
  );
  return { tx, trust, service };
}

describe("TerminalEnrollmentService.checkIn (W6 #68 Phase B)", () => {
  it("records last seen and the app version on the session's enrollment", async () => {
    const s = setup();
    const before = Date.now();
    await s.service.checkIn(user, branchId, workSessionId, "1.4.2");
    expect(s.trust.requireOpenSession).toHaveBeenCalledWith(
      s.tx,
      user,
      branchId,
      workSessionId,
    );
    const call = s.tx.terminalCheckIn.upsert.mock.calls[0][0];
    expect(call.where).toEqual({
      tenantId_enrollmentId: { tenantId, enrollmentId },
    });
    expect(call.create).toMatchObject({
      tenantId,
      branchId,
      terminalId,
      enrollmentId,
      keyId: "key-1",
      appVersion: "1.4.2",
      staffUserId: user.userId,
    });
    expect(call.update).toMatchObject({
      appVersion: "1.4.2",
      staffUserId: user.userId,
    });
    expect(call.update.lastSeenAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("refuses a blank or oversized version before touching the session", async () => {
    const s = setup();
    await expect(
      s.service.checkIn(user, branchId, workSessionId, "  "),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      s.service.checkIn(user, branchId, workSessionId, "9".repeat(65)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(s.trust.requireOpenSession).not.toHaveBeenCalled();
  });

  it("writes nothing when the session is not the caller's open one", async () => {
    const s = setup();
    s.trust.requireOpenSession.mockRejectedValue(new Error("SESSION_INVALID"));
    await expect(
      s.service.checkIn(user, branchId, workSessionId, "1.4.2"),
    ).rejects.toThrow("SESSION_INVALID");
    expect(s.tx.terminalCheckIn.upsert).not.toHaveBeenCalled();
  });
});

describe("TerminalEnrollmentService.listCounters (W6 #68 Phase B)", () => {
  it("reports the computer's last check-in and app version", async () => {
    const s = setup({
      checkIn: { lastSeenAt: new Date(5_000), appVersion: "1.4.2" },
    });
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.terminal).toMatchObject({
      lastSeenAt: 5_000,
      appVersion: "1.4.2",
    });
  });

  it("passes on the unsent offline sales from its newest health report (W9 #71)", async () => {
    const s = setup({
      checkIn: {
        lastSeenAt: new Date(9_000),
        appVersion: "1.5.0",
        health: { unsyncedSales: { count: 3, totalMinor: 125_000 } },
        healthReportedAt: new Date(8_000),
      },
    });
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.terminal!.unsyncedSales).toEqual({
      count: 3,
      totalMinor: 125_000,
      reportedAt: 8_000,
    });
  });

  it("has no unsent-sales figure from a desktop that doesn't report one", async () => {
    const s = setup({
      checkIn: {
        lastSeenAt: new Date(9_000),
        appVersion: "1.4.2",
        health: { undeliveredSupportRecords: 0 },
        healthReportedAt: new Date(8_000),
      },
    });
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.terminal!.unsyncedSales).toBeNull();
  });

  it("says null, not a guess, when the computer has never checked in", async () => {
    const s = setup();
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.terminal).toMatchObject({
      lastSeenAt: null,
      appVersion: null,
    });
    expect(counter!.openShift).toBeNull();
    expect(counter!.hasOpenShift).toBe(false);
    expect(counter!.terminal!.hasOpenSession).toBe(false);
  });

  describe("a revoked key (W6 #68 lost-device reporting)", () => {
    // The computer has no working key; its newest revoked one was reported lost.
    function lost(grantExpiresAt: number) {
      const s = setup({
        grants: [
          { enrollment_id: enrollmentId, expires_at: BigInt(grantExpiresAt) },
        ],
      });
      s.tx.terminalCounter.findMany.mockResolvedValue([
        {
          id: registerId,
          tillId: "till",
          label: "Till 1",
          isActive: true,
          _count: { terminals: 1, sessions: 1, shifts: 0, enrollmentCodes: 0 },
          terminals: [{ id: terminalId, label: "FRONT-PC", enrollments: [] }],
        },
      ]);
      s.tx.terminalEnrollment.findMany.mockResolvedValue([
        {
          id: enrollmentId,
          terminalId,
          revokedAt: new Date(5_000),
          revocationReason: "Stolen",
        },
      ]);
      s.tx.auditEvent.findMany.mockResolvedValue([
        { entityId: enrollmentId, actorUserId: user.userId },
      ]);
      s.tx.appUser.findMany.mockResolvedValue([
        { id: user.userId, fullName: "Owner" },
      ]);
      return s;
    }

    it("names when, why and by whom, with a grant still running", async () => {
      const ahead = Date.now() + 3_600_000;
      const [counter] = await lost(ahead).service.listCounters(user, branchId);
      expect(counter!.terminal).toMatchObject({
        enrollmentId: null,
        revokedKey: {
          enrollmentId,
          revokedAt: 5_000,
          reason: "Stolen",
          revokedByName: "Owner",
          offlineGrantExpiresAt: ahead,
        },
      });
    });

    it("drops the warning once that grant has ended", async () => {
      const [counter] = await lost(Date.now() - 3_600_000).service.listCounters(
        user,
        branchId,
      );
      expect(counter!.terminal!.revokedKey).toMatchObject({
        offlineGrantExpiresAt: null,
      });
    });
  });

  it("reports when the current key's newest offline permission runs out", async () => {
    const s = setup({
      grants: [{ enrollment_id: enrollmentId, expires_at: BigInt(86_400_000) }],
    });
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.terminal).toMatchObject({
      offlineGrantExpiresAt: 86_400_000,
      revokedKey: null,
    });
  });

  it("says whether someone's session is open on the current key", async () => {
    const s = setup({ sessions: [{ enrollmentId }] });
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.terminal!.hasOpenSession).toBe(true);
    expect(s.tx.terminalStaffSession.findMany).toHaveBeenCalledWith({
      where: {
        tenantId,
        branchId,
        enrollmentId: { in: [enrollmentId] },
        closedAt: null,
      },
      select: { enrollmentId: true },
      distinct: ["enrollmentId"],
    });
  });

  it("names the open shift, who opened it and when", async () => {
    const s = setup({
      shifts: [
        {
          id: "shift-1",
          registerId,
          shiftNumber: "S-0412",
          openedAt: new Date(9_000),
          staffUserId: cashierId,
        },
      ],
      staff: [{ id: cashierId, fullName: "Nimal Perera" }],
    });
    const [counter] = await s.service.listCounters(user, branchId);
    expect(counter!.hasOpenShift).toBe(true);
    expect(counter!.openShift).toEqual({
      shiftId: "shift-1",
      shiftNumber: "S-0412",
      openedAt: 9_000,
      staffUserId: cashierId,
      staffName: "Nimal Perera",
    });
    // Names are looked up once, for the tenant's own members only.
    expect(s.tx.appUser.findMany).toHaveBeenCalledWith({
      where: {
        id: { in: [cashierId] },
        tenantMemberships: { some: { tenantId } },
      },
      select: { id: true, fullName: true },
    });
  });

  it("skips the name lookup when no shift is open", async () => {
    const s = setup();
    await s.service.listCounters(user, branchId);
    expect(s.tx.appUser.findMany).not.toHaveBeenCalled();
  });
});
