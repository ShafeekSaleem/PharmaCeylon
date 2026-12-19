import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { OwnerDigestService } from "./digest.service";

const user = (roles: [string, RoleName][]): RequestUser => ({
  userId: "u1",
  tenantId: "t1",
  email: "owner@example.com",
  fullName: "Owner",
  authMethod: "bearer",
  branchRoles: roles.map(([branchId, role]) => ({ branchId, role, roleId: null })),
});

// 2026-12-19 21:00 in Colombo (UTC+05:30).
const NOW = new Date("2026-12-19T15:30:00Z");

function setup(grants: Record<string, string[]> = {}) {
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: {
      findMany: jest.fn().mockResolvedValue([
        { id: "b1", name: "Kandy", timezone: "Asia/Colombo" },
        { id: "b2", name: "Matale", timezone: "Asia/Colombo" },
      ]),
    },
    $queryRaw: jest.fn().mockResolvedValue([{ total: 1000, count: 4 }]),
    tillShift: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "s1",
          shiftNumber: "S-1",
          staffUserId: "p1",
          varianceMinor: -25_000,
          varianceNote: "Change given twice",
          closedAt: new Date("2026-12-19T14:00:00Z"),
          counter: { label: "Counter 1" },
        },
        {
          id: "s2",
          shiftNumber: "S-2",
          staffUserId: "p2",
          varianceMinor: 0,
          varianceNote: null,
          closedAt: new Date("2026-12-19T14:10:00Z"),
          counter: { label: "Counter 2" },
        },
        {
          id: "s3",
          shiftNumber: "S-3",
          staffUserId: "p2",
          varianceMinor: 5_000,
          varianceNote: null,
          closedAt: new Date("2026-12-19T14:20:00Z"),
          counter: null,
        },
      ]),
      count: jest.fn().mockResolvedValue(1),
    },
    appUser: {
      findMany: jest.fn().mockResolvedValue([
        { id: "p1", fullName: "Nimal" },
        { id: "p2", fullName: "Kumari" },
      ]),
    },
    notification: { count: jest.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(5) },
  };
  const access = {
    resolve: jest.fn(async (_user: RequestUser, branchId: string) => {
      const keys = grants[branchId] ?? ["sales.view", "tenant.management"];
      return { has: (key: string) => keys.includes(key) };
    }),
  };
  return { prisma, access, service: new OwnerDigestService(prisma as never, access as never) };
}

describe("OwnerDigestService", () => {
  it("refuses people who are neither owners nor managers", async () => {
    const { service } = setup();
    await expect(
      service.read(user([["b1", RoleName.pharmacist]]), "morning", undefined, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("covers yesterday in the morning and today at the close", async () => {
    const { service } = setup();
    const owner = user([["b1", RoleName.owner]]);
    const morning = await service.read(owner, "morning", undefined, NOW);
    expect(morning.dateKey).toBe("2026-12-18");
    expect(morning.lastWeekKey).toBe("2026-12-11");
    const close = await service.read(owner, "close", undefined, NOW);
    expect(close.dateKey).toBe("2026-12-19");
  });

  it("gives sales against last week, cash differences and what needs you", async () => {
    const { service, prisma } = setup();
    const digest = await service.read(user([["b1", RoleName.owner]]), "close", undefined, NOW);
    expect(digest.needsYou).toEqual({ decisions: 3, alerts: 5 });
    const [kandy] = digest.branches;
    expect(kandy.sales).toEqual({ total: 1000, count: 4 });
    expect(kandy.lastWeek).toEqual({ total: 1000, count: 4 });
    expect(kandy.cash).toEqual({
      closedShifts: 3,
      openShifts: 1,
      short: 250,
      over: 50,
      differences: [
        expect.objectContaining({
          shiftNumber: "S-1",
          counterName: "Counter 1",
          staffName: "Nimal",
          difference: -250,
          note: "Change given twice",
        }),
        expect.objectContaining({ shiftNumber: "S-3", counterName: null, difference: 50 }),
      ],
    });
    // Today is still running: last week is read up to the same time of day.
    const [, , , from, to] = prisma.$queryRaw.mock.calls[0];
    const [, , , lastFrom, lastTo] = prisma.$queryRaw.mock.calls[1];
    expect(to).toEqual(NOW);
    expect(lastTo.getTime() - lastFrom.getTime()).toBe(to.getTime() - from.getTime());
  });

  it("leaves out what the caller may not see at a branch", async () => {
    const { service } = setup({ b2: [] });
    const digest = await service.read(user([["b1", RoleName.manager], ["b2", RoleName.manager]]), "morning", undefined, NOW);
    const matale = digest.branches.find((branch) => branch.branchId === "b2");
    expect(matale).toEqual({ branchId: "b2", name: "Matale", sales: null, lastWeek: null, cash: null });
  });

  it("counts no open shifts for a day that has ended", async () => {
    const { service, prisma } = setup();
    const digest = await service.read(user([["b1", RoleName.owner]]), "morning", undefined, NOW);
    expect(digest.branches[0].cash?.openShifts).toBe(0);
    expect(prisma.tillShift.count).not.toHaveBeenCalled();
  });

  it("refuses days in the future or more than a month back", async () => {
    const { service } = setup();
    const owner = user([["b1", RoleName.owner]]);
    await expect(service.read(owner, "close", "2026-12-20", NOW)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.read(owner, "close", "2026-11-01", NOW)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.read(owner, "close", "19-12-2026", NOW)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
