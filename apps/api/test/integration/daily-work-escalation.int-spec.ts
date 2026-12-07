import { randomUUID } from "node:crypto";
import { BadRequestException, HttpException, NotFoundException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { DailyWorkAssignmentService } from "../../src/dashboard/daily-work-assignment.service";
import { DailyWorkEscalationController } from "../../src/dashboard/daily-work-escalation.controller";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { NotificationsService } from "../../src/notifications/notifications.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/** W11 #145 (decision 7 Dec 2026): Escalate raises a task to urgent and tells owners/managers. */
describe("Daily work escalation", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
  const access = new AccessService(prisma as never, permissions);
  const work = new DailyWorkService(prisma as never, access);
  const assignment = new DailyWorkAssignmentService(prisma as never, access, work, new AuditService(prisma as never));
  const notifications = new NotificationsService(prisma as never, permissions, work);
  const controller = new DailyWorkEscalationController(assignment, notifications);

  let fx: TenantFixture;
  let roleId: string;

  const receiver = (): RequestUser => ({
    userId: fx.clerkId,
    tenantId: fx.tenantId,
    email: "escalate@it.test",
    fullName: "Goods in clerk",
    authMethod: "cookie",
    branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.custom, roleId: roleId as never }],
  });

  beforeAll(async () => {
    fx = await createTenant(prisma, "dw-escalate");
    await prisma.permission.createMany({
      skipDuplicates: true,
      data: ["purchasing.view", "purchasing.receive"].map((key) => ({ key, module: "purchasing", label: key, description: key })),
    });
    roleId = (
      await prisma.role.create({
        data: {
          tenantId: fx.tenantId,
          key: `goods-in-${randomUUID().slice(0, 6)}`,
          name: "Goods in",
          permissions: {
            create: ["purchasing.view", "purchasing.receive"].map((permissionKey) => ({ tenantId: fx.tenantId, permissionKey })),
          },
        },
      })
    ).id;
    await prisma.userBranchRole.createMany({
      data: [
        { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.clerkId, role: RoleName.custom, roleId },
        { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.managerId, role: RoleName.manager, roleId: null },
      ],
    });
  });

  const order = async (status: "issued" | "pending_approval") =>
    `po:${(
      await prisma.purchaseOrder.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
          poNumber: `ES-${randomUUID().slice(0, 6)}`, status, createdBy: fx.managerId,
        },
      })
    ).id}`;

  it("raises the task to urgent with the reason, audits it and notifies the branch's managers", async () => {
    const itemId = await order("issued");
    const item = await controller.escalate(receiver(), fx.mainBranchId, itemId, {
      reason: "  Supplier's van is outside and nobody can sign  ",
      expectedVersion: 0,
    });
    expect(item.priority).toBe(0);
    expect(item.priorityOverride).toMatchObject({
      level: 0,
      reason: "Supplier's van is outside and nobody can sign",
      setBy: { id: fx.clerkId },
    });

    const events = await prisma.auditEvent.findMany({
      where: { tenantId: fx.tenantId, eventName: "daily_work.escalated" },
    });
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ itemId, to: 0, from: null });

    const notices = await prisma.notification.findMany({
      where: { tenantId: fx.tenantId, entityType: "purchase_order", entityId: itemId.slice(3), title: { startsWith: "Escalated" } },
    });
    expect(notices.map((n) => n.recipientUserId)).toEqual([fx.managerId]);
    expect(notices[0].message).toBe("Goods in clerk: Supplier's van is outside and nobody can sign");
  });

  it("refuses a second escalation of the same task, so nobody is told twice", async () => {
    const itemId = await order("issued");
    const first = await controller.escalate(receiver(), fx.mainBranchId, itemId, { reason: "Late", expectedVersion: 0 });
    const again = controller.escalate(receiver(), fx.mainBranchId, itemId, {
      reason: "Still late",
      expectedVersion: first.assignmentVersion,
    });
    await expect(again).rejects.toBeInstanceOf(HttpException);
    await expect(again).rejects.toMatchObject({ response: { code: "already_escalated" } });
  });

  it("needs a reason and the current version", async () => {
    const itemId = await order("issued");
    await expect(
      controller.escalate(receiver(), fx.mainBranchId, itemId, { reason: "   ", expectedVersion: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.escalate(receiver(), fx.mainBranchId, itemId, { reason: "Late", expectedVersion: 3 }),
    ).rejects.toMatchObject({ response: { code: "assignment_conflict" } });
  });

  it("only escalates a task the person can see", async () => {
    const itemId = await order("pending_approval");
    await expect(
      controller.escalate(receiver(), fx.mainBranchId, itemId, { reason: "Please approve", expectedVersion: 0 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
