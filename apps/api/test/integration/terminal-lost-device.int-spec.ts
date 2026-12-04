import { NotificationsService } from "../../src/notifications/notifications.service";
import { AttendanceProofsService } from "../../src/terminals/attendance-proofs.service";
import { LostDeviceAlerts } from "../../src/terminals/lost-device-alerts.service";
import { TerminalEnrollmentService } from "../../src/terminals/terminal-enrollment.service";
import { randomUUID } from "node:crypto";
import { terminalDevice } from "../fixtures/terminal-device";
import {
  access,
  assignments,
  attest,
  audit,
  counter,
  prisma,
  proofs,
  trust,
  type Counter,
} from "./offline-counter.kit";

/**
 * W6 #68 lost-device reporting against PostgreSQL: a nominated offline counter holding an issued
 * grant is reported lost from the web. The branch is alerted once, naming how long the lost
 * computer may keep selling offline, and Settings → Counters shows when, why and by whom.
 */
const notifications = { notifyCounterAlert: jest.fn().mockResolvedValue(1) };
const enrollments = new TerminalEnrollmentService(
  prisma as never,
  access,
  trust,
  new AttendanceProofsService(prisma as never, access),
  audit,
  new LostDeviceAlerts(notifications as never),
);

beforeEach(() => notifications.notifyCounterAlert.mockClear());
afterAll(() => prisma.$disconnect());

/** A second computer enrolled on its own counter at the same branch. */
async function enrollOther(c: Counter) {
  const device = terminalDevice();
  const branchId = c.fx.mainBranchId;
  const register = await prisma.$transaction((tx) =>
    trust.createCounter(tx, c.owner, branchId, "Back"),
  );
  const challenge = await prisma.$transaction((tx) =>
    trust.beginEnrollment(tx, c.owner, branchId, {
      registerId: register.id,
      keyId: randomUUID(),
      publicKeyHex: device.publicKeyHex,
      label: "BACK-PC",
    }),
  );
  const a = attest(c.fx, challenge, "enrollment", c.owner);
  const proof = await proofs.record(
    c.owner,
    branchId,
    device.sign(a, a.identity.keyId, "attendance"),
  );
  return prisma.$transaction((tx) =>
    trust.finishEnrollment(
      tx,
      c.owner,
      branchId,
      device.sign(challenge, challenge.identity.keyId),
      proof.proofId,
    ),
  );
}

describe("an authorization waiting on a lost key (W6 #68)", () => {
  it("is withdrawn with the key, so the page never shows it waiting for a computer that's gone", async () => {
    const c = await counter();
    const branchId = c.fx.mainBranchId;
    const authorizationId = randomUUID();
    // A second authorization for the same, already nominated computer is refused, so authorize
    // a fresh key on another counter instead.
    const other = await enrollOther(c);
    await assignments.authorize(c.owner, branchId, {
      authorizationId,
      targetTerminalId: other.terminalId,
      targetEnrollmentId: other.enrollmentId,
      expectedNominationVersion: 1,
      reason: "Back-up counter",
    });
    await enrollments.revokeEnrollment(
      c.owner,
      branchId,
      other.enrollmentId,
      "Lost",
    );
    const row =
      await prisma.offlineTerminalAssignmentAuthorization.findFirstOrThrow({
        where: { tenantId: c.fx.tenantId, id: authorizationId },
      });
    expect(row).toMatchObject({
      status: "revoked",
      revokedByUserId: c.owner.userId,
      revocationReason: "Target key revoked",
    });
    const view = await assignments.view(c.owner, branchId);
    expect(view.authorizations.some((a) => a.status === "authorized")).toBe(
      false,
    );
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        tenantId: c.fx.tenantId,
        eventName: "terminal.revoked",
        entityId: other.enrollmentId,
      },
    });
    expect(audit.payload).toMatchObject({ offlineAuthorizationsWithdrawn: 1 });
  });
});

describe("reporting a counter lost (W6 #68)", () => {
  it("alerts once and shows the lost key with its outstanding offline permission", async () => {
    const c = await counter();
    const branchId = c.fx.mainBranchId;
    const before = (await enrollments.listCounters(c.owner, branchId)).find(
      (v) => v.terminal?.enrollmentId === c.identity.enrollmentId,
    )!;
    expect(before.terminal).toMatchObject({
      offlineGrantExpiresAt: c.grant.expiresAt,
      revokedKey: null,
    });

    await enrollments.revokeEnrollment(
      c.owner,
      branchId,
      c.identity.enrollmentId,
      "  Stolen  ",
    );
    // A resend changes nothing and alerts nobody again.
    await enrollments.revokeEnrollment(
      c.owner,
      branchId,
      c.identity.enrollmentId,
      "Stolen",
    );
    expect(notifications.notifyCounterAlert).toHaveBeenCalledTimes(1);
    const [tenantId, alertBranch, type, input, exclude] =
      notifications.notifyCounterAlert.mock.calls[0];
    expect([tenantId, alertBranch, type, exclude]).toEqual([
      c.fx.tenantId,
      branchId,
      "device_lost",
      c.owner.userId,
    ]);
    expect(input.title).toBe("Key revoked on Front (PC) (reported lost)");
    expect(input.message).toMatch(/^Reason: Stolen\. /);
    expect(input.message).toMatch(/may keep selling offline until then/);

    const after = (await enrollments.listCounters(c.owner, branchId)).find(
      (v) => v.terminal?.terminalId === c.identity.terminalId,
    )!;
    const owner = await prisma.appUser.findUniqueOrThrow({
      where: { id: c.fx.ownerId },
    });
    expect(after.terminal).toMatchObject({
      enrollmentId: null,
      offlineGrantExpiresAt: null,
      revokedKey: {
        enrollmentId: c.identity.enrollmentId,
        reason: "Stolen",
        revokedByName: owner.fullName,
        offlineGrantExpiresAt: c.grant.expiresAt,
      },
    });
    expect(after.terminal!.revokedKey!.revokedAt).toBeLessThanOrEqual(
      Date.now(),
    );
  });
});

describe("the lost-device alert commits with the revocation (W6 #68 follow-up)", () => {
  const real = new NotificationsService(
    prisma as never,
    {} as never,
    {} as never,
  );
  const withAlerts = (alerts: LostDeviceAlerts) =>
    new TerminalEnrollmentService(
      prisma as never,
      access,
      trust,
      new AttendanceProofsService(prisma as never, access),
      audit,
      alerts,
    );
  const alertRows = (tenantId: string, terminalId: string) =>
    prisma.notification.count({
      where: {
        tenantId,
        entityType: "counter_alert.device_lost",
        entityId: terminalId,
      },
    });

  it("writes the branch's alert rows in the same transaction as the revoke", async () => {
    const c = await counter();
    await withAlerts(new LostDeviceAlerts(real)).revokeEnrollment(
      c.owner,
      c.fx.mainBranchId,
      c.identity.enrollmentId,
      "Stolen",
    );
    const rows = await prisma.notification.findMany({
      where: {
        tenantId: c.fx.tenantId,
        entityType: "counter_alert.device_lost",
        entityId: c.identity.terminalId,
      },
      select: { recipientUserId: true, title: true },
    });
    expect(rows.length).toBeGreaterThan(0);
    // The person who reported it isn't told what they just did.
    expect(rows.some((r) => r.recipientUserId === c.owner.userId)).toBe(false);
    expect(rows[0]!.title).toBe("Key revoked on Front (PC) (reported lost)");
  });

  it("keeps the revoke when the alert fails inside the transaction, and writes no alert", async () => {
    const c = await counter();
    // A real database error inside the transaction: without the savepoint, Postgres would
    // abort the whole transaction and the revoke would be lost with it.
    const failing = {
      notifyCounterAlert: async (
        _t: string,
        _b: string,
        _type: string,
        _input: unknown,
        _exclude: string,
        tx: { $executeRaw: (s: TemplateStringsArray) => Promise<number> },
      ) => {
        await real.notifyCounterAlert(
          c.fx.tenantId,
          c.fx.mainBranchId,
          "device_lost",
          { title: "partial" },
          undefined,
          tx as never,
        );
        await tx.$executeRaw`SELECT 1 / 0`;
        return 0;
      },
    };
    await withAlerts(new LostDeviceAlerts(failing as never)).revokeEnrollment(
      c.owner,
      c.fx.mainBranchId,
      c.identity.enrollmentId,
      "Stolen",
    );
    const key = await prisma.terminalEnrollment.findFirstOrThrow({
      where: { tenantId: c.fx.tenantId, id: c.identity.enrollmentId },
    });
    expect(key.revokedAt).not.toBeNull();
    expect(key.revocationReason).toBe("Stolen");
    // The rows the alert wrote before failing went with its savepoint.
    expect(
      await prisma.notification.count({
        where: {
          tenantId: c.fx.tenantId,
          entityType: "counter_alert.device_lost",
        },
      }),
    ).toBe(0);
    expect(await alertRows(c.fx.tenantId, c.identity.terminalId)).toBe(0);
  });

  it("rolls the alert back with the revocation when the revocation itself fails after the alert is written", async () => {
    const c = await counter();
    let alertRowsInTx = -1;
    // The alert succeeds inside the transaction, then the revocation fails after it. The alert is
    // outside the savepoint's catch, so only the outer transaction can take it back.
    const alertThenRevokeFails = {
      reported: async (...args: Parameters<LostDeviceAlerts["reported"]>) => {
        const [tx, tenantId] = args;
        await new LostDeviceAlerts(real).reported(...args);
        alertRowsInTx = await tx.notification.count({
          where: { tenantId, entityType: "counter_alert.device_lost" },
        });
        throw new Error("revocation failed after the alert");
      },
    };
    await expect(
      withAlerts(alertThenRevokeFails as never).revokeEnrollment(
        c.owner,
        c.fx.mainBranchId,
        c.identity.enrollmentId,
        "Stolen",
      ),
    ).rejects.toThrow("revocation failed after the alert");
    // Proves the alert was really written before the failure, so the rollback is what's tested.
    expect(alertRowsInTx).toBeGreaterThan(0);
    const key = await prisma.terminalEnrollment.findFirstOrThrow({
      where: { tenantId: c.fx.tenantId, id: c.identity.enrollmentId },
    });
    expect(key.revokedAt).toBeNull();
    expect(key.revocationReason).toBeNull();
    expect(await alertRows(c.fx.tenantId, c.identity.terminalId)).toBe(0);
  });
});
