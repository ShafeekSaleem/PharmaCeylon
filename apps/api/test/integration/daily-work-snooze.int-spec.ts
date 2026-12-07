import { randomUUID } from "node:crypto";
import { BadRequestException, UnprocessableEntityException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { addDays, businessToday } from "../../src/common/business-date.util";
import { AuditService } from "../../src/audit/audit.service";
import { DailyWorkAssignmentService } from "../../src/dashboard/daily-work-assignment.service";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/** W11 #145 (decision 7 Dec 2026): Snooze hides a task from my own list, up to 3 days. */
describe("Daily work snooze", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
  const access = new AccessService(prisma as never, permissions);
  const work = new DailyWorkService(prisma as never, access);
  const assignment = new DailyWorkAssignmentService(prisma as never, access, work, new AuditService(prisma as never));

  let fx: TenantFixture;
  const as = (userId: string): RequestUser => ({
    userId,
    tenantId: fx.tenantId,
    email: "snooze@it.test",
    fullName: "Snoozer",
    authMethod: "cookie",
    branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.manager, roleId: null as never }],
  });
  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

  beforeAll(async () => {
    fx = await createTenant(prisma, "dw-snooze");
    await prisma.userBranchRole.createMany({
      data: [fx.managerId, fx.ownerId].map((userId) => ({
        tenantId: fx.tenantId, branchId: fx.mainBranchId, userId, role: RoleName.manager, roleId: null,
      })),
    });
  });

  const order = async (opts: { createdBy?: string; expectedOn?: Date; status?: "issued" | "pending_approval" } = {}) =>
    `po:${(
      await prisma.purchaseOrder.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
          poNumber: `SZ-${randomUUID().slice(0, 6)}`, status: opts.status ?? "issued",
          createdBy: opts.createdBy ?? fx.clerkId, expectedOn: opts.expectedOn,
        },
      })
    ).id}`;
  const list = (userId: string, snoozed?: "only") =>
    work.get(as(userId), fx.mainBranchId, { filter: "all", page: 1, snoozed }, { snapshot: true });

  it("hides the task from my list and counts only, until I bring it back", async () => {
    const itemId = await order();
    const before = await list(fx.managerId);
    const until = inHours(5);
    const item = await assignment.snooze(as(fx.managerId), fx.mainBranchId, itemId, { until });
    expect(item.snoozedUntil).toBe(until);

    const after = await list(fx.managerId);
    expect(after.items.map((i) => i.id)).not.toContain(itemId);
    expect(after.counts.all).toBe(before.counts.all - 1);
    expect(after.snoozed).toBe((before.snoozed ?? 0) + 1);

    const snoozed = await list(fx.managerId, "only");
    expect(snoozed.items.find((i) => i.id === itemId)?.snoozedUntil).toBe(until);

    // Personal: someone else's list is unchanged.
    expect((await list(fx.ownerId)).items.map((i) => i.id)).toContain(itemId);

    await assignment.unsnooze(as(fx.managerId), fx.mainBranchId, itemId);
    expect((await list(fx.managerId)).items.map((i) => i.id)).toContain(itemId);

    const events = await prisma.auditEvent.findMany({
      where: { tenantId: fx.tenantId, eventName: { in: ["daily_work.snoozed", "daily_work.unsnoozed"] } },
      orderBy: { createdAt: "asc" },
    });
    expect(events.map((e) => e.eventName)).toEqual(["daily_work.snoozed", "daily_work.unsnoozed"]);
  });

  it("comes back by itself when the time passes or the task turns overdue", async () => {
    const itemId = await order({ expectedOn: addDays(businessToday("Asia/Colombo"), 5) });
    await assignment.snooze(as(fx.managerId), fx.mainBranchId, itemId, { until: inHours(2) });
    expect((await list(fx.managerId)).items.map((i) => i.id)).not.toContain(itemId);

    await prisma.purchaseOrder.update({
      where: { id: itemId.slice(3) },
      data: { expectedOn: addDays(businessToday("Asia/Colombo"), -1) },
    });
    expect((await list(fx.managerId)).items.map((i) => i.id)).toContain(itemId);

    const other = await order();
    await assignment.snooze(as(fx.managerId), fx.mainBranchId, other, { until: inHours(1) });
    await prisma.dailyWorkSnooze.updateMany({
      where: { tenantId: fx.tenantId, itemId: other },
      data: { until: new Date(Date.now() - 1000) },
    });
    expect((await list(fx.managerId)).items.map((i) => i.id)).toContain(other);
  });

  it("refuses blocked and overdue tasks, and times outside the next 3 days", async () => {
    const theirs = await order({ status: "pending_approval", createdBy: fx.managerId });
    await prisma.tenantSettings.upsert({
      where: { tenantId: fx.tenantId },
      create: { tenantId: fx.tenantId, selfApprovalRoleKeys: [] },
      update: { selfApprovalRoleKeys: [] },
    });
    await expect(
      assignment.snooze(as(fx.managerId), fx.mainBranchId, theirs, { until: inHours(1) }),
    ).rejects.toMatchObject({ response: { code: "cannot_snooze", reason: "blocked" } });

    const late = await order({ expectedOn: addDays(businessToday("Asia/Colombo"), -2) });
    await expect(
      assignment.snooze(as(fx.managerId), fx.mainBranchId, late, { until: inHours(1) }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const ok = await order();
    await expect(
      assignment.snooze(as(fx.managerId), fx.mainBranchId, ok, { until: inHours(73) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      assignment.snooze(as(fx.managerId), fx.mainBranchId, ok, { until: inHours(-1) }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("counts the counter's web tasks: mine and decisions I may make, not snoozed ones (desktop)", async () => {
    const fx2 = await createTenant(prisma, "dw-web-count");
    await prisma.userBranchRole.create({
      data: { tenantId: fx2.tenantId, branchId: fx2.mainBranchId, userId: fx2.managerId, role: RoleName.manager, roleId: null },
    });
    const me: RequestUser = {
      userId: fx2.managerId, tenantId: fx2.tenantId, email: "c@it.test", fullName: "Counter", authMethod: "cookie",
      branchRoles: [{ branchId: fx2.mainBranchId, role: RoleName.manager, roleId: null as never }],
    };
    const mk = (status: "draft" | "pending_approval" | "issued", createdBy: string) =>
      prisma.purchaseOrder.create({
        data: {
          tenantId: fx2.tenantId, branchId: fx2.mainBranchId, supplierId: fx2.supplierId,
          poNumber: `WC-${randomUUID().slice(0, 6)}`, status, createdBy,
        },
      });
    await mk("draft", fx2.managerId); // mine
    const decision = await mk("pending_approval", fx2.clerkId); // a decision I may make
    await mk("issued", fx2.clerkId); // team receiving work, not mine: not counted
    expect((await work.webTaskCount(me, fx2.mainBranchId)).count).toBe(2);

    await assignment.snooze(me, fx2.mainBranchId, `po:${decision.id}`, { until: inHours(1) });
    expect((await work.webTaskCount(me, fx2.mainBranchId)).count).toBe(1);
  });
});
