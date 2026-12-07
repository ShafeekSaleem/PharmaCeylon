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
    assignments: Array<{ branchId: string; role: RoleName; roleId?: string | null }>,
  ) {
    await prisma.userBranchRole.deleteMany({ where: { tenantId: fx.tenantId, userId } });
    await prisma.userBranchRole.createMany({
      data: assignments.map((row) => ({
        tenantId: fx.tenantId,
        branchId: row.branchId,
        userId,
        role: row.role,
        roleId: row.roleId ?? null,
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
    expect(result.truncated).toBe(false);
    expect(result.items.every((row) => row.branchId && row.branchName)).toBe(true);
    const summaryTotal = result.branches?.reduce((sum, row) => sum + row.counts.all, 0) ?? 0;
    expect(summaryTotal).toBe(2);
  });

  it("applies Module, Stage and Urgency filters on the server without flagging truncation", async () => {
    const fx = await createTenant(prisma, "dw-narrow");
    const roles = [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
    ];
    await assignRoles(fx, fx.ownerId, roles);
    await pendingPo(fx, fx.mainBranchId, "NAR-A");
    await pendingPo(fx, fx.otherBranchId, "NAR-B");
    const user = requestUser(fx, fx.ownerId, roles);
    const read = (extra: object) =>
      workService().getBranchesScope(user, fx.mainBranchId, {
        filter: "all",
        page: 1,
        pageSize: 25,
        ...extra,
      });

    const purchasing = await read({ modules: ["purchasing"], stages: ["pending_decision"] });
    expect(purchasing.items.map((row) => row.reference).sort()).toEqual(["NAR-A", "NAR-B"]);
    expect(purchasing.total).toBe(2);
    expect(purchasing.truncated).toBe(false);

    const transfers = await read({ modules: ["transfers"] });
    expect(transfers.items).toHaveLength(0);
    expect(transfers.total).toBe(0);
    // Chip counts stay the view's counts; only the list narrows.
    expect(transfers.counts.all).toBe(2);
    expect(transfers.truncated).toBe(false);

    const overdue = await read({ urgencies: ["overdue"] });
    expect(overdue.items).toHaveLength(0);
    expect(overdue.truncated).toBe(false);
  });

  it("flags truncation when the snapshot cap is below scoped counts", async () => {
    const fx = await createTenant(prisma, "dw-trunc");
    await assignRoles(fx, fx.ownerId, [{ branchId: fx.mainBranchId, role: RoleName.owner }]);
    await Promise.all([
      pendingPo(fx, fx.mainBranchId, "CAP-1"),
      pendingPo(fx, fx.mainBranchId, "CAP-2"),
      pendingPo(fx, fx.mainBranchId, "CAP-3"),
    ]);
    const second = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: "CAP2",
        name: "Cap Two",
        timezone: "Asia/Colombo",
      },
    });
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: second.id, role: RoleName.owner },
    ]);

    const result = await workService().getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: second.id, role: RoleName.owner },
      ]),
      fx.mainBranchId,
      { filter: "all", page: 1, pageSize: 25 },
      { snapshotCap: 2 },
    );
    expect(result.counts.all).toBe(3);
    expect(result.items).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.branches?.find((b) => b.branchId === fx.mainBranchId)?.truncated).toBe(true);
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

  it("puts pharmacist and custom roles in notIncluded without their counts", async () => {
    const fx = await createTenant(prisma, "dw-mix");
    const third = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: "JAFF",
        name: "Jaffna",
        timezone: "Asia/Colombo",
      },
    });
    const customRole = await prisma.role.create({
      data: {
        tenantId: fx.tenantId,
        name: "Floor lead",
        key: "floor_lead",
        isLocked: false,
      },
    });
    const fourth = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: "FLOOR",
        name: "Floor",
        timezone: "Asia/Colombo",
      },
    });
    await assignRoles(fx, fx.managerId, [
      { branchId: fx.mainBranchId, role: RoleName.manager },
      { branchId: third.id, role: RoleName.manager },
      { branchId: fx.otherBranchId, role: RoleName.pharmacist },
      { branchId: fourth.id, role: RoleName.custom, roleId: customRole.id },
    ]);
    await pendingPo(fx, fx.mainBranchId, "MAIN-PO");

    const pharmacistUser = await prisma.appUser.create({
      data: {
        tenantId: fx.tenantId,
        email: `ph-${fx.tenantId.slice(0, 6)}@it.test`,
        fullName: "Pharmacist",
        passwordHash: "x",
      },
    });
    await prisma.tenantMembership.create({
      data: { tenantId: fx.tenantId, userId: pharmacistUser.id },
    });
    await assignRoles(fx, pharmacistUser.id, [{ branchId: fx.mainBranchId, role: RoleName.pharmacist }]);
    await expect(
      workService().getBranchesScope(
        requestUser(fx, pharmacistUser.id, [{ branchId: fx.mainBranchId, role: RoleName.pharmacist }]),
        fx.mainBranchId,
        { filter: "all", page: 1 },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const managerView = await workService().getBranchesScope(
      requestUser(fx, fx.managerId, [
        { branchId: fx.mainBranchId, role: RoleName.manager },
        { branchId: fx.otherBranchId, role: RoleName.pharmacist },
        { branchId: third.id, role: RoleName.manager },
        { branchId: fourth.id, role: RoleName.custom },
      ]),
      fx.mainBranchId,
      {
        filter: "all",
        page: 1,
        branchIds: [fx.mainBranchId, fx.otherBranchId, third.id, fourth.id],
      },
    );
    expect(managerView.notIncluded?.map((row) => row.branchId).sort()).toEqual(
      [fx.otherBranchId, fourth.id].sort(),
    );
    expect(managerView.items.every((row) => row.branchId !== fx.otherBranchId)).toBe(true);
    expect(managerView.counts.all).toBe(1);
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

  it("excludes inactive branches from the active-branch list", async () => {
    const fx = await createTenant(prisma, "dw-inactive");
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
    ]);
    await pendingPo(fx, fx.mainBranchId, "ACTIVE");
    await pendingPo(fx, fx.otherBranchId, "INACTIVE");
    await prisma.branch.update({
      where: { id: fx.otherBranchId },
      data: { isActive: false },
    });

    const result = await workService().getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: fx.otherBranchId, role: RoleName.owner },
      ]),
      fx.mainBranchId,
      { filter: "all", page: 1 },
    );
    expect(result.branches?.map((b) => b.branchId)).toEqual([fx.mainBranchId]);
    expect(result.counts.all).toBe(1);
  });

  it("drops a failing branch from totals and marks it error", async () => {
    const fx = await createTenant(prisma, "dw-fail");
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
    ]);
    await pendingPo(fx, fx.mainBranchId, "MAIN-OK");
    await pendingPo(fx, fx.otherBranchId, "OTHER-HIDDEN");

    const service = workService();
    const original = service.get.bind(service);
    jest.spyOn(service, "get").mockImplementation((user, branchId, query, opts) => {
      if (branchId === fx.otherBranchId) {
        return Promise.reject(new Error("simulated branch failure"));
      }
      return original(user, branchId, query, opts);
    });

    const result = await service.getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: fx.otherBranchId, role: RoleName.owner },
      ]),
      fx.mainBranchId,
      { filter: "all", page: 1 },
    );
    jest.restoreAllMocks();

    expect(result.branches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ branchId: fx.mainBranchId, status: "ok" }),
        expect.objectContaining({ branchId: fx.otherBranchId, status: "error" }),
      ]),
    );
    expect(result.counts.all).toBe(1);
    expect(result.items.every((row) => row.branchId !== fx.otherBranchId)).toBe(true);
  });

  it("includes a branch when manager and cashier rows exist, regardless of row order", async () => {
    const fx = await createTenant(prisma, "dw-dual-role");
    const third = await prisma.branch.create({
      data: {
        tenantId: fx.tenantId,
        code: "DUAL",
        name: "Dual role",
        timezone: "America/New_York",
      },
    });
    await prisma.userBranchRole.deleteMany({ where: { tenantId: fx.tenantId, userId: fx.managerId } });
    await prisma.userBranchRole.createMany({
      data: [
        {
          tenantId: fx.tenantId,
          branchId: fx.mainBranchId,
          userId: fx.managerId,
          role: RoleName.manager,
        },
        {
          tenantId: fx.tenantId,
          branchId: fx.otherBranchId,
          userId: fx.managerId,
          role: RoleName.manager,
        },
        {
          tenantId: fx.tenantId,
          branchId: third.id,
          userId: fx.managerId,
          role: RoleName.cashier,
        },
        {
          tenantId: fx.tenantId,
          branchId: third.id,
          userId: fx.managerId,
          role: RoleName.manager,
        },
      ],
    });
    await pendingPo(fx, third.id, "DUAL-PO");
    await pendingPo(fx, fx.mainBranchId, "M1");

    const cashierFirst = requestUser(fx, fx.managerId, [
      { branchId: fx.mainBranchId, role: RoleName.manager },
      { branchId: fx.otherBranchId, role: RoleName.manager },
      { branchId: third.id, role: RoleName.cashier },
      { branchId: third.id, role: RoleName.manager },
    ]);
    const managerFirst = requestUser(fx, fx.managerId, [
      { branchId: third.id, role: RoleName.manager },
      { branchId: third.id, role: RoleName.cashier },
      { branchId: fx.mainBranchId, role: RoleName.manager },
      { branchId: fx.otherBranchId, role: RoleName.manager },
    ]);

    for (const request of [cashierFirst, managerFirst]) {
      const result = await workService().getBranchesScope(request, fx.mainBranchId, {
        filter: "all",
        page: 1,
      });
      expect(result.notIncluded?.some((row) => row.branchId === third.id)).toBe(false);
      expect(result.branches?.some((row) => row.branchId === third.id && row.status === "ok")).toBe(
        true,
      );
      expect(result.items.some((row) => row.branchId === third.id)).toBe(true);
    }
  });

  it("rejects a manager with duplicate rows on only one overview branch", async () => {
    const fx = await createTenant(prisma, "dw-dup-manager");
    await assignRoles(fx, fx.managerId, [{ branchId: fx.mainBranchId, role: RoleName.manager }]);
    await expect(
      workService().getBranchesScope(
        requestUser(fx, fx.managerId, [
          { branchId: fx.mainBranchId, role: RoleName.manager },
          { branchId: fx.mainBranchId, role: RoleName.manager },
        ]),
        fx.mainBranchId,
        { filter: "all", page: 1 },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("surfaces earliest due from scoped items", async () => {
    const fx = await createTenant(prisma, "dw-earliest");
    await assignRoles(fx, fx.ownerId, [
      { branchId: fx.mainBranchId, role: RoleName.owner },
      { branchId: fx.otherBranchId, role: RoleName.owner },
    ]);
    await pendingPo(fx, fx.mainBranchId, "LATE", addDays(businessToday("Asia/Colombo"), 5));
    await pendingPo(fx, fx.mainBranchId, "EARLY", addDays(businessToday("Asia/Colombo"), 1));
    await pendingPo(fx, fx.otherBranchId, "NONE");

    const result = await workService().getBranchesScope(
      requestUser(fx, fx.ownerId, [
        { branchId: fx.mainBranchId, role: RoleName.owner },
        { branchId: fx.otherBranchId, role: RoleName.owner },
      ]),
      fx.mainBranchId,
      { filter: "all", page: 1 },
    );
    const main = result.branches?.find((b) => b.branchId === fx.mainBranchId);
    expect(main?.earliestDueAt).not.toBeNull();
    expect(
      result.branches?.find((b) => b.branchId === fx.otherBranchId)?.earliestDueAt,
    ).not.toBeNull();
  });
});