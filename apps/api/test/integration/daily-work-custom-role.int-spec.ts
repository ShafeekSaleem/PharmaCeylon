import { randomUUID } from "node:crypto";
import { RoleName } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { DailyWorkAssignmentService } from "../../src/dashboard/daily-work-assignment.service";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/**
 * W3 #65 / W11 #145: Daily work for a person whose role at the branch is a tenant-defined
 * (custom) role. Team work and assignee eligibility follow the role's permissions, not a
 * built-in role name.
 */
describe("Daily work with a custom role", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
  const access = new AccessService(prisma as never, permissions);
  const work = new DailyWorkService(prisma as never, access);
  const assignment = new DailyWorkAssignmentService(prisma as never, access, work, new AuditService(prisma as never));

  let fx: TenantFixture;
  let roleId: string;
  let receiveId: string;
  let approveId: string;

  const asUser = (userId: string, role: RoleName, rid: string | null): RequestUser => ({
    userId,
    tenantId: fx.tenantId,
    email: "custom-role@it.test",
    fullName: "Custom role",
    authMethod: "cookie",
    branchRoles: [{ branchId: fx.mainBranchId, role, roleId: rid as never }],
  });
  const receiver = () => asUser(fx.clerkId, RoleName.custom, roleId);
  const manager = () => asUser(fx.managerId, RoleName.manager, null);

  beforeAll(async () => {
    fx = await createTenant(prisma, "dw-custom-role");
    await prisma.permission.createMany({
      skipDuplicates: true,
      data: ["purchasing.view", "purchasing.receive", "transfers.view", "inventory.view", "stocktakes.use", "returns.view"].map((key) => ({ key, module: "purchasing", label: key, description: key })),
    });
    const role = await prisma.role.create({
      data: {
        tenantId: fx.tenantId,
        key: `goods-in-${randomUUID().slice(0, 6)}`,
        name: "Goods in",
        permissions: {
          create: ["purchasing.view", "purchasing.receive"].map((permissionKey) => ({
            tenantId: fx.tenantId,
            permissionKey,
          })),
        },
      },
    });
    roleId = role.id;
    await prisma.userBranchRole.createMany({
      data: [
        { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.clerkId, role: RoleName.custom, roleId },
        { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.managerId, role: RoleName.manager, roleId: null },
      ],
    });
    const po = (status: "issued" | "pending_approval") =>
      prisma.purchaseOrder.create({
        data: {
          tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
          poNumber: `CR-${randomUUID().slice(0, 6)}`, status, createdBy: fx.managerId,
        },
      });
    receiveId = `po:${(await po("issued")).id}`;
    approveId = `po:${(await po("pending_approval")).id}`;
  });

  it("shows unassigned work the role may do under Team", async () => {
    const res = await work.get(receiver(), fx.mainBranchId, { filter: "team", page: 1 }, { snapshot: true });
    expect(res.items.map((i) => i.id)).toEqual([receiveId]);
    expect(res.counts.team).toBe(1);
  });

  it("leaves out what the role may not do, so Team never widens access", async () => {
    const res = await work.get(receiver(), fx.mainBranchId, { filter: "all", page: 1 }, { snapshot: true });
    expect(res.items.map((i) => i.id)).not.toContain(approveId);
  });

  it("gives a view-only custom role no Team work: every source needs an action permission", async () => {
    const viewer = await prisma.role.create({
      data: {
        tenantId: fx.tenantId,
        key: `viewer-${randomUUID().slice(0, 6)}`,
        name: "Viewer",
        permissions: {
          create: ["purchasing.view", "transfers.view", "inventory.view", "returns.view"].map((permissionKey) => ({
            tenantId: fx.tenantId,
            permissionKey,
          })),
        },
      },
    });
    await prisma.userBranchRole.create({
      data: { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, role: RoleName.custom, roleId: viewer.id },
    });
    const res = await work.get(asUser(fx.ownerId, RoleName.custom, viewer.id), fx.mainBranchId, { filter: "all", page: 1 }, { snapshot: true });
    expect(res.items).toEqual([]);
    expect(res.counts.team).toBe(0);
  });

  it("offers the custom-role person as an assignee only for steps their permissions cover", async () => {
    const forReceive = await assignment.listAssignees(manager(), fx.mainBranchId, receiveId);
    expect(forReceive.find((c) => c.id === fx.clerkId)).toMatchObject({ eligible: true, role: "Goods in" });

    const forApprove = await assignment.listAssignees(manager(), fx.mainBranchId, approveId);
    expect(forApprove.find((c) => c.id === fx.clerkId)).toMatchObject({
      eligible: false,
      reason: "missing_permission",
    });
  });

  it("puts work a manager assigned to the custom-role person under their My work", async () => {
    const item = (await work.get(manager(), fx.mainBranchId, { filter: "all", page: 1 }, { snapshot: true })).items.find(
      (i) => i.id === receiveId,
    )!;
    await assignment.putAssignment(manager(), fx.mainBranchId, receiveId, {
      assigneeId: fx.clerkId,
      expectedVersion: item.assignmentVersion,
    });
    const mine = await work.get(receiver(), fx.mainBranchId, { filter: "mine", page: 1 }, { snapshot: true });
    expect(mine.items.map((i) => i.id)).toEqual([receiveId]);
    const team = await work.get(receiver(), fx.mainBranchId, { filter: "team", page: 1 }, { snapshot: true });
    expect(team.counts.team).toBe(0);
  });
});
