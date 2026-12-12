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
import { batchTotals, createPrisma, createStockedBatch, createTenant, type TenantFixture } from "../fixtures";

/**
 * T1 #275, from P1 #47 ("no approval by task status mutation") and W3 #65 ("assignment and
 * priority changes cannot bypass self-approval, clinical or physical-execution requirements").
 *
 * Daily work has exactly four writes: assignment, priority, escalation and snooze. None of them
 * may approve, post or otherwise move the document the task points at, and assigning an approval
 * to the person who asked for it must not let them approve it.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
const access = new AccessService(prisma as never, permissions);
const stock = new StockService();
const approvals = new ManagementApprovalsService(access, audit);
const notifications = {
  notifyByPermission: jest.fn().mockResolvedValue(1),
  notifyUser: jest.fn().mockResolvedValue(undefined),
  refreshApprovers: jest.fn().mockResolvedValue(undefined),
};
const adjustments = new AdjustmentService(
  prisma as never,
  new InventoryService(prisma as never, audit, stock, new StockReadService(prisma as never)),
  notifications as never,
  audit,
  access,
  approvals,
);
const work = new DailyWorkService(prisma as never, access);
const assignment = new DailyWorkAssignmentService(prisma as never, access, work, audit);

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
  fx = await createTenant(prisma, "t1-dw-never-approves");
  await prisma.userBranchRole.createMany({
    data: [
      { tenantId: fx.tenantId, branchId: branch(), userId: fx.ownerId, role: RoleName.owner },
      { tenantId: fx.tenantId, branchId: branch(), userId: fx.managerId, role: RoleName.manager },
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
  return { id: result.heldAdjustment.id, batchId, itemId: `adjustment:${result.heldAdjustment.id}` };
}

async function documentState(id: string, batchId: string) {
  const row = await prisma.heldAdjustment.findFirstOrThrow({ where: { tenantId: fx.tenantId, id } });
  return {
    status: row.status,
    decidedBy: row.decidedBy,
    executionApprovalId: row.executionApprovalId,
    executedBy: row.executedBy,
    stock: await batchTotals(prisma, batchId),
    approvals: await prisma.managementApproval.count({ where: { tenantId: fx.tenantId, documentId: id } }),
  };
}

describe("T1: Daily work writes never approve or move the document", () => {
  it("assignment, priority, escalation and snooze leave the write-off waiting, unapproved and unposted", async () => {
    const c = await heldWriteOff();
    const before = await documentState(c.id, c.batchId);
    expect(before.status).toBe("awaiting_approval");
    expect(before.approvals).toBe(0);

    let item = await assignment.putPriority(owner(), branch(), c.itemId, {
      level: 2,
      reason: "Needed before the auditor visits",
      expectedVersion: 0,
    });
    item = await assignment.putAssignment(owner(), branch(), c.itemId, {
      assigneeId: fx.ownerId,
      expectedVersion: item.assignmentVersion,
    });
    item = await assignment.escalate(owner(), branch(), c.itemId, {
      reason: "Still waiting",
      expectedVersion: item.assignmentVersion,
    });
    await assignment.snooze(owner(), branch(), c.itemId, {
      until: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    await assignment.unsnooze(owner(), branch(), c.itemId);

    expect(await documentState(c.id, c.batchId)).toEqual(before);
    // The task still asks for the same decision.
    const again = await work.findItem(owner(), branch(), c.itemId);
    expect(again?.kind).toBe("held_adjustment.approve");
  });

  it("refuses to assign an approval to the person who asked for it, and they still cannot approve", async () => {
    const c = await heldWriteOff();
    await expect(
      assignment.putAssignment(owner(), branch(), c.itemId, { assigneeId: fx.managerId, expectedVersion: 0 }),
    ).rejects.toMatchObject({ response: { code: "not_eligible", reason: "requester_cannot_approve" } });

    // Even had it been assigned, the domain action rechecks self-approval itself.
    const review = (await adjustments.listHeld(fx.tenantId, branch(), true)).find((row) => row.id === c.id)!
      .approvalReview;
    await expect(
      adjustments.accept(manager(), branch(), c.id, { approvalId: randomUUID(), ...review }),
    ).rejects.toThrow();
    expect((await documentState(c.id, c.batchId)).status).toBe("awaiting_approval");

    // Someone else may approve it; that, not a Daily work write, is what moves it on.
    await adjustments.accept(owner(), branch(), c.id, { approvalId: randomUUID(), ...review });
    expect((await documentState(c.id, c.batchId)).status).toBe("approved");
    expect((await batchTotals(prisma, c.batchId)).onHand).toBe(20);
  });
});
