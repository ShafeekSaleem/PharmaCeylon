import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { AccessService } from "../../src/security/access.service";
import { PermissionsService } from "../../src/security/permissions.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { businessToday, addDays } from "../../src/common/business-date.util";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

describe("Daily work cross-branch scope", () => {
  const prisma = createPrisma();

  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);

  function workService() {
    return new DailyWorkService(prisma as never, new AccessService(prisma as never, permissions));
  }

  function requestUser(
    fx: TenantFixture,
    userId: string,
    branchRoles: RequestUser["branchRoles"],
  ): RequestUser {
    return {
      userId,
      tenantId: fx.tenantId,
      email: "w@it.test",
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
      })),
    });
  }

  async function pendingPo(fx: TenantFixture, branchId: string, poNumber: string, expectedOn?: Date) {
    await prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId,
        branchId,
        supplierId: fx.supplierId,
        poNumber,
        status: "pending_approval",
        createdBy: fx.managerId,
        expectedOn: expectedOn ?? businessToday("Asia/Colombo"),
      },
    });
  }

  it("merges owner-visible work across branches and aligns summary counts", async () => {
    const fx = await createTenant(prisma, "dw-owner");
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
    ]);
    await pendingPo(fx, fx.mainBranchId, "OWN-A");
    await pendingPo(fx, fx.otherBranchId, "OWN-B");

    const result = await workService().getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: fx.otherBranchId, role: RoleName.owner },
      ]),
      fx.mainBranchId,
      { filter: "all", page: 1, pageSize: 25 },
    );
    expect(result.scope).toBe("branches");
    expect(result.counts.all).toBe(2);
    expect(result.items).toHaveLength(2);
    expect(result.items.every((row) => row.branchId && row.branchName)).toBe(true);
    const summaryTotal = result.branches?.reduce((sum, row) => sum + row.counts.all, 0) ?? 0;
    expect(summaryTotal).toBe(2);
  });

  it("allows a manager on two branches and rejects one-branch managers", async () => {
    const fx = await createTenant(prisma, "dw-manager");
    await assignRoles(fx, fx.managerId, [
      { branchId: fx.mainBranchId, role: RoleName.manager },
      { branchId: fx.otherBranchId, role: RoleName.manager },
    ]);
    await expect(
      workService().getBranchesScope(
        requestUser(fx, fx.managerId, [
          { branchId: fx.mainBranchId, role: RoleName.manager },
          { branchId: fx.otherBranchId, role: RoleName.manager },
        ]),
        fx.mainBranchId,
        { filter: "all", page: 1 },
      ),
    ).resolves.toMatchObject({ scope: "branches" });

    await assignRoles(fx, fx.clerkId, [{ branchId: fx.mainBranchId, role: RoleName.manager }]);
    await expect(
      workService().getBranchesScope(
        requestUser(fx, fx.clerkId, [{ branchId: fx.mainBranchId, role: RoleName.manager }]),
        fx.mainBranchId,
        { filter: "all", page: 1 },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects pharmacists and lists cashier branches under notIncluded", async () => {
    const fx = await createTenant(prisma, "dw-pharmacist");
    const third = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: "JAFF",
        name: "Jaffna",
        timezone: "Asia/Colombo",
      },
    });
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
      { branchId: third.id, role: RoleName.cashier },
    ]);
    await pendingPo(fx, fx.mainBranchId, "MAIN-PO");
    await pendingPo(fx, fx.otherBranchId, "GALLE-PO");

    const pharmacist = await prisma.appUser.create({
      data: {
        tenantId: fx.tenantId,
        email: `ph-${fx.tenantId.slice(0, 6)}@it.test`,
        fullName: "Pharmacist",
        passwordHash: "x",
      },
    });
    await prisma.tenantMembership.create({
      data: { tenantId: fx.tenantId, userId: pharmacist.id },
    });
    await assignRoles(fx, pharmacist.id, [{ branchId: fx.mainBranchId, role: RoleName.pharmacist }]);
    await expect(
      workService().getBranchesScope(
        requestUser(fx, pharmacist.id, [{ branchId: fx.mainBranchId, role: RoleName.pharmacist }]),
        fx.mainBranchId,
        { filter: "all", page: 1 },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const ownerView = await workService().getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: fx.otherBranchId, role: RoleName.owner },
        { branchId: third.id, role: RoleName.cashier },
      ]),
      fx.mainBranchId,
      { filter: "all", page: 1 },
    );
    expect(ownerView.notIncluded).toEqual([
      expect.objectContaining({
        branchId: third.id,
        role: RoleName.cashier,
      }),
    ]);
    expect(ownerView.items.every((row) => row.branchId !== third.id)).toBe(true);
    expect(ownerView.counts.all).toBe(2);
  });

  it("ignores foreign branch ids and keeps overdue ordering across branches", async () => {
    const fx = await createTenant(prisma, "dw-cross");
    const otherTenant = await createTenant(prisma, "dw-foreign");
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
    ]);
    await pendingPo(fx, fx.mainBranchId, "DUE-LATER", addDays(businessToday("Asia/Colombo"), 3));
    await pendingPo(fx, fx.otherBranchId, "DUE-FIRST", addDays(businessToday("Asia/Colombo"), -1));

    const result = await workService().getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: fx.otherBranchId, role: RoleName.owner },
      ]),
      fx.mainBranchId,
      {
        filter: "overdue",
        page: 1,
        pageSize: 10,
        branchIds: [fx.otherBranchId, otherTenant.mainBranchId, fx.mainBranchId],
      },
    );
    expect(result.items[0]?.reference).toBe("DUE-FIRST");
    expect(result.items.some((row) => row.branchId === otherTenant.mainBranchId)).toBe(false);
  });
});