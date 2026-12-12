import { randomUUID } from "node:crypto";
import { NotificationCategory, NotificationSeverity, RoleName } from "@prisma/client";
import { AccessService } from "../../src/security/access.service";
import { NotificationEmailService } from "../../src/notifications/notification-email.service";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant } from "./fixtures";

/**
 * N1 #391 PR 6: critical notifications are emailed once, per the person's email categories
 * (owners default to all, others none), and the daily summary goes out once per day.
 */
describe("Notification emails", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());
  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
  const access = new AccessService(prisma as never, permissions);
  const config = { get: (key: string) => ({ EMAIL_DELIVERY_MODE: "console" })[key] };

  async function setup() {
    const fx = await createTenant(prisma, `email-${randomUUID().slice(0, 8)}`);
    await prisma.userBranchRole.createMany({
      data: [
        { tenantId: fx.tenantId, userId: fx.ownerId, branchId: fx.mainBranchId, role: RoleName.owner },
        { tenantId: fx.tenantId, userId: fx.managerId, branchId: fx.mainBranchId, role: RoleName.manager },
      ],
    });
    const service = new NotificationEmailService(prisma as never, config as never, access);
    const notice = (recipientUserId: string, data: Record<string, unknown> = {}) =>
      prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId,
          branchId: fx.mainBranchId,
          category: NotificationCategory.expiry,
          severity: NotificationSeverity.critical,
          title: "Expired batch on the shelf",
          message: "Batch B1 expired yesterday",
          dedupeKey: `t:${randomUUID()}`,
          // Critical for longer than the 10-minute grace period.
          criticalSince:
            (data.severity ?? NotificationSeverity.critical) === NotificationSeverity.critical
              ? new Date(Date.now() - 15 * 60_000)
              : null,
          ...data,
        } as never,
      });
    return { fx, service, notice };
  }

  it("emails owners by default, skips people who have not chosen email, and never twice", async () => {
    const { fx, service, notice } = await setup();
    const forOwner = await notice(fx.ownerId);
    const forManager = await notice(fx.managerId);
    const ownerRead = await notice(fx.ownerId, { readAt: new Date() });
    const warning = await notice(fx.ownerId, { severity: NotificationSeverity.warning });

    const first = await service.sendCritical({ tenantId: fx.tenantId });
    expect(first).toEqual({ sent: 1, skipped: 2, failed: 0 });
    const status = async (id: string) =>
      (await prisma.notification.findUnique({ where: { id } }))?.emailStatus;
    expect(await status(forOwner.id)).toBe("sent");
    expect(await status(forManager.id)).toBe("skipped");
    expect(await status(ownerRead.id)).toBe("skipped");
    expect(await status(warning.id)).toBeNull();

    expect(await service.sendCritical({ tenantId: fx.tenantId })).toEqual({ sent: 0, skipped: 0, failed: 0 });
  });

  it("follows the person's chosen categories", async () => {
    const { fx, service, notice } = await setup();
    await prisma.notificationPreference.create({
      data: { tenantId: fx.tenantId, userId: fx.managerId, emailCategories: ["expiry"] },
    });
    await prisma.notificationPreference.create({
      data: { tenantId: fx.tenantId, userId: fx.ownerId, emailCategories: [] },
    });
    const expiry = await notice(fx.managerId);
    const stock = await notice(fx.managerId, { category: NotificationCategory.inventory });
    const owner = await notice(fx.ownerId);
    expect(await service.sendCritical({ tenantId: fx.tenantId })).toEqual({ sent: 1, skipped: 2, failed: 0 });
    expect((await prisma.notification.findUnique({ where: { id: expiry.id } }))?.emailedAt).not.toBeNull();
    expect((await prisma.notification.findUnique({ where: { id: stock.id } }))?.emailStatus).toBe("skipped");
    expect((await prisma.notification.findUnique({ where: { id: owner.id } }))?.emailStatus).toBe("skipped");
  });

  it("sends the daily summary once, after its hour", async () => {
    const { fx, service, notice } = await setup();
    await prisma.notificationPreference.create({
      data: { tenantId: fx.tenantId, userId: fx.ownerId, emailDigestEnabled: true },
    });
    await notice(fx.ownerId, { requiresAction: true, severity: NotificationSeverity.warning });
    // 19:00 in Colombo (UTC+05:30): not yet.
    const before = new Date("2026-12-11T13:30:00.000Z");
    expect(await service.sendDigests({ tenantId: fx.tenantId, now: before })).toEqual({ sent: 0, failed: 0 });
    // 20:30 in Colombo: due, once.
    const after = new Date("2026-12-11T15:00:00.000Z");
    expect(await service.sendDigests({ tenantId: fx.tenantId, now: after })).toEqual({ sent: 1, failed: 0 });
    expect(await service.sendDigests({ tenantId: fx.tenantId, now: after })).toEqual({ sent: 0, failed: 0 });
    const row = await prisma.notificationDigest.findFirst({ where: { tenantId: fx.tenantId } });
    expect(row).toMatchObject({ digestDate: "2026-12-11", status: "sent" });

    const email = await service.buildDigest(fx.tenantId, fx.ownerId, "2026-12-11", after);
    expect(email?.text).toContain("Sales and refunds");
    expect(email?.text).toContain("Expiry: 1");
  });

  it("waits out the grace period, and retries a failed send a few times (N1 review)", async () => {
    const { fx, service, notice } = await setup();
    const fresh = await notice(fx.ownerId, { criticalSince: new Date() });
    const failed = await notice(fx.ownerId, {
      emailStatus: "failed",
      emailAttempts: 1,
      emailedAt: new Date(Date.now() - 6 * 60_000),
    });
    const givenUp = await notice(fx.ownerId, {
      emailStatus: "failed",
      emailAttempts: 3,
      emailedAt: new Date(Date.now() - 6 * 60_000),
    });
    expect(await service.sendCritical({ tenantId: fx.tenantId })).toEqual({ sent: 1, skipped: 0, failed: 0 });
    const row = (id: string) => prisma.notification.findUnique({ where: { id } });
    expect((await row(fresh.id))?.emailStatus).toBeNull();
    expect(await row(failed.id)).toMatchObject({ emailStatus: "sent", emailAttempts: 2 });
    expect((await row(givenUp.id))?.emailStatus).toBe("failed");
  });

  it("emails nobody whose membership was deactivated, and sends them no summary (N1 review M1)", async () => {
    const { fx, service, notice } = await setup();
    await prisma.tenantMembership.updateMany({
      where: { tenantId: fx.tenantId, userId: fx.ownerId },
      data: { isActive: false },
    });
    await prisma.notificationPreference.create({
      data: { tenantId: fx.tenantId, userId: fx.ownerId, emailDigestEnabled: true },
    });
    const forOwner = await notice(fx.ownerId);
    expect(await service.sendCritical({ tenantId: fx.tenantId })).toEqual({ sent: 0, skipped: 1, failed: 0 });
    expect((await prisma.notification.findUnique({ where: { id: forOwner.id } }))?.emailStatus).toBe("skipped");
    const after = new Date("2026-12-11T15:00:00.000Z");
    expect(await service.sendDigests({ tenantId: fx.tenantId, now: after })).toEqual({ sent: 0, failed: 0 });
    expect(await service.buildDigest(fx.tenantId, fx.ownerId, "2026-12-11", after)).toBeNull();
  });

  it("sends a weekly summary on Monday morning for the week before", async () => {
    const { fx, service } = await setup();
    await prisma.notificationPreference.create({
      data: { tenantId: fx.tenantId, userId: fx.ownerId, emailDigestEnabled: true, emailDigestFrequency: "weekly" },
    });
    // Monday 14 Dec, 08:00 in Colombo.
    const monday = new Date("2026-12-14T02:30:00.000Z");
    expect(await service.sendDigests({ tenantId: fx.tenantId, now: monday })).toEqual({ sent: 1, failed: 0 });
    const row = await prisma.notificationDigest.findFirst({ where: { tenantId: fx.tenantId } });
    expect(row).toMatchObject({ digestDate: "w2026-12-07", status: "sent" });
    const email = await service.buildDigest(fx.tenantId, fx.ownerId, "w2026-12-07", monday);
    expect(email?.subject).toContain("the week of Mon 7 Dec");
  });
});
