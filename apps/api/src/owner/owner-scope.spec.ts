import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import {
  assertOwner,
  assertOwnerOrManager,
  isOwnerAnywhere,
  ownerBranches,
  ownerManagerBranchIds,
} from "./owner-scope";

const roles = (...pairs: [string, RoleName][]) => ({
  tenantId: "t1",
  branchRoles: pairs.map(([branchId, role]) => ({ branchId, role, roleId: null })),
});

describe("owner scope", () => {
  it("reads only branches where the caller is the owner or a manager", () => {
    const user = roles(
      ["b1", RoleName.manager],
      ["b2", RoleName.pharmacist],
      ["b3", RoleName.owner],
      ["b1", RoleName.cashier],
    );
    expect(ownerManagerBranchIds(user)).toEqual(["b1", "b3"]);
    expect(isOwnerAnywhere(user)).toBe(true);
  });

  it("refuses people who are neither", () => {
    const user = roles(["b1", RoleName.pharmacist]);
    expect(() => assertOwnerOrManager(user)).toThrow(ForbiddenException);
    expect(() => assertOwner(roles(["b1", RoleName.manager]))).toThrow(ForbiddenException);
    expect(() => assertOwner(roles(["b1", RoleName.owner]))).not.toThrow();
  });

  it("narrows to the picked branch and reads active branches only", async () => {
    const findMany = jest.fn().mockResolvedValue([{ id: "b1", name: "Main", timezone: "UTC" }]);
    const prisma = { branch: { findMany } } as never;
    const user = roles(["b1", RoleName.manager], ["b3", RoleName.manager]);
    await ownerBranches(prisma, user, "b1");
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "t1", id: { in: ["b1"] }, isActive: true } }),
    );
    findMany.mockClear();
    expect(await ownerBranches(prisma, user, "elsewhere")).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
});
