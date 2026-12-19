import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { OwnerTeamService } from "./team.service";

jest.mock("../../notifications/notification-members", () => ({
  activeMemberIds: jest.fn(async (_db: unknown, _tenant: string, ids: string[]) =>
    new Set(ids.filter((id) => id !== "gone")),
  ),
}));

const caller = (role: RoleName): RequestUser => ({
  userId: "me",
  tenantId: "t1",
  email: "me@example.com",
  fullName: "Me",
  authMethod: "bearer",
  branchRoles: [{ branchId: "b1", role, roleId: null }],
});

const NOW = new Date("2026-12-19T06:00:00Z");

function setup(keys = ["users.view", "users.manage"]) {
  const prisma = {
    branch: { findMany: jest.fn().mockResolvedValue([{ id: "b1", name: "Kandy", timezone: "UTC" }]) },
    userBranchRole: {
      findMany: jest.fn().mockResolvedValue([
        { userId: "me", role: "manager", roleRef: null, user: { fullName: "Me" } },
        { userId: "owner", role: "owner", roleRef: null, user: { fullName: "Shafeek" } },
        { userId: "nimal", role: "cashier", roleRef: null, user: { fullName: "Nimal" } },
        { userId: "nimal", role: "custom", roleRef: { name: "Night lead" }, user: { fullName: "Nimal" } },
        { userId: "kumari", role: "pharmacist", roleRef: null, user: { fullName: "Kumari" } },
        { userId: "gone", role: "cashier", roleRef: null, user: { fullName: "Left" } },
      ]),
    },
    terminalStaffSession: {
      findMany: jest.fn().mockResolvedValue([
        { staffUserId: "nimal", registerId: "c1", openedAt: new Date("2026-12-19T03:00:00Z") },
      ]),
    },
    staffInvitation: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "i1",
          fullName: "New Person",
          createdAt: new Date("2026-12-18T03:00:00Z"),
          expiresAt: new Date("2026-12-25T03:00:00Z"),
          roles: [{ role: "pharmacist", roleRef: null }],
        },
      ]),
    },
    session: {
      groupBy: jest.fn().mockResolvedValue([
        { userId: "nimal", _count: { _all: 2 } },
        { userId: "owner", _count: { _all: 1 } },
      ]),
    },
    terminalCounter: {
      findMany: jest.fn().mockResolvedValue([
        { id: "c1", label: "Counter 1" },
        { id: "c2", label: "Counter 2" },
      ]),
    },
  };
  const access = { resolve: jest.fn().mockResolvedValue({ has: (key: string) => keys.includes(key) }) };
  return { prisma, service: new OwnerTeamService(prisma as never, access as never) };
}

describe("OwnerTeamService", () => {
  it("is for owners and managers", async () => {
    await expect(setup().service.read(caller(RoleName.cashier), null, NOW)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("shows who is at each counter, everyone's devices and pending invitations", async () => {
    const { service } = setup();
    const { branches } = await service.read(caller(RoleName.manager), null, NOW);
    const [kandy] = branches;
    expect(kandy.counters).toEqual([
      {
        counterId: "c1",
        counterName: "Counter 1",
        people: [{ userId: "nimal", name: "Nimal", since: "2026-12-19T03:00:00.000Z" }],
      },
      { counterId: "c2", counterName: "Counter 2", people: [] },
    ]);
    expect(kandy.members.map((member) => member.name)).toEqual(["Nimal", "Kumari", "Me", "Shafeek"]);
    expect(kandy.members[0]).toEqual({
      userId: "nimal",
      name: "Nimal",
      roles: ["Cashier", "Night lead"],
      atCounter: "Counter 1",
      devices: 2,
      canSignOut: true,
    });
    expect(kandy.invitations).toEqual([
      expect.objectContaining({ id: "i1", name: "New Person", roles: ["Pharmacist"] }),
    ]);
  });

  it("never offers signing out yourself, or an owner unless you are one", async () => {
    const { service } = setup();
    const { branches } = await service.read(caller(RoleName.manager), null, NOW);
    const can = Object.fromEntries(branches[0].members.map((m) => [m.userId, m.canSignOut]));
    expect(can).toEqual({ nimal: true, kumari: true, me: false, owner: false });
  });

  it("offers no sign-outs without users.manage, and skips branches without users.view", async () => {
    const viewOnly = await setup(["users.view"]).service.read(caller(RoleName.manager), null, NOW);
    expect(viewOnly.branches[0].members.every((member) => !member.canSignOut)).toBe(true);
    const none = await setup([]).service.read(caller(RoleName.manager), null, NOW);
    expect(none.branches).toEqual([]);
  });
});
