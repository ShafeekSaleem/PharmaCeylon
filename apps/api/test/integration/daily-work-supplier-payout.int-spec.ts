import { randomUUID } from "node:crypto";
import { RoleName, SupplierCashPayoutStatus } from "@prisma/client";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

describe("Daily work supplier cash payouts", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
  const work = new DailyWorkService(prisma as never, new AccessService(prisma as never, permissions));

  const asUser = (fx: TenantFixture, userId: string, role: RoleName): RequestUser => ({
    userId,
    tenantId: fx.tenantId,
    email: "payout-work@test",
    fullName: "Worker",
    authMethod: "cookie",
    branchRoles: [{ branchId: fx.mainBranchId, role, roleId: null as never }],
  });

  async function giveRole(fx: TenantFixture, userId: string, role: RoleName) {
    await prisma.userBranchRole.deleteMany({ where: { tenantId: fx.tenantId, userId } });
    await prisma.userBranchRole.create({
      data: { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId, role, roleId: null },
    });
  }

  let seq = 0;
  /** One open payout per supplier and branch is a database rule, so each row gets its own supplier. */
  async function payout(
    fx: TenantFixture,
    status: SupplierCashPayoutStatus,
    opts: { approval?: boolean; branchId?: string } = {},
  ) {
    seq += 1;
    const supplier = await prisma.supplier.create({
      data: { tenantId: fx.tenantId, code: `PAY-${seq}-${randomUUID().slice(0, 4)}`, name: `Payout supplier ${seq}` },
    });
    return prisma.supplierCashPayout.create({
      data: {
        tenantId: fx.tenantId,
        branchId: opts.branchId ?? fx.mainBranchId,
        supplierId: supplier.id,
        payoutNumber: `PAY-${seq}-${randomUUID().slice(0, 4)}`,
        status,
        amount: "1500.00",
        paidOn: new Date(),
        requestedBy: fx.clerkId,
        executionApprovalId: opts.approval ? randomUUID() : null,
        // The table's shape check ties these columns to the status.
        ...(status === SupplierCashPayoutStatus.executed
          ? { supplierPaymentId: randomUUID(), executedBy: fx.managerId, executedAt: new Date() }
          : {}),
        ...(status === SupplierCashPayoutStatus.cancelled ? { cancelledAt: new Date() } : {}),
      },
    });
  }

  async function payoutItems(fx: TenantFixture, who: RequestUser) {
    const res = await work.get(who, fx.mainBranchId, { filter: "all", page: 1, pageSize: 50 }, { snapshot: true });
    return res.items.filter((i) => i.kind.startsWith("supplier_cash_payout."));
  }

  it("lists a prepared payout to an approver as a decision, with its requester", async () => {
    const fx = await createTenant(prisma, "dw-payout-approve");
    await giveRole(fx, fx.managerId, RoleName.manager);
    const row = await payout(fx, SupplierCashPayoutStatus.prepared);

    const items = await payoutItems(fx, asUser(fx, fx.managerId, RoleName.manager));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: `payout:${row.id}`,
      kind: "supplier_cash_payout.approve",
      approval: true,
      reference: row.payoutNumber,
    });
    expect(items[0].requester?.id).toBe(fx.clerkId);
  });

  it("lists an approved payout as payable only once its execution evidence exists", async () => {
    const fx = await createTenant(prisma, "dw-payout-execute");
    await giveRole(fx, fx.managerId, RoleName.manager);
    await payout(fx, SupplierCashPayoutStatus.approved, { approval: false });
    const ready = await payout(fx, SupplierCashPayoutStatus.approved, { approval: true });

    const items = await payoutItems(fx, asUser(fx, fx.managerId, RoleName.manager));
    expect(items.map((i) => i.id)).toEqual([`payout:${ready.id}`]);
    expect(items[0]).toMatchObject({ kind: "supplier_cash_payout.execute", approval: false });
  });

  it("leaves out finished, cancelled and other-branch payouts", async () => {
    const fx = await createTenant(prisma, "dw-payout-closed");
    await giveRole(fx, fx.managerId, RoleName.manager);
    await payout(fx, SupplierCashPayoutStatus.executed, { approval: true });
    await payout(fx, SupplierCashPayoutStatus.cancelled);
    await payout(fx, SupplierCashPayoutStatus.prepared, { branchId: fx.otherBranchId });

    expect(await payoutItems(fx, asUser(fx, fx.managerId, RoleName.manager))).toEqual([]);
  });

  it("shows nothing to staff who can neither approve nor pay suppliers", async () => {
    const fx = await createTenant(prisma, "dw-payout-denied");
    await giveRole(fx, fx.clerkId, RoleName.cashier);
    await payout(fx, SupplierCashPayoutStatus.prepared);
    await payout(fx, SupplierCashPayoutStatus.approved, { approval: true });

    expect(await payoutItems(fx, asUser(fx, fx.clerkId, RoleName.cashier))).toEqual([]);
  });
});
