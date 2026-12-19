import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { OwnerCashService } from "./cash.service";

const user = (role: RoleName): RequestUser => ({
  userId: "u1",
  tenantId: "t1",
  email: "m@example.com",
  fullName: "Manager",
  authMethod: "bearer",
  branchRoles: [{ branchId: "b1", role, roleId: null }],
});

const NOW = new Date("2026-12-19T12:30:00Z");

function shift(id: string, extra: object) {
  return {
    id,
    shiftNumber: `S-${id}`,
    registerId: "r1",
    staffUserId: "p1",
    openedAt: new Date("2026-12-19T03:00:00Z"),
    closedAt: null,
    openingCashMinor: 500_000,
    expectedCashMinor: null,
    closingCashCountMinor: null,
    varianceMinor: null,
    varianceNote: null,
    closeKind: null,
    counter: { id: "c1", label: "Counter 1" },
    ...extra,
  };
}

function setup(rows: object[], keys = ["tenant.management"]) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: { findMany: jest.fn().mockResolvedValue([{ id: "b1", name: "Kandy", timezone: "Asia/Colombo" }]) },
    tillShift: { findMany: jest.fn().mockResolvedValue(rows) },
    appUser: { findMany: jest.fn().mockResolvedValue([{ id: "p1", fullName: "Nimal" }]) },
  };
  const access = { resolve: jest.fn().mockResolvedValue({ has: (key: string) => keys.includes(key) }) };
  const shifts = {
    parts: jest.fn().mockResolvedValue({
      openingCashMinor: 500_000,
      cashTakenMinor: 1_200_000,
      changeGivenMinor: 200_000,
      cashRefundsMinor: 0,
      cashPaidOutMinor: 100_000,
      cashPaidInMinor: 0,
    }),
  };
  return {
    prisma,
    shifts,
    service: new OwnerCashService(prisma as never, access as never, shifts as never),
  };
}

describe("OwnerCashService", () => {
  it("is for owners and managers", async () => {
    const { service } = setup([]);
    await expect(service.read(user(RoleName.cashier), null, undefined, NOW)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("shows each counter's shifts, open ones with what the drawer should hold so far", async () => {
    const { service, shifts } = setup([
      shift("1", {
        closedAt: new Date("2026-12-19T09:00:00Z"),
        expectedCashMinor: 1_000_000,
        closingCashCountMinor: 975_000,
        varianceMinor: -25_000,
        varianceNote: "Short on change",
        closeKind: "assisted",
      }),
      shift("2", {}),
    ]);
    const result = await service.read(user(RoleName.manager), null, undefined, NOW);
    expect(result.dateKey).toBe("2026-12-19");
    const [branch] = result.branches;
    expect(branch.totals).toEqual({
      expected: 24_000,
      counted: 9_750,
      short: 250,
      over: 0,
      openShifts: 1,
    });
    expect(branch.counters).toHaveLength(1);
    expect(branch.counters[0].shifts).toEqual([
      expect.objectContaining({
        shiftNumber: "S-1",
        staffName: "Nimal",
        expectedCash: 10_000,
        countedCash: 9_750,
        difference: -250,
        note: "Short on change",
        assisted: true,
      }),
      expect.objectContaining({
        shiftNumber: "S-2",
        closedAt: null,
        expectedCash: 14_000,
        countedCash: null,
        difference: null,
      }),
    ]);
    expect(shifts.parts).toHaveBeenCalledTimes(1);
  });

  it("leaves out branches without the Counters permission", async () => {
    const { service, prisma } = setup([], []);
    const result = await service.read(user(RoleName.manager), null, undefined, NOW);
    expect(result.branches).toEqual([]);
    expect(prisma.tillShift.findMany).not.toHaveBeenCalled();
  });

  it("only looks for still-open shifts today", async () => {
    const { service, prisma } = setup([]);
    await service.read(user(RoleName.manager), null, "2026-12-18", NOW);
    const where = prisma.tillShift.findMany.mock.calls[0][0].where;
    expect(where.OR).toHaveLength(2);
  });

  it("refuses a day outside the last month", async () => {
    const { service } = setup([]);
    await expect(service.read(user(RoleName.manager), null, "2026-12-20", NOW)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
