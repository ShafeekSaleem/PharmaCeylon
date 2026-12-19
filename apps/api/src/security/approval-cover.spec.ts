import { RoleName } from "@prisma/client";
import { AccessService } from "./access.service";
import { coverLetsSelfApprove } from "./approval-cover";
import type { RequestUser } from "./interfaces/authenticated-request.interface";

const NOW = new Date("2026-12-22T06:00:00Z");

function db(covers: { grantorUserId: string }[], grantorIsOwner = true, grantorActive = true) {
  return {
    approvalCover: { findMany: jest.fn().mockResolvedValue(covers) },
    userBranchRole: { count: jest.fn().mockResolvedValue(grantorIsOwner ? 1 : 0) },
    tenantMembership: { count: jest.fn().mockResolvedValue(grantorActive ? 1 : 0) },
  };
}

describe("coverLetsSelfApprove (phone plan Phase 3, approval cover)", () => {
  it("is true while an owner's cover runs at that branch", async () => {
    const stub = db([{ grantorUserId: "owner" }]);
    expect(await coverLetsSelfApprove(stub, "t1", "manager", "b1", NOW)).toBe(true);
    expect(stub.approvalCover.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "t1",
          coverUserId: "manager",
          revokedAt: null,
          startsAt: { lte: NOW },
          endsAt: { gt: NOW },
          branches: { some: { branchId: "b1" } },
        },
      }),
    );
  });

  it("is false with no running cover", async () => {
    expect(await coverLetsSelfApprove(db([]), "t1", "manager", "b1", NOW)).toBe(false);
  });

  it("lapses when the owner who gave it is no longer an active owner", async () => {
    expect(await coverLetsSelfApprove(db([{ grantorUserId: "o" }], false), "t1", "m", "b1", NOW)).toBe(false);
    expect(await coverLetsSelfApprove(db([{ grantorUserId: "o" }], true, false), "t1", "m", "b1", NOW)).toBe(
      false,
    );
  });

  it("is false where no cover table is wired (unit stand-ins)", async () => {
    const stub = { userBranchRole: { count: jest.fn() }, tenantMembership: { count: jest.fn() } };
    expect(await coverLetsSelfApprove(stub, "t1", "m", "b1", NOW)).toBe(false);
  });
});

describe("AccessService with approval cover", () => {
  const manager: RequestUser = {
    userId: "manager",
    tenantId: "t1",
    email: "m@test",
    fullName: "Manager",
    authMethod: "bearer",
    branchRoles: [{ branchId: "b1", role: RoleName.manager }],
  };

  function service(covers: { grantorUserId: string }[]) {
    const prisma = {
      tenantSettings: { findUnique: jest.fn().mockResolvedValue({ selfApprovalRoleKeys: ["owner"] }) },
      role: { findMany: jest.fn().mockResolvedValue([]) },
      ...db(covers),
    };
    const permissions = { resolveGrantedKeys: jest.fn().mockResolvedValue(new Set(["purchasing.approve"])) };
    return { prisma, access: new AccessService(prisma as never, permissions as never) };
  }

  it("lets a covering manager approve their own requests when the tenant setting does not", async () => {
    expect((await service([]).access.resolve(manager, "b1")).canSelfApprove).toBe(false);
    expect((await service([{ grantorUserId: "owner" }]).access.resolve(manager, "b1")).canSelfApprove).toBe(
      true,
    );
  });

  it("gives no other permission and asks only for managers at a branch", async () => {
    const { prisma, access } = service([{ grantorUserId: "owner" }]);
    const result = await access.resolve(manager, "b1");
    expect([...result.permissions]).toEqual(["purchasing.approve"]);
    await access.resolve({ ...manager, branchRoles: [{ branchId: "b1", role: RoleName.cashier }] }, "b1");
    await access.resolve(manager, undefined);
    expect(prisma.approvalCover.findMany).toHaveBeenCalledTimes(1);
  });
});
