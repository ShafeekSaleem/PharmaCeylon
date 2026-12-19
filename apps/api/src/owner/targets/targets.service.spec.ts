import { ForbiddenException } from "@nestjs/common";
import { Prisma, RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { daysInMonth, OwnerTargetsService, shiftMonth } from "./targets.service";

const caller = (role: RoleName): RequestUser => ({
  userId: "u1",
  tenantId: "t1",
  email: "o@example.com",
  fullName: "Owner",
  authMethod: "bearer",
  branchRoles: [{ branchId: "b1", role, roleId: null }],
});

// 19 December 2026, Colombo.
const NOW = new Date("2026-12-19T06:00:00Z");

function setup(keys = ["sales.view", "analytics.manage_targets"]) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: { findMany: jest.fn().mockResolvedValue([{ id: "b1", name: "Kandy", timezone: "Asia/Colombo" }]) },
    branchMonthlyTarget: {
      findMany: jest.fn().mockResolvedValue([
        { yearMonth: "2026-11", targetAmount: new Prisma.Decimal(900000) },
        { yearMonth: "2026-12", targetAmount: new Prisma.Decimal(1000000) },
      ]),
    },
    $queryRaw: jest
      .fn()
      .mockResolvedValueOnce([{ total: 950000 }])
      .mockResolvedValueOnce([{ total: 610000 }]),
  };
  const access = { resolve: jest.fn().mockResolvedValue({ has: (key: string) => keys.includes(key) }) };
  return { prisma, service: new OwnerTargetsService(prisma as never, access as never) };
}

describe("month helpers", () => {
  it("moves across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(daysInMonth("2028-02")).toBe(29);
  });
});

describe("OwnerTargetsService", () => {
  it("is for owners and managers", async () => {
    await expect(setup().service.read(caller(RoleName.pharmacist), null, NOW)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("gives this month against its target, last month and next month", async () => {
    const { service } = setup();
    const { branches, todayKey } = await service.read(caller(RoleName.owner), null, NOW);
    expect(todayKey).toBe("2026-12-19");
    expect(branches[0]).toEqual({
      branchId: "b1",
      name: "Kandy",
      // 13 days left (19th to 31st): (1,000,000 − 610,000) / 13 = 30,000 a day.
      thisMonth: { yearMonth: "2026-12", target: 1000000, sales: 610000, daysLeft: 13, perDayNeeded: 30000 },
      lastMonth: { yearMonth: "2026-11", target: 900000, sales: 950000 },
      nextMonth: { yearMonth: "2027-01", target: null },
      maySet: true,
    });
  });

  it("offers setting a target only with the permission, and skips branches without sales", async () => {
    const viewOnly = await setup(["sales.view"]).service.read(caller(RoleName.manager), null, NOW);
    expect(viewOnly.branches[0].maySet).toBe(false);
    const none = await setup([]).service.read(caller(RoleName.manager), null, NOW);
    expect(none.branches).toEqual([]);
  });
});
