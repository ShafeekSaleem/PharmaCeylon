import { RoleName } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { CategoryTaxonomyService } from "../../src/catalog/category-taxonomy.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import {
  PRACTICE_CUSTOMERS,
  PRACTICE_PRODUCTS,
} from "../../src/practice/practice-sample";
import { PracticeService } from "../../src/practice/practice.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/**
 * OB1 D2: the practice pharmacy is its own workspace. Only an owner makes, resets or deletes it;
 * anyone in the pharmacy can open it as a stand-in with their most senior role; its sample
 * stock goes through the stock service; and nothing in it touches the real pharmacy.
 */
const prisma = createPrisma();
const sessions: Array<{ userId: string; tenantId: string }> = [];
const signedOut: string[] = [];
const auth = {
  issueTenantSession: async (userId: string, tenantId: string) => {
    sessions.push({ userId, tenantId });
    return { userId, tenantId } as never;
  },
  logoutAll: async (userId: string) => {
    signedOut.push(userId);
  },
};
const service = new PracticeService(
  prisma as never,
  auth as never,
  new AuditService(prisma as never),
  new CategoryTaxonomyService(prisma as never),
  new StockService(),
  { invalidate: () => undefined } as never,
);

let fx: TenantFixture;
const as = (userId: string, tenantId = fx.tenantId): RequestUser => ({
  userId,
  tenantId,
  email: "it@example.test",
  fullName: "it",
  branchRoles: [],
  authMethod: "cookie",
});

beforeAll(async () => {
  fx = await createTenant(prisma as never, "practice");
  const roles: Array<[string, RoleName, string]> = [
    [fx.ownerId, RoleName.owner, fx.mainBranchId],
    [fx.managerId, RoleName.manager, fx.mainBranchId],
    [fx.clerkId, RoleName.cashier, fx.mainBranchId],
    [fx.clerkId, RoleName.pharmacist, fx.otherBranchId],
  ];
  for (const [userId, role, branchId] of roles)
    await prisma.userBranchRole.create({
      data: { tenantId: fx.tenantId, userId, role, branchId },
    });
});

afterAll(async () => prisma.$disconnect());

describe("practice pharmacy", () => {
  let practiceId: string;

  it("only an owner can make it", async () => {
    await expect(service.create(as(fx.managerId))).rejects.toThrow(
      "Only an owner",
    );
    const view = await service.create(as(fx.ownerId));
    expect(view.practice).toMatchObject({
      status: "ready",
      products: PRACTICE_PRODUCTS.length,
      customers: PRACTICE_CUSTOMERS.length,
      usedBy: 1,
    });
    practiceId = view.practice!.id;
    await expect(service.create(as(fx.ownerId))).rejects.toThrow(
      "already set up",
    );
  });

  it("fills a separate workspace, with stock through the ledger and nothing in the real one", async () => {
    const tenant = await prisma.tenant.findUniqueOrThrow({
      where: { id: practiceId },
    });
    expect(tenant.practiceOfTenantId).toBe(fx.tenantId);
    const ledger = await prisma.stockLedger.aggregate({
      where: { tenantId: practiceId },
      _sum: { qtyDelta: true },
    });
    expect(ledger._sum.qtyDelta).toBe(
      PRACTICE_PRODUCTS.reduce((n, p) => n + p.qty, 0),
    );
    const owed = await prisma.customerOpeningBalance.count({
      where: { tenantId: practiceId },
    });
    expect(owed).toBe(PRACTICE_CUSTOMERS.filter((c) => c.owes).length);
    expect(
      await prisma.product.count({
        where: { tenantId: fx.tenantId, sku: { startsWith: "PRAC-" } },
      }),
    ).toBe(0);
  });

  it("lets staff open it as a stand-in with their most senior role, and come back", async () => {
    await service.enter(as(fx.clerkId), {});
    const { userId: standIn, tenantId } = sessions.at(-1)!;
    expect(tenantId).toBe(practiceId);
    const user = await prisma.appUser.findUniqueOrThrow({
      where: { id: standIn },
      include: { userBranchRoles: true },
    });
    expect(user.practiceOfUserId).toBe(fx.clerkId);
    expect(user.userBranchRoles.map((r) => r.role)).toEqual([
      RoleName.pharmacist,
    ]);

    // Opening it again reuses the same stand-in.
    await service.enter(as(fx.clerkId), {});
    expect(sessions.at(-1)!.userId).toBe(standIn);

    const inside = await service.view(as(standIn, practiceId));
    expect(inside).toMatchObject({ inPractice: true, canManage: false });
    await expect(service.enter(as(standIn, practiceId), {})).rejects.toThrow(
      "already in",
    );

    await service.leave(as(standIn, practiceId), {});
    expect(sessions.at(-1)).toEqual({
      userId: fx.clerkId,
      tenantId: fx.tenantId,
    });
    await expect(service.leave(as(fx.clerkId), {})).rejects.toThrow("not in");
  });

  it("refuses a stand-in whose person has left the pharmacy", async () => {
    await service.enter(as(fx.managerId), {});
    const standIn = sessions.at(-1)!.userId;
    await prisma.tenantMembership.updateMany({
      where: { tenantId: fx.tenantId, userId: fx.managerId },
      data: { isActive: false },
    });
    await expect(service.leave(as(standIn, practiceId), {})).rejects.toThrow(
      "no longer a member",
    );
    await prisma.tenantMembership.updateMany({
      where: { tenantId: fx.tenantId, userId: fx.managerId },
      data: { isActive: true },
    });
  });

  it("reset retires the old one and signs its stand-ins out; from inside, lands in the new one", async () => {
    await service.enter(as(fx.ownerId), {});
    const ownerStandIn = sessions.at(-1)!.userId;
    const oldStandIns = await prisma.appUser.findMany({
      where: { tenantId: practiceId },
      select: { id: true },
    });

    const { view, session } = await service.reset(
      as(ownerStandIn, practiceId),
      {},
    );
    expect(view.practice!.id).not.toBe(practiceId);
    expect(session).toMatchObject({ tenantId: view.practice!.id });
    expect(signedOut).toEqual(
      expect.arrayContaining(oldStandIns.map((u) => u.id)),
    );
    const old = await prisma.tenant.findUniqueOrThrow({
      where: { id: practiceId },
    });
    expect(old.isActive).toBe(false);
    practiceId = view.practice!.id;
  });

  it("will not open a practice whose filling failed or stalled, but an owner can reset it", async () => {
    await prisma.tenant.update({
      where: { id: practiceId },
      data: { practiceSeedStatus: "failed" },
    });
    await expect(service.enter(as(fx.managerId), {})).rejects.toThrow(
      "could not be filled",
    );
    // Left "seeding" by a crash long ago: counts as failed, and reset is allowed.
    await prisma.tenant.update({
      where: { id: practiceId },
      data: {
        practiceSeedStatus: "seeding",
        createdAt: new Date(Date.now() - 60 * 60_000),
      },
    });
    expect((await service.view(as(fx.ownerId))).practice!.status).toBe(
      "failed",
    );
    await expect(service.enter(as(fx.managerId), {})).rejects.toThrow(
      "could not be filled",
    );
    const { view } = await service.reset(as(fx.ownerId), {});
    expect(view.practice!.status).toBe("ready");
    practiceId = view.practice!.id;
  });

  it("delete sends an owner inside back to the real pharmacy and audits each step", async () => {
    const ownerStandIn = (
      await prisma.appUser.findFirstOrThrow({
        where: { tenantId: practiceId, practiceOfUserId: fx.ownerId },
      })
    ).id;
    const { session } = await service.remove(as(ownerStandIn, practiceId), {});
    expect(session).toEqual({ userId: fx.ownerId, tenantId: fx.tenantId });
    expect((await service.view(as(fx.ownerId))).practice).toBeNull();

    const events = await prisma.auditEvent.findMany({
      where: { tenantId: fx.tenantId, eventName: { startsWith: "practice." } },
      select: { eventName: true },
    });
    expect(new Set(events.map((e) => e.eventName))).toEqual(
      new Set([
        "practice.created",
        "practice.entered",
        "practice.left",
        "practice.reset",
        "practice.deleted",
      ]),
    );
  });
});
