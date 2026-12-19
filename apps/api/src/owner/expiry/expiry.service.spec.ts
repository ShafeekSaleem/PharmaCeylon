import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { OwnerExpiryService } from "./expiry.service";

const caller = (role: RoleName): RequestUser => ({
  userId: "u1",
  tenantId: "t1",
  email: "o@example.com",
  fullName: "Owner",
  authMethod: "bearer",
  branchRoles: [
    { branchId: "b1", role, roleId: null },
    { branchId: "b2", role, roleId: null },
  ],
});

const NOW = new Date("2026-12-19T06:00:00Z");

function setup(grants: Record<string, string[]>) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: {
      findMany: jest.fn().mockResolvedValue([
        { id: "b1", name: "Kandy", timezone: "Asia/Colombo" },
        { id: "b2", name: "Matale", timezone: "Asia/Colombo" },
      ]),
    },
    $queryRaw: jest.fn().mockResolvedValue([
      { branch_id: "b1", bucket: 30, batches: 2, units: 40, retail: 4000.004, cost: 2500 },
      { branch_id: "b1", bucket: 90, batches: 1, units: 10, retail: 1000, cost: 600 },
      { branch_id: "b1", bucket: 0, batches: 1, units: 3, retail: 300, cost: 150 },
      { branch_id: "b2", bucket: 60, batches: 1, units: 5, retail: 500, cost: 250 },
    ]),
  };
  const access = {
    resolve: jest.fn(async (_user: RequestUser, branchId: string) => ({
      has: (key: string) => (grants[branchId] ?? []).includes(key),
    })),
  };
  return { prisma, service: new OwnerExpiryService(prisma as never, access as never) };
}

describe("OwnerExpiryService", () => {
  it("is for owners and managers", async () => {
    await expect(
      setup({}).service.read(caller(RoleName.cashier), null, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("buckets the value by 30, 60 and 90 days, with cost only where costs may be seen", async () => {
    const { service } = setup({
      b1: ["inventory.view", "costs.view"],
      b2: ["inventory.view"],
    });
    const { branches, todayKey } = await service.read(caller(RoleName.manager), null, NOW);
    expect(todayKey).toBe("2026-12-19");
    const [kandy, matale] = branches;
    expect(kandy.buckets).toEqual([
      { withinDays: 30, batches: 2, units: 40, retail: 4000, cost: 2500 },
      { withinDays: 60, batches: 0, units: 0, retail: 0, cost: 0 },
      { withinDays: 90, batches: 1, units: 10, retail: 1000, cost: 600 },
    ]);
    expect(kandy.expired).toEqual({ batches: 1, units: 3, retail: 300, cost: 150 });
    expect(matale.buckets[1]).toEqual({ withinDays: 60, batches: 1, units: 5, retail: 500, cost: null });
    expect(matale.expired.cost).toBeNull();
  });

  it("reads nothing when no branch allows stock", async () => {
    const { service, prisma } = setup({});
    expect((await service.read(caller(RoleName.manager), null, NOW)).branches).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
