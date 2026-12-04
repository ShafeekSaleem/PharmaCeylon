import { ForbiddenException, HttpException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { DailyWorkAssignmentService } from "../../src/dashboard/daily-work-assignment.service";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { AccessService } from "../../src/security/access.service";
import { PermissionsService } from "../../src/security/permissions.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

describe("Daily work assignment", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);

  function services() {
    const access = new AccessService(prisma as never, permissions);
    const work = new DailyWorkService(prisma as never, access);
    const assignment = new DailyWorkAssignmentService(prisma as never, access, work, {
      log: jest.fn(),
    } as never);
    return { work, assignment, access };
  }

  function user(
    fx: TenantFixture,
    userId: string,
    branchRoles: RequestUser["branchRoles"],
  ): RequestUser {
    return {
      userId,
      tenantId: fx.tenantId,
      email: "dw@test",
      fullName: "Worker",
      authMethod: "cookie",
      branchRoles,
    };
  }

  async function assignRoles(
    fx: TenantFixture,
    userId: string,
    assignments: Array<{ branchId: string; role: RoleName }>,
  ) {
    await prisma.userBranchRole.deleteMany({ where: { tenantId: fx.tenantId, userId } });
    await prisma.userBranchRole.createMany({
      data: assignments.map((row) => ({
        tenantId: fx.tenantId,
        branchId: row.branchId,
        userId,
        role: row.role,
        roleId: null,
      })),
    });
  }

  async function pendingPo(fx: TenantFixture, branchId: string, poNumber: string) {
    await prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId,
        branchId,
        supplierId: fx.supplierId,
        poNumber,
        status: "pending_approval",
        createdBy: fx.managerId,
      },
    });
  }

  async function findPoItem(fx: TenantFixture, branchId: string, actorId: string) {
    const { work } = services();
    const list = await work.get(
      user(fx, actorId, [{ branchId, role: RoleName.owner }]),
      branchId,
      { filter: "approvals", page: 1, pageSize: 25 },
      { snapshot: true },
    );
    const row = list.items.find((item) => item.kind === "purchase_order.approve");
    expect(row).toBeDefined();
    return row!;
  }

  it("assigns, audits, and returns enriched fields on the item", async () => {
    const fx = await createTenant(prisma, "dw-assign");
    await assignRoles(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]);
    await assignRoles(fx, fx.managerId, [{ branchId: fx.mainBranchId, role: RoleName.manager }]);
    await pendingPo(fx, fx.mainBranchId, "ASN-1");
    const item = await findPoItem(fx, fx.mainBranchId, fx.ownerId);
    const { assignment } = services();

    const updated = await assignment.putAssignment(
      user(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]),
      fx.mainBranchId,
      item.id,
      { assigneeId: fx.ownerId, expectedVersion: 0 },
    );
    expect(updated.assignee?.id).toBe(fx.ownerId);
    expect(updated.assignmentVersion).toBe(1);
    expect(updated.mine).toBe(true);

    const state = await prisma.dailyWorkItemState.findUnique({
      where: {
        tenantId_branchId_itemId: {
          tenantId: fx.tenantId,
          branchId: fx.mainBranchId,
          itemId: item.id,
        },
      },
    });
    expect(state?.assigneeUserId).toBe(fx.ownerId);
    const audits = await prisma.auditEvent.findMany({
      where: { tenantId: fx.tenantId, entityName: "daily_work_item", entityId: state!.id },
    });
    expect(audits.some((row) => row.eventName === "daily_work.assigned")).toBe(true);
  });

  it("marks the requester ineligible for approval tasks", async () => {
    const fx = await createTenant(prisma, "dw-requester");
    await assignRoles(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]);
    await assignRoles(fx, fx.managerId, [{ branchId: fx.mainBranchId, role: RoleName.manager }]);
    await pendingPo(fx, fx.mainBranchId, "ASN-2");
    const item = await findPoItem(fx, fx.mainBranchId, fx.ownerId);
    const { assignment } = services();
    const assignees = await assignment.listAssignees(
      user(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]),
      fx.mainBranchId,
      item.id,
    );
    const requester = assignees.find((row) => row.id === fx.managerId);
    expect(requester?.eligible).toBe(false);
    expect(requester?.reason).toBe("requester_cannot_approve");
  });

  it("returns 403 for pharmacists and 409 on version mismatch", async () => {
    const fx = await createTenant(prisma, "dw-perm");
    await assignRoles(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]);
    await assignRoles(fx, fx.clerkId, [{ branchId: fx.mainBranchId, role: RoleName.pharmacist }]);
    await assignRoles(fx, fx.managerId, [{ branchId: fx.mainBranchId, role: RoleName.manager }]);
    await pendingPo(fx, fx.mainBranchId, "ASN-3");
    const item = await findPoItem(fx, fx.mainBranchId, fx.ownerId);
    const { assignment } = services();
    await expect(
      assignment.putAssignment(
        user(fx, fx.clerkId, [{ branchId: fx.mainBranchId, role: RoleName.pharmacist }]),
        fx.mainBranchId,
        item.id,
        { assigneeId: fx.clerkId, expectedVersion: 0 },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await assignment.putAssignment(
      user(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]),
      fx.mainBranchId,
      item.id,
      { assigneeId: fx.ownerId, expectedVersion: 0 },
    );
    await expect(
      assignment.putAssignment(
        user(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]),
        fx.mainBranchId,
        item.id,
        { assigneeId: null, expectedVersion: 0 },
      ),
    ).rejects.toBeInstanceOf(HttpException);
  });
});