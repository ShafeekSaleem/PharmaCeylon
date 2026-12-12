import { randomUUID } from "node:crypto";
import { RoleName } from "@prisma/client";
import { AuditService } from "../../../src/audit/audit.service";
import { DailyWorkAssignmentService } from "../../../src/dashboard/daily-work-assignment.service";
import { DailyWorkService } from "../../../src/dashboard/daily-work.service";
import { AdjustmentService } from "../../../src/inventory/adjustment.service";
import { InventoryService } from "../../../src/inventory/inventory.service";
import { StockService } from "../../../src/inventory/stock/stock.service";
import { StockReadService } from "../../../src/inventory/stock/stock-read.service";
import { AccessService } from "../../../src/security/access.service";
import { ManagementApprovalsService } from "../../../src/security/management-approvals.service";
import { PermissionsService } from "../../../src/security/permissions.service";
import type { RequestUser } from "../../../src/security/interfaces/authenticated-request.interface";
import { NotificationInboxService } from "../../../src/notifications/notification-inbox.service";
import { NotificationsService } from "../../../src/notifications/notifications.service";
import {
  batchTotals,
  createPrisma,
  createStockedBatch,
  createTenant,
  type TenantFixture,
} from "../fixtures";

/**
 * N1 #391 (D1): the last box. Approve and Reject on a notification call the module's own
 * approval, and nothing that changes a notification (read, unread, dismiss, restore, snooze,
 * bulk) approves, rejects or posts the document behind it. Mirrors the Daily work test below,
 * which this extends to notifications.
 *
 * Original header, T1 #275, from P1 #47 ("no approval by task status mutation") and W3 #65 ("assignment and
 * priority changes cannot bypass self-approval, clinical or physical-execution requirements").
 *
 * Daily work has exactly four writes: assignment, priority, escalation and snooze. None of them
 * may approve, post or otherwise move the document the task points at, and assigning an approval
 * to the person who asked for it must not let them approve it.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const permissions = new PermissionsService(
  prisma as never,
  { get: () => 0 } as never,
);
const access = new AccessService(prisma as never, permissions);
const stock = new StockService();
const approvals = new ManagementApprovalsService(access, audit);
const notifications = {
  notifyByPermission: jest.fn().mockResolvedValue(1),
  refreshApprovers: jest.fn().mockResolvedValue(1),
  notifyUser: jest.fn().mockResolvedValue(undefined),
};
const adjustments = new AdjustmentService(
  prisma as never,
  new InventoryService(
    prisma as never,
    audit,
    stock,
    new StockReadService(prisma as never),
  ),
  notifications as never,
  audit,
  access,
  approvals,
);
const work = new DailyWorkService(prisma as never, access);
const assignment = new DailyWorkAssignmentService(
  prisma as never,
  access,
  work,
  audit,
);
const center = new NotificationsService(prisma as never, permissions, work);
const inbox = new NotificationInboxService(prisma as never, center, assignment);

let fx: TenantFixture;
const branch = () => fx.mainBranchId;
const as = (userId: string, role: RoleName): RequestUser => ({
  tenantId: fx.tenantId,
  userId,
  tokenVersion: 0,
  email: "t1@it.test",
  fullName: "T1 actor",
  authMethod: "cookie",
  branchRoles: [{ branchId: branch(), role }],
});
const owner = () => as(fx.ownerId, RoleName.owner);
const manager = () => as(fx.managerId, RoleName.manager);

beforeAll(async () => {
  fx = await createTenant(prisma, "t1-notif-never-approves");
  await prisma.userBranchRole.createMany({
    data: [
      {
        tenantId: fx.tenantId,
        branchId: branch(),
        userId: fx.ownerId,
        role: RoleName.owner,
      },
      {
        tenantId: fx.tenantId,
        branchId: branch(),
        userId: fx.managerId,
        role: RoleName.manager,
      },
    ],
  });
  // Only an owner may approve their own request, so the manager who asks cannot approve it.
  await prisma.tenantSettings.upsert({
    where: { tenantId: fx.tenantId },
    create: { tenantId: fx.tenantId, selfApprovalRoleKeys: ["owner"] },
    update: { selfApprovalRoleKeys: ["owner"] },
  });
});
afterAll(async () => prisma.$disconnect());

async function heldWriteOff() {
  const batchId = await createStockedBatch(prisma, stock, fx, { qty: 20 });
  const result = await adjustments.request(manager(), branch(), {
    productId: fx.productId,
    batchId,
    qty: 2,
    kind: "lost",
    reason: "Missing during count",
  });
  return {
    id: result.heldAdjustment.id,
    batchId,
    itemId: `adjustment:${result.heldAdjustment.id}`,
  };
}

async function documentState(id: string, batchId: string) {
  const row = await prisma.heldAdjustment.findFirstOrThrow({
    where: { tenantId: fx.tenantId, id },
  });
  return {
    status: row.status,
    decidedBy: row.decidedBy,
    executionApprovalId: row.executionApprovalId,
    executedBy: row.executedBy,
    stock: await batchTotals(prisma, batchId),
    approvals: await prisma.managementApproval.count({
      where: { tenantId: fx.tenantId, documentId: id },
    }),
  };
}

/** The approval notification a person has for this write-off, built the way the scan builds it. */
async function approvalNotice(user: RequestUser, adjustmentId: string) {
  await prisma.notificationRefresh.deleteMany({
    where: { tenantId: fx.tenantId },
  });
  await center.refreshOperationalNotifications(user, branch());
  const rows = await prisma.notification.findMany({
    where: {
      tenantId: fx.tenantId,
      recipientUserId: user.userId,
      entityId: adjustmentId,
    },
  });
  return rows.find(
    (row) =>
      (row.metadata as { kind?: string } | null)?.kind ===
      "held_adjustment.approve",
  );
}

describe("T1 / N1: notification changes never approve, and Approve goes through the module", () => {
  it("read, unread, dismiss, restore, snooze and bulk leave the write-off waiting and unposted", async () => {
    const c = await heldWriteOff();
    const before = await documentState(c.id, c.batchId);
    expect(before.status).toBe("awaiting_approval");

    const notice = await approvalNotice(owner(), c.id);
    expect(notice).toBeDefined();
    const listed = await center.list(owner(), branch(), {
      status: "all",
      take: 100,
    } as never);
    const item = listed.items.find(
      (row: { id: string }) => row.id === notice!.id,
    ) as { actions: Array<{ type: string; entityId?: string }> } | undefined;
    // The buttons only name the document; deciding is the module's call. (An owner may also
    // hand the task to someone; assigning grants nobody approval rights.)
    expect(item?.actions.filter((a) => a.type !== "open")).toEqual([
      expect.objectContaining({ type: "approve", entityId: c.id }),
      expect.objectContaining({ type: "reject", entityId: c.id }),
      expect.objectContaining({ type: "assign", itemId: c.itemId }),
    ]);

    const id = notice!.id;
    await center.markRead(fx.tenantId, fx.ownerId, id);
    await inbox.markUnread(owner(), id);
    await inbox.snooze(owner(), id, { preset: "1h" } as never);
    await inbox.unsnooze(owner(), id);
    await center.archive(fx.tenantId, fx.ownerId, id);
    await inbox.restore(owner(), id);
    for (const action of [
      "read",
      "unread",
      "archive",
      "restore",
      "snooze",
    ] as const) {
      await inbox.bulk(owner(), {
        ids: [id],
        action,
        ...(action === "snooze" ? { preset: "1h" } : {}),
      } as never);
    }

    expect(await documentState(c.id, c.batchId)).toEqual(before);
  });

  it("the requester's Approve is refused by the module; someone else's moves it and resolves the notice", async () => {
    const c = await heldWriteOff();
    const review = (
      await adjustments.listHeld(fx.tenantId, branch(), true)
    ).find((row) => row.id === c.id)!.approvalReview;

    // What the notification's Approve button sends for the person who asked: refused.
    await expect(
      adjustments.accept(manager(), branch(), c.id, {
        approvalId: randomUUID(),
        ...review,
      }),
    ).rejects.toThrow();
    expect((await documentState(c.id, c.batchId)).status).toBe(
      "awaiting_approval",
    );

    const notice = await approvalNotice(owner(), c.id);
    expect(notice?.resolvedAt).toBeNull();
    await adjustments.accept(owner(), branch(), c.id, {
      approvalId: randomUUID(),
      ...review,
    });
    expect((await documentState(c.id, c.batchId)).status).toBe("approved");

    // The next scan sees the decision and the notice stops asking for it.
    await approvalNotice(owner(), c.id);
    const after = await prisma.notification.findUniqueOrThrow({
      where: { id: notice!.id },
    });
    expect(after.resolvedAt).not.toBeNull();
  });
});
