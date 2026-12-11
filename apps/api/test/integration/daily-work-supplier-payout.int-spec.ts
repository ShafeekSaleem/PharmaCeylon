import { randomUUID } from "node:crypto";
import { DesktopPosRollout, RoleName, SupplierCashPayoutStatus } from "@prisma/client";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { NotificationsService } from "../../src/notifications/notifications.service";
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

  async function goLive(fx: TenantFixture) {
    await prisma.branch.update({
      where: { id: fx.mainBranchId, tenantId: fx.tenantId },
      data: { desktopPosRollout: DesktopPosRollout.live, desktopPosLiveAt: new Date() },
    });
  }

  it("places a payable payout under At the counter at a live branch, and approval on the web", async () => {
    const fx = await createTenant(prisma, "dw-payout-live");
    await giveRole(fx, fx.managerId, RoleName.manager);
    await goLive(fx);
    const prepared = await payout(fx, SupplierCashPayoutStatus.prepared);
    const ready = await payout(fx, SupplierCashPayoutStatus.approved, { approval: true });
    const manager = asUser(fx, fx.managerId, RoleName.manager);

    const all = await payoutItems(fx, manager);
    expect(all.find((i) => i.id === `payout:${ready.id}`)).toMatchObject({
      kind: "supplier_cash_payout.execute",
      where: "counter",
    });
    expect(all.find((i) => i.id === `payout:${prepared.id}`)).toMatchObject({
      kind: "supplier_cash_payout.approve",
      where: "web",
    });

    const counter = await work.get(manager, fx.mainBranchId, { filter: "counter", page: 1, pageSize: 50 });
    const counterPayouts = counter.items.filter((i) => i.kind.startsWith("supplier_cash_payout."));
    expect(counterPayouts.map((i) => i.id)).toEqual([`payout:${ready.id}`]);
    expect(counter.counts.counter).toBeGreaterThanOrEqual(1);
  });

  it("keeps a payable payout on the web before the branch goes live", async () => {
    const fx = await createTenant(prisma, "dw-payout-not-live");
    await giveRole(fx, fx.managerId, RoleName.manager);
    const ready = await payout(fx, SupplierCashPayoutStatus.approved, { approval: true });
    const manager = asUser(fx, fx.managerId, RoleName.manager);

    const [item] = await payoutItems(fx, manager);
    expect(item).toMatchObject({ id: `payout:${ready.id}`, where: "web" });
    const counter = await work.get(manager, fx.mainBranchId, { filter: "counter", page: 1, pageSize: 50 });
    expect(counter.items.filter((i) => i.kind.startsWith("supplier_cash_payout."))).toEqual([]);
  });

  describe("notifications", () => {
    const notifications = () => new NotificationsService(prisma as never, permissions, work as never);

    async function payoutNotifications(fx: TenantFixture, who: RequestUser) {
      // Stands for a read after the 20-second refresh limit (N1 #391: kept in the database).
      await prisma.notificationRefresh.deleteMany({ where: { tenantId: fx.tenantId } });
      await notifications().list(who, fx.mainBranchId, { status: "all", take: 100 });
      return prisma.notification.findMany({
        where: {
          tenantId: fx.tenantId,
          recipientUserId: who.userId,
          branchId: fx.mainBranchId,
          source: "operational_scan",
          dedupeKey: { contains: ":work:payout:" },
          resolvedAt: null,
        },
      });
    }

    it("tells someone who may pay suppliers that an approved payout waits at the counter", async () => {
      const fx = await createTenant(prisma, "dw-payout-notify");
      await giveRole(fx, fx.managerId, RoleName.manager);
      await goLive(fx);
      const ready = await payout(fx, SupplierCashPayoutStatus.approved, { approval: true });

      const rows = await payoutNotifications(fx, asUser(fx, fx.managerId, RoleName.manager));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        dedupeKey: `operational:${fx.mainBranchId}:work:payout:${ready.id}:supplier_cash_payout.execute`,
        entityType: "supplier_cash_payout",
        entityId: ready.id,
        requiresAction: true,
      });
      expect(rows[0].title).toBe(`Approved — waiting at the counter · ${ready.payoutNumber}`);
    });

    it("raises nothing before the branch is live or for staff who cannot pay suppliers", async () => {
      const notLive = await createTenant(prisma, "dw-payout-notify-off");
      await giveRole(notLive, notLive.managerId, RoleName.manager);
      await payout(notLive, SupplierCashPayoutStatus.approved, { approval: true });
      expect(
        await payoutNotifications(notLive, asUser(notLive, notLive.managerId, RoleName.manager)),
      ).toEqual([]);

      const live = await createTenant(prisma, "dw-payout-notify-cashier");
      await giveRole(live, live.clerkId, RoleName.cashier);
      await goLive(live);
      await payout(live, SupplierCashPayoutStatus.approved, { approval: true });
      expect(await payoutNotifications(live, asUser(live, live.clerkId, RoleName.cashier))).toEqual([]);
    });
  });
});
