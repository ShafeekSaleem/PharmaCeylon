import { randomUUID } from "node:crypto";
import { NotificationCategory, NotificationSeverity, RoleName } from "@prisma/client";
import { NotificationCounterService } from "../../src/notifications/notification-counter.service";
import { NotificationsService } from "../../src/notifications/notifications.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant } from "./fixtures";

/**
 * N1 #391 PR 5: the desktop counter's list reads only counter notices (counter work, counter
 * alerts, stock conditions) at its own branch; web tasks never reach it, and its sync refuses them.
 */
describe("Counter notifications", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());
  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);

  it("lists counter notices only, and refuses a web task in sync", async () => {
    const fx = await createTenant(prisma, `counter-notif-${randomUUID().slice(0, 8)}`);
    const user: RequestUser = {
      userId: fx.managerId,
      tenantId: fx.tenantId,
      email: "counter@it.test",
      fullName: "Manager",
      authMethod: "bearer",
      branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.manager, roleId: null as never }],
      counter: { workSessionId: randomUUID(), branchId: fx.mainBranchId },
    };
    const base = {
      tenantId: fx.tenantId,
      recipientUserId: fx.managerId,
      branchId: fx.mainBranchId,
      severity: NotificationSeverity.warning,
      requiresAction: true,
    };
    const row = (key: string, data: Record<string, unknown>) =>
      prisma.notification.create({
        data: { ...base, dedupeKey: `${key}:${randomUUID()}`, title: key, category: NotificationCategory.sales, ...data } as never,
      });
    const counterWork = await row("counter-work", { source: "operational_scan", metadata: { kind: "sale_refund.execute", where: "counter", itemId: "refund:x" } });
    const webTask = await row("web-task", { source: "operational_scan", category: NotificationCategory.purchasing, metadata: { kind: "purchase_order.approve", where: "web", itemId: "po:x" } });
    const alert = await row("counter-alert", { source: "operational_scan", category: NotificationCategory.system, severity: NotificationSeverity.critical, entityType: "counter_alert.check_in" });
    const lowStock = await row("low-stock", { source: "operational_scan", category: NotificationCategory.inventory });
    const heldEvent = await row("held-event", { category: NotificationCategory.inventory });
    await row("other-branch", { source: "operational_scan", branchId: fx.otherBranchId, metadata: { where: "counter" } });

    const notifications = new NotificationsService(prisma as never, permissions, {} as never);
    const service = new NotificationCounterService(prisma as never, notifications, {} as never);
    const list = await service.list(user, fx.mainBranchId);
    expect(list.items.map((item) => item.id).sort()).toEqual([counterWork.id, alert.id, lowStock.id].sort());
    expect(list.items.find((item) => item.id === alert.id)?.target).toBe("counter");
    expect(list.bannerEnabled).toBe(true);

    const result = await service.sync(user, fx.mainBranchId, {
      ops: [
        { id: counterWork.id, action: "read" },
        { id: webTask.id, action: "archive" },
        { id: heldEvent.id, action: "read" },
        { id: lowStock.id, action: "archive" },
      ],
    });
    expect(result.done).toEqual([counterWork.id, lowStock.id]);
    expect(result.failed.map((f) => f.id)).toEqual([webTask.id, heldEvent.id]);
    const after = await service.list(user, fx.mainBranchId);
    expect(after.items.map((item) => item.id).sort()).toEqual([counterWork.id, alert.id].sort());
    expect(after.unread).toBe(1);
    expect((await prisma.notification.findUnique({ where: { id: webTask.id } }))?.archivedAt).toBeNull();
  });
});
